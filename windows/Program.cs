using System.Diagnostics;
using System.IO.Compression;
using System.Reflection;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

record Installation(string Bun, string Cli)
{
    public static Installation Load()
    {
#if PORTABLE_FLECHITA
        // A new build has a new module ID. Publish the entire runtime atomically so
        // simultaneous launches (including MCP) never see a partially extracted tree.
        var assembly = typeof(Installation).Assembly;
        var parent = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Flechita", "runtime");
        var target = Path.Combine(parent, assembly.ManifestModule.ModuleVersionId.ToString("N"));
        if (!Directory.Exists(target))
        {
            var staging = Path.Combine(parent, Guid.NewGuid().ToString("N"));
            try
            {
                using var zip = assembly.GetManifestResourceStream("runtime.zip")!;
                ZipFile.ExtractToDirectory(zip, staging);
                try { Directory.Move(staging, target); }
                catch (IOException) when (Directory.Exists(target)) { }
            }
            finally
            {
                if (Directory.Exists(staging)) Directory.Delete(staging, true);
            }
        }
        Environment.SetEnvironmentVariable("FLECHITA_WINDOWS_APP", Environment.ProcessPath);
        return new(Path.Combine(target, "bun.exe"), Path.Combine(target, "src", "cli.ts"));
#else
        var json = File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "installation.json"));
        return JsonSerializer.Deserialize<Installation>(json)!;
#endif
    }

    // Use the same startup, version check and recovery as the CLI and MCP.
    public async Task<Uri> StartServer()
    {
        var info = new ProcessStartInfo(Bun)
        {
            ArgumentList = { Cli, "start-server" },
            WorkingDirectory = Path.GetDirectoryName(Cli)!,
            UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardOutput = true, RedirectStandardError = true
        };
        using var child = Process.Start(info)!;
        var output = child.StandardOutput.ReadToEndAsync();
        var error = child.StandardError.ReadToEndAsync();
        await child.WaitForExitAsync();
        if (child.ExitCode != 0) throw new Exception(await error);
        var origin = new Uri((await output).Trim());
        if (origin.Scheme != "http" || origin.Host != "127.0.0.1")
            throw new Exception("Expected a local Flechita server.");
        return origin;
    }
}

class Viewer : Form
{
    readonly WebView2 web = new() { Dock = DockStyle.Fill };
    readonly bool smoke;
    Uri? origin;
    Rectangle previousBounds;
    FormWindowState previousState;

    public Viewer(Installation installation, bool smoke)
    {
        this.smoke = smoke;
        Text = "Flechita";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        StartPosition = FormStartPosition.CenterScreen;
        Size = new Size(1440, 960);
        MinimumSize = new Size(800, 540);
        Controls.Add(web);
        Shown += async (_, _) =>
        {
            try
            {
                origin = await installation.StartServer();
                var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
                var profile = Path.Combine(local, "Flechita", "WebView2");
                var previous = Path.Combine(local, "Easel", "WebView2");
                if (!Directory.Exists(profile) && Directory.Exists(previous)) profile = previous;
                await web.EnsureCoreWebView2Async(await CoreWebView2Environment.CreateAsync(null, profile));
                web.AllowExternalDrop = false;
                var core = web.CoreWebView2;
                core.Settings.IsZoomControlEnabled = false;
                core.Settings.IsPinchZoomEnabled = false;
                core.Settings.AreBrowserAcceleratorKeysEnabled = false;
                core.NavigationStarting += (_, e) => e.Cancel = !IsViewer(e.Uri);
                var version = typeof(Viewer).Assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion.Split('+')[0];
                await core.AddScriptToExecuteOnDocumentCreatedAsync(
                    $"if (window === window.top) window.flechitaAppVersion = {JsonSerializer.Serialize(version)};");
                core.NewWindowRequested += (_, e) =>
                {
                    e.Handled = true;
                    if (e.IsUserInitiated && e.Uri is "https://github.com/ferkanzai/flechita/releases" or "https://github.com/ferkanzai/flechita/issues/new/choose")
                        Process.Start(new ProcessStartInfo(e.Uri) { UseShellExecute = true });
                };
                core.DocumentTitleChanged += (_, _) => Text = core.DocumentTitle;
                core.WebMessageReceived += (_, e) =>
                {
                    if (!IsViewer(e.Source)) return;
                    // Defer modal dialogs until WebView2 has returned from its callback.
                    using var message = JsonDocument.Parse(e.WebMessageAsJson);
                    if (message.RootElement.ValueKind != JsonValueKind.String) return;
                    var action = message.RootElement.GetString()!;
                    BeginInvoke(() => HandleAction(action));
                };
                core.NavigationCompleted += (_, e) =>
                {
                    if (!e.IsSuccess && e.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled)
                        Fail($"Could not load Flechita ({e.WebErrorStatus}).");
                };
                web.Source = origin;
            }
            catch (Exception ex) { Fail(ex.Message); }
        };
    }

    bool IsViewer(string url) => new Uri(url).GetLeftPart(UriPartial.Path) == origin?.AbsoluteUri;

    void Fail(string message)
    {
        Environment.ExitCode = 1;
        if (!smoke) MessageBox.Show(this, message, "Flechita", MessageBoxButtons.OK, MessageBoxIcon.Error);
        Close();
    }

    void HandleAction(string action)
    {
        switch (action)
        {
            case "ready" when smoke:
                Environment.ExitCode = 0;
                Close();
                break;
            case "open":
                using (var folder = new FolderBrowserDialog { Description = "Open a .flechita folder or repository", UseDescriptionForTitle = true })
                    if (folder.ShowDialog(this) == DialogResult.OK) Open(folder.SelectedPath);
                break;
            case "import":
                using (var file = new OpenFileDialog { Filter = "pen.dev designs (*.pen)|*.pen" })
                    if (file.ShowDialog(this) == DialogResult.OK) Open(file.FileName);
                break;
            case "focus":
                if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
                Activate();
                break;
            case "reload": web.Reload(); break;
            case "close": Close(); break;
            case "fullscreen":
                if (FormBorderStyle == FormBorderStyle.None)
                {
                    FormBorderStyle = FormBorderStyle.Sizable;
                    Bounds = previousBounds;
                    WindowState = previousState;
                }
                else
                {
                    previousState = WindowState;
                    previousBounds = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
                    WindowState = FormWindowState.Normal;
                    FormBorderStyle = FormBorderStyle.None;
                    Bounds = Screen.FromControl(this).Bounds;
                }
                break;
        }
    }

    void Open(string path) => web.CoreWebView2.PostWebMessageAsString(path);
}

static class Program
{
    // A windowed process launching a console child without a console must connect
    // the agent's pipes explicitly. Relay bytes so JSON lines keep their UTF-8 encoding.
    static async Task<int> RunMcp(Installation installation, string[] args)
    {
        var info = new ProcessStartInfo(installation.Bun)
        {
            UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardInput = true, RedirectStandardOutput = true
        };
        info.ArgumentList.Add(installation.Cli);
        foreach (var arg in args) info.ArgumentList.Add(arg);
        using var child = Process.Start(info)!;
        var output = child.StandardOutput.BaseStream.CopyToAsync(Console.OpenStandardOutput());
        var input = Task.Run(async () =>
        {
            using var pipe = child.StandardInput.BaseStream;
            await Console.OpenStandardInput().CopyToAsync(pipe);
        });
        var exit = child.WaitForExitAsync();
        if (await Task.WhenAny(input, exit) == input && !child.WaitForExit(5000))
            child.Kill();
        await exit;
        await output;
        return child.ExitCode;
    }

    [STAThread]
    static void Main(string[] args)
    {
        ApplicationConfiguration.Initialize();
        var smoke = args.Contains("--smoke");
        if (smoke) Environment.ExitCode = 1;
        try
        {
            var installation = Installation.Load();
            if (args.FirstOrDefault() == "mcp")
            {
                Environment.ExitCode = RunMcp(installation, args).GetAwaiter().GetResult();
                return;
            }
            if (args.Contains("--background")) installation.StartServer().GetAwaiter().GetResult();
            else Application.Run(new Viewer(installation, smoke));
        }
        catch (Exception ex)
        {
            Environment.ExitCode = 1;
            if (!smoke && args.FirstOrDefault() != "mcp") MessageBox.Show(ex.Message, "Flechita");
        }
    }
}

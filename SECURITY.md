# Security and privacy

Flechita is a local development tool for designs and repositories you trust. Use the latest
source or preview when reporting a problem. There are no maintained long-term release branches.

## Report a problem

Use **Security → Report a vulnerability** on
[the repository](https://github.com/ferkanzai/flechita/security) when available.
[GitHub explains the private reporting process](https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/report-privately).
If that option is missing, open an issue titled **Private security contact requested** and
mention [@ferkanzai](https://github.com/ferkanzai). Leave all technical details out of
the issue until you have a private channel.

In private, include the version or commit, operating system, installation method, impact,
and minimal steps using fictional data. Keep tokens, identifying paths and customer files
out of the report. Please coordinate disclosure with the maintainer before posting a fix or
reproduction publicly.

## What to trust

- **Designs and files.** Screens are HTML rendered in a browser. Treat an unfamiliar
  package with the same care as code. Review it before opening it or asking for screenshots.
  Screens can reference remote images, styles, fonts and shaders. Imported designs can
  refer to sibling files, so the local file server also serves files under the document's
  parent directory. Keep secrets out of that directory.
- **The server.** By default the viewer listens on `127.0.0.1:4777` without authentication.
  Anyone with direct access can use its API, including opening paths and changing settings.
  Keep it off public interfaces, shared tunnels and networks with untrusted devices.
  Use the standalone demo for a review that needs no access to the server.
- **Agents.** A connected MCP client can read design files and selections, take screenshots,
  edit or delete screens, and access other recent documents. Your client may send this
  information to a model provider. Check its permissions and data handling before connecting.
- **Settings.** Enabling an agent updates that client's user configuration. Direct edits
  to an existing config create a `.flechita-backup` file that can also contain secrets.
  Starting the server at login is optional. Disable it in **Settings → About** before
  removing an installation.

## Data on this computer

The design is a directory in your project. Git can retain earlier revisions. Flechita also
keeps local state in `~/.flechita` by default, including recent paths, a working sample,
logs, rendered thumbnails, snapshots and `usage.db`. Usage records include client and
project identifiers, working directories, tool names, time, duration and errors. The
viewer also stores preferences in its web view or browser profile.

Use **Settings → Storage** to manage the cache. Local snapshots may still contain deleted
text or images. Check which history you need before clearing it. Keep the whole state
directory and any config backups out of public bug reports and commits. Removing the app
doesn't remove the designs in your projects.

import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
// Calls Flechita's MCP tools the way an agent does: bun scripts/mcp-test.ts <repo> '[["tool", {args}], …]'
const cwd = process.argv[2]!
const shots = join(tmpdir(), 'flechita-shots')
mkdirSync(shots, { recursive: true })
const env: Record<string, string> = {}
for (const key of ['FLECHITA_HOME', 'FLECHITA_PORT', 'FLECHITA_WARM', 'EASEL_HOME', 'EASEL_PORT', 'EASEL_WARM']) {
  if (process.env[key] !== undefined) env[key] = process.env[key]!
}
const transport = new StdioClientTransport({ command: process.execPath, args: [join(import.meta.dir, '..', 'src', 'cli.ts'), 'mcp'], cwd, env })
const client = new Client({ name: 'test', version: '0' })
await client.connect(transport)
console.log('instructions:', client.getInstructions()?.slice(0, 120))
console.log('tools:', (await client.listTools()).tools.map((t) => t.name).join(', '))
const call = async (name: string, args: any = {}) => {
  const r: any = await client.callTool({ name, arguments: args })
  for (const c of r.content) {
    if (c.type === 'text') console.log(`\n## ${name}${r.isError ? ' (ERROR)' : ''}\n${c.text.slice(0, 900)}`)
    if (c.type === 'image') { const f = join(shots, `${name}-${Date.now()}.png`); writeFileSync(f, Buffer.from(c.data, 'base64')); console.log(`[image -> ${f}]`) }
  }
  if (r.isError) throw new Error(`${name} failed`)
}
try {
  for (const step of JSON.parse(process.argv[3]!)) await call(step[0], step[1])
} finally {
  await client.close()
}

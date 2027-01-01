import { execFile } from 'node:child_process'
import { isAbsolute, join } from 'node:path'
import { isUtf8 } from 'node:buffer'

// No enumeration or automatic selection. The trusted host chooses one local distribution.
export function configuredWSL() {
  const distro = process.env.QQ_TASK_WSL
  return process.platform === 'win32' && distro && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(distro) &&
    !/^docker-desktop(?:-|$)/i.test(distro) ? distro : null
}

// Static code only. Do not add task text, paths, command strings, shell arguments,
// model configuration or user environment variables to the executable arguments.
const processor = String.raw`
import json, os, re, sys, tempfile
os.environ.clear()
os.umask(0o077)
if not sys.flags.isolated or sys.platform != 'linux' or os.getcwd() != '/tmp':
    raise ValueError('environment')

def invalid(value):
    raise ValueError('json')

def pretty(text):
    # Parse for syntax only. Keep duplicate keys, number spellings and escaped strings.
    json.loads(text, parse_int=str, parse_float=str, parse_constant=invalid)
    tokens = re.findall(r'"(?:\\.|[^"\\])*"|[^\s"\[\]{},:]+|[\[\]{},:]', text)
    eol = '\r\n' if '\r\n' in text else '\n'
    depth, count, out = 0, 0, []
    for i, token in enumerate(tokens):
        if token in ('[', '{'):
            depth += 1
            if depth > 64:
                raise ValueError('depth')
            if tokens[i+1] not in (']', '}'):
                token += eol + '  '*depth
        elif token in (']', '}'):
            depth -= 1
            if tokens[i-1] not in ('[', '{'):
                token = eol + '  '*depth + token
        elif token == ',':
            token += eol + '  '*depth
        elif token == ':':
            token += ' '
        count += len(token)
        if count > 65536:
            raise ValueError('size')
        out.append(token)
    return ''.join(out) + eol

data = json.loads(sys.stdin.buffer.read(262145).decode('utf-8'))
agent = data['agent']
texts = data['texts']
if not 1 <= len(texts) <= 8:
    raise ValueError('count')
output, size = [], 0
for source in texts:
    # Linux uses O_TMPFILE or unlinks a random exclusive file before returning it.
    with tempfile.TemporaryFile(mode='w+b', dir='/tmp', prefix='qq-worker-') as copy:
        if os.fstat(copy.fileno()).st_nlink != 0:
            raise ValueError('linked file')
        copy.write(source.encode('utf-8'))
        copy.seek(0)
        text = copy.read().decode('utf-8')
        if agent == 'trim':
            text = re.sub(r'(?<![ \t])[ \t]+(?=[\r\n\u2028\u2029]|\Z)', '', text)
        elif agent == 'json':
            text = pretty(text)
        elif agent == 'replace':
            text = text.replace(data['find'], data['replacement'], 1)
        else:
            raise ValueError('agent')
        body = text.encode('utf-8')
        size += len(body)
        if size > 65536:
            raise ValueError('size')
        copy.seek(0)
        copy.truncate(0)
        copy.write(body)
        copy.seek(0)
        output.append(copy.read().decode('utf-8'))
reply = {'platform':sys.platform, 'python':list(sys.version_info[:2]), 'texts':output}
sys.stdout.buffer.write(json.dumps(reply, ensure_ascii=False).encode('utf-8'))
`

export async function processWSL(agent: 'trim'|'json'|'replace', texts: string[],
  edits: {find?: string; replacement?: string}, signal: AbortSignal) {
  const distro = configuredWSL()
  const system = process.env.SystemRoot
  if (!distro || !system || !isAbsolute(system)) throw Error('task_wsl_config')
  const input = JSON.stringify({ agent, texts, ...(agent === 'replace' ? {find:edits.find,replacement:edits.replacement} : {}) })
  if (Buffer.byteLength(input) > 256 * 1024) throw Error('too_large')
  signal.throwIfAborted()
  const stdout = await new Promise<Buffer>((resolve,reject) => {
    const child = execFile(join(system,'System32','wsl.exe'),
      ['--cd','/tmp','--distribution',distro,'--exec','/usr/bin/python3','-I','-S','-B','-c',processor],
      { shell:false, windowsHide:true, cwd:system, signal, encoding:'buffer', maxBuffer:256 * 1024,
        env:{ SystemRoot:system, WINDIR:system } },
      (error,output) => {
        // Child errors can contain command arguments or private text. Expose only codes.
        if (error) reject(Error('task_wsl'))
        else resolve(output)
      })
    child.stdin?.on('error',()=>reject(Error('task_wsl')))
    child.stdin?.end(input,'utf8')
  })
  signal.throwIfAborted()
  try {
    if (!isUtf8(stdout)) throw Error()
    const reply = JSON.parse(stdout.toString('utf8'))
    if (reply.platform !== 'linux' || reply.python?.[0] !== 3 || !Number.isInteger(reply.python?.[1]) ||
        !Array.isArray(reply.texts) || reply.texts.length !== texts.length ||
        !reply.texts.every((text: unknown)=>typeof text === 'string')) throw Error()
    return { texts:reply.texts as string[], python:'3.' + reply.python[1] }
  } catch { throw Error('task_wsl_response') }
}

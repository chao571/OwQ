// Open demo requests posted by the admin. Anyone who submits a result to an open demo earns
// DEMO_REWARD credits, once per demo. Demos never expire, are never settled, and always scroll
// in the wish ticker until an admin closes them. posts.demo: 0 normal, 1 open demo, 2 closed.
import { one, all, run, exec, atomic, activity } from './store.js'
import { check, env, hash } from './common.js'
import { freeze, adjust, demoReward } from './credits.js'
import { screenshots } from './storage.js'
import { asset, platform } from './platform.js'

if (!one("select 1 from pragma_table_info('posts') where name='demo'"))
  exec('alter table posts add column demo integer not null default 0')
if (one("select 1 from sqlite_master where type='table' and name='pools'"))
  run("update pools set due=null where state='open' and post in (select id from posts where demo>0)")

const list = [
  {
    title: '帮我做一张 Minecraft 建筑地图',
    body: '想要一张能直接导入的 Minecraft 存档或结构文件，里面是一座有特色的建筑，比如城堡、小镇或者空岛基地，风格随你。\n\n交成果时附上存档或文件的下载链接，最好再配几张游戏内截图。',
  },
  {
    was: '用 NovelAI 或 Midjourney 帮我生成一组图',
    title: '用 NovelAI 或 Midjourney 给 OwQ 生成人形角色图',
    body: '我的构想：把 OwQ 画成一个人形角色，紫色调，好奇又有点呆萌。OwQ 本身当装饰元素就好，比如发饰、衣服上的图案或者手里的小道具，画风随你。\n\n生成 2 到 4 张，交成果时把图片贴上来，顺便附上你用的提示词。',
  },
  {
    was: '帮这个角色做一个 Live2D 模型',
    title: '给 OwQ 做一个拟人化 Live2D 模型',
    body: 'OwQ 的图在下面。想把它拟人化，做成一个简单的 Live2D 模型，能眨眼、张嘴、轻轻摇头，形象随你设计。\n\n![owq.png](attachment:owq.png)\n\n交成果时附上模型文件的下载链接，再录一小段动起来的效果。',
    image: 'owq.png',
  },
  {
    was: '帮我做一款 3D 塔防小游戏',
    title: '给角斗士棋网页游戏创作新模式',
    body: '角斗士棋是一款开源的网页棋类游戏，玩家从棋盘角落出发抢占地盘。想要一个全新的玩法模式，规则、棋盘和棋子都随你设计。\n\n交成果时附上能直接打开玩的网址，或者你改好的 GitHub 仓库。源码和在线版本在下面。\n\nhttps://github.com/chao571/Blokus\n\nhttps://www.blockturf.online',
  },
]

async function demoPicture(owner, name) {
  const data = await asset('demo/' + name, 'bytes').catch(async () =>
    platform ? Promise.reject(new Error('Missing demo picture')) : (await import('node:fs/promises')).readFile('public/demo/' + name),
  )
  return screenshots({ uid: owner, files: [{ originalname: name, buffer: data }] })
}
function attach(post, files) {
  for (const f of files || []) {
    if (f.key) run('delete from pending_objects where key=?', f.key)
    run(
      'insert into files(post,event,name,data,objectKey,thumb,digest,bytes,mime,width,height) values(?,?,?,?,?,?,?,?,?,?,?)',
      post,
      null,
      f.name,
      f.data,
      f.key,
      f.thumb,
      f.digest,
      f.bytes,
      f.mime || null,
      f.width || null,
      f.height || null,
    )
  }
}

const adminId = () => one('select id from users where admin=1 order by id limit 1')?.id

// Creates the four demos once, as the first admin.
export async function createDemos() {
  if (one("select 1 from meta where key='demos-v1'")) return
  const owner = adminId()
  if (!owner) return
  const pictures = {}
  for (const item of list) if (item.image) pictures[item.image] = await demoPicture(owner, item.image)
  atomic(() => {
    if (one("select 1 from meta where key='demos-v1'")) return
    run("insert into meta(key,value) values('demos-v1',?)", String(Date.now()))
    run("insert or ignore into meta(key,value) values('demos-v3',?)", String(Date.now()))
    let clock = Date.now() - list.length * 60000
    for (const item of list) {
      const created = (clock += 60000)
      const id = run(
        "insert into posts(owner,title,body,tags,links,private,repo,project,created,link,demo) values(?,?,?,'','[]',0,'',null,?,'',1)",
        owner,
        item.title,
        item.body,
        created,
      ).lastInsertRowid
      // The site funds the bounty, so a demo never touches the admin's own credits.
      adjust(owner, demoReward)
      freeze({ id, owner }, demoReward)
      run("update pools set due=null where post=? and state='open'", id)
      activity(id, owner, 'post', '', '', null, null, created)
      attach(id, pictures[item.image])
    }
  })
}

// Rewrites the demos posted before their current wording, once: new titles and text, and the
// new picture in place of the old one. Results and replies on them stay.
export async function refreshDemos() {
  if (one("select 1 from meta where key='demos-v3'")) return
  const owner = adminId()
  const find = (item) =>
    item.was &&
    (one('select id from posts where demo>0 and title=?', item.was) ||
      one('select id from posts where demo>0 and title=?', item.title))?.id
  const changed = list.filter(find)
  const pictures = {}
  const pictured = (item) => {
    const post = find(item)
    const names = all('select name from files where post=? and event is null', post).map((f) => f.name)
    return item.image && !(names.length === 1 && names[0] === item.image)
  }
  if (owner)
    for (const item of changed) if (pictured(item)) pictures[item.image] = await demoPicture(owner, item.image)
  atomic(() => {
    if (one("select 1 from meta where key='demos-v3'")) return
    run("insert into meta(key,value) values('demos-v3',?)", String(Date.now()))
    for (const item of changed) {
      const post = find(item)
      if (!post) continue
      const old = one('select title,body from posts where id=?', post)
      if (old.title !== item.title || old.body !== item.body)
        run('update posts set title=?, body=? where id=?', item.title, item.body, post)
      const names = all('select name from files where post=? and event is null', post).map((f) => f.name)
      if (item.image && !(names.length === 1 && names[0] === item.image)) {
        for (const f of all('select id,objectKey from files where post=? and event is null', post)) {
          // The old picture's stored copy is swept up by the regular object cleanup.
          if (f.objectKey) run('insert or replace into pending_objects values(?,0)', f.objectKey)
          run('delete from files where id=?', f.id)
        }
        attach(post, pictures[item.image])
      }
      run('update revisions set version=version+1 where post=?', post)
    }
  })
}

// Admin: open or close a demo. A closed demo stops scoring and leaves the ticker.
export function setDemo(post, open) {
  check(one('select 1 from posts where id=? and demo>0', post), '这不是 demo', 404)
  run('update posts set demo=? where id=?', open ? 1 : 2, post)
  run('update revisions set version=version+1 where post=?', post)
  return { id: post, open }
}
export const demoList = () =>
  all('select id,title,demo from posts where demo>0 order by id').map((x) => ({
    id: x.id,
    title: x.title,
    open: x.demo === 1,
  }))

// One-time reset, started by the OWQ_RESET secret. It first copies the whole database and every
// stored picture into the bucket under backup/<label>/, reads the copy back to check it, and only
// then removes everything but the admin accounts and the site settings, and posts the demos.
export async function resetFromSecret() {
  const secret = env.OWQ_RESET
  const bucket = platform?.bucket || (env.OWQ_RESET_FOLDER ? await folderBucket(env.OWQ_RESET_FOLDER) : null)
  if (!secret || !bucket) return
  const mark = 'reset:' + hash(secret)
  if (one('select 1 from meta where key=?', mark)) return
  const label = 'backup/' + new Date().toISOString().slice(0, 10) + '-prereset'
  const report = { label, started: new Date().toISOString(), tables: {}, objects: [] }
  try {
    // 1. Database copy.
    const tables = all(
      "select name,sql from sqlite_master where type='table' and name not like 'sqlite_%' and name not like '_cf_%' and name not like 'docs_%' and name<>'docs'",
    )
    const dump = { schema: all("select type,name,sql from sqlite_master where sql is not null"), tables: {} }
    for (const t of tables) {
      const rows = all(`select * from "${t.name}"`).map((row) => {
        const out = {}
        for (const [k, v] of Object.entries(row))
          out[k] = Buffer.isBuffer(v) ? { base64: v.toString('base64') } : v
        return out
      })
      dump.tables[t.name] = rows
      report.tables[t.name] = rows.length
    }
    const text = JSON.stringify(dump)
    await bucket.put(label + '/database.json', text, { httpMetadata: { contentType: 'application/json' } })
    const back = JSON.parse(await (await bucket.get(label + '/database.json')).text())
    for (const [name, n] of Object.entries(report.tables))
      check(back.tables[name]?.length === n, 'Backup check failed for ' + name)
    report.databaseBytes = text.length
    // 2. Picture copies.
    let cursor
    do {
      const page = await bucket.list({ prefix: 'owq/', cursor })
      for (const o of page.objects) {
        const body = await bucket.get(o.key)
        const bytes = new Uint8Array(await body.arrayBuffer())
        await bucket.put(label + '/' + o.key, bytes)
        const head = await bucket.head(label + '/' + o.key)
        check(head && head.size === o.size && bytes.length === o.size, 'Backup check failed for ' + o.key)
        report.objects.push({ key: o.key, size: o.size })
      }
      cursor = page.truncated ? page.cursor : null
    } while (cursor)
    await bucket.put(label + '/report.json', JSON.stringify({ ...report, backedUp: true }))

    // 3. Wipe. Keep admin accounts, their sign-in links and sessions, and the site settings.
    const keep = new Set(['meta', 'users', 'sessions', 'oauth_accounts'])
    exec('drop trigger if exists journal_no_delete')
    atomic(() => {
      run('delete from sessions where user is null or user not in (select id from users where admin=1)')
      run('delete from oauth_accounts where user_id not in (select id from users where admin=1)')
      // Rounds and results point at each other; check foreign keys only once everything is gone.
      run('pragma defer_foreign_keys = on')
      run('update pools set winner=null')
      if (all("select name from pragma_table_info('users')").some((c) => c.name === 'photo_file'))
        run('update users set photo_file=null')
      const names = tables.map((t) => t.name).filter((n) => !keep.has(n))
      const filled = () => names.filter((n) => one(`select 1 from "${n}" limit 1`))
      const why = {}
      // Delete children before parents, and again for rows that triggers add while deleting.
      let left = filled()
      for (let pass = 0; left.length && pass < 20; pass++) {
        for (const n of left)
          try {
            run(`delete from "${n}"`)
          } catch (e) {
            why[n] = e.message
          }
        left = filled()
      }
      check(!left.length, 'Could not clear ' + left.map((n) => n + ' (' + why[n] + ')').join(', '))
      if (one("select 1 from sqlite_master where name='docs'")) run('delete from docs')
      run('delete from users where admin is not 1')
      const userColumns = all("select name from pragma_table_info('users')").map((c) => c.name)
      const reset = ['balance', 'frozen', 'reputation'].filter((c) => userColumns.includes(c))
      if (reset.length) run(`update users set ${reset.map((c) => c + '=0').join(',')}`)
      if (userColumns.includes('photo_file')) run('update users set photo_file=null')
      for (const u of all('select id from users'))
        run(
          "insert into journal(user,reason,ref,delta,held,rep,created) values(?,'starter','signup',(select cast(value as integer) from meta where key='credit-start'),0,0,?)",
          u.id,
          Date.now(),
        )
      run("delete from meta where key in ('demos-v1')")
      run('insert into meta(key,value) values(?,?)', mark, String(Date.now()))
    })
    exec(
      "create trigger if not exists journal_no_delete before delete on journal begin select raise(abort,'Immutable journal'); end;",
    )
    for (const o of report.objects) await bucket.delete(o.key)

    // 4. Demos.
    await createDemos()
    report.done = new Date().toISOString()
    report.demos = demoList()
    await bucket.put(label + '/report.json', JSON.stringify({ ...report, backedUp: true }))
  } catch (e) {
    exec(
      "create trigger if not exists journal_no_delete before delete on journal begin select raise(abort,'Immutable journal'); end;",
    )
    report.error = String(e?.message || e)
    console.error('Reset stopped', report.error)
    try {
      await bucket.put(label + '/report.json', JSON.stringify(report))
    } catch {}
  }
}

// For tests and self-hosting: a folder that behaves like the parts of an R2 bucket used above.
export async function folderBucket(root) {
  const fs = await import('node:fs/promises')
  const path = await import('node:path')
  const file = (key) => path.join(root, ...key.split('/'))
  const walk = async (dir) => {
    const out = []
    for (const d of await fs.readdir(dir, { withFileTypes: true }).catch(() => []))
      if (d.isDirectory()) out.push(...(await walk(path.join(dir, d.name))))
      else out.push(path.join(dir, d.name))
    return out
  }
  return {
    async put(key, body) {
      await fs.mkdir(path.dirname(file(key)), { recursive: true })
      await fs.writeFile(file(key), typeof body === 'string' ? body : Buffer.from(body))
    },
    async get(key) {
      const data = await fs.readFile(file(key)).catch(() => null)
      return (
        data && {
          text: async () => data.toString('utf8'),
          arrayBuffer: async () => data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
        }
      )
    },
    async head(key) {
      const st = await fs.stat(file(key)).catch(() => null)
      return st && { size: st.size }
    },
    async list({ prefix }) {
      const objects = []
      for (const f of await walk(root)) {
        const key = path.relative(root, f).split(path.sep).join('/')
        if (key.startsWith(prefix)) objects.push({ key, size: (await fs.stat(f)).size })
      }
      return { objects, truncated: false }
    },
    async delete(key) {
      await fs.rm(file(key), { force: true })
    },
  }
}

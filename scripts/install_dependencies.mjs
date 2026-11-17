// Bootstrap a pinned official npm CLI only when the supplied Node runtime has no npm command.
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const directory=path.join(root,'tmp/npm-cli'),cli=path.join(directory,'package/bin/npm-cli.js');
if(!existsSync(cli)){
  const response=await fetch('https://registry.npmjs.org/npm/12.2.2',{signal:AbortSignal.timeout(45000)});
  if(!response.ok)throw new Error('无法读取官方npm包信息');
  const meta=await response.json();
  if(!meta.dist.tarball.startsWith('https://registry.npmjs.org/npm/'))throw new Error('npm来源不匹配');
  const download=await fetch(meta.dist.tarball,{signal:AbortSignal.timeout(45000)});if(!download.ok)throw new Error('npm下载失败');
  const bytes=Buffer.from(await download.arrayBuffer());
  if('sha512-'+createHash('sha512').update(bytes).digest('base64')!==meta.dist.integrity)throw new Error('npm完整性校验失败');
  await mkdir(directory,{recursive:true});const archive=path.join(root,'tmp/npm-cli.tgz');await writeFile(archive,bytes);
  execFileSync('tar',['-xf',archive,'-C',directory],{cwd:root,windowsHide:true,stdio:'inherit'});
}
const meta=JSON.parse(await readFile(path.join(directory,'package/package.json'),'utf8'));
if(meta.version!=='12.2.2')throw new Error('本地npm引导版本不一致');
execFileSync(process.execPath,[cli,'ci','--ignore-scripts','--no-audit','--no-fund'],{cwd:root,windowsHide:true,stdio:'inherit'});

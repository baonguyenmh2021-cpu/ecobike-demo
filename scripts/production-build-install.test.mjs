import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {buildVercelConfig} from './configure-vercel.mjs';

test('actual production npm install keeps build tools only when explicitly included and never runs lifecycle hooks', () => {
  const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
  const npmCli=process.env.npm_execpath ?? path.join(path.dirname(process.execPath),'node_modules/npm/bin/npm-cli.js');
  assert.ok(fs.existsSync(npmCli),'Run with an installed npm CLI');
  const fixtures=path.join(root,'test-results');fs.mkdirSync(fixtures,{recursive:true});
  const dir=fs.mkdtempSync(path.join(fixtures,'production-install-'));
  const app=path.join(dir,'app'),tool=path.join(dir,'tool'),marker=path.join(dir,'unexpected-hook.txt');
  fs.mkdirSync(app);fs.mkdirSync(tool);
  const hook="require('node:fs').writeFileSync(process.env.ECOBIKE_BUILD_PROBE_HOOK_MARKER,'unexpected lifecycle execution')";
  fs.writeFileSync(path.join(tool,'package.json'),JSON.stringify({name:'ecobike-build-probe',version:'1.0.0',bin:{'ecobike-build-probe':'probe.cjs'},scripts:{postinstall:'node hook.cjs'}}));
  fs.writeFileSync(path.join(tool,'probe.cjs'),"#!/usr/bin/env node\nconsole.log('BUILD_TOOL_AVAILABLE');\n");
  fs.writeFileSync(path.join(tool,'hook.cjs'),hook);
  fs.writeFileSync(path.join(app,'hook.cjs'),hook);
  fs.writeFileSync(path.join(app,'package.json'),JSON.stringify({name:'build-install-fixture',version:'1.0.0',private:true,devDependencies:{'ecobike-build-probe':'file:../tool'},scripts:{postinstall:'node hook.cjs'}}));
  const env={...process.env,NODE_ENV:'production',ECOBIKE_BUILD_PROBE_HOOK_MARKER:marker,npm_config_cache:path.join(root,'.cache/npm')};
  function npm(args){
    const result=spawnSync(process.execPath,[npmCli,...args,'--offline','--no-audit','--no-fund'],{cwd:app,env,encoding:'utf8',windowsHide:true,timeout:30000});
    assert.equal(result.status,0,`Isolated npm fixture failed: ${result.stderr}`);
    assert.equal(fs.existsSync(marker),false,'Dependency/root lifecycle hook must not execute');
  }
  npm(['install','--package-lock-only','--ignore-scripts']);
  npm(['ci','--ignore-scripts']);
  const bin=path.join(app,'node_modules/.bin/ecobike-build-probe'+(process.platform==='win32'?'.cmd':''));
  assert.equal(fs.existsSync(bin),false,'NODE_ENV=production omits build-only dependencies without include');
  const blueprint=fs.readFileSync(path.join(root,'render.yaml'),'utf8');
  const renderInstall=blueprint.match(/^\s+buildCommand:\s*(.*?)\s*&&/m)?.[1];
  assert.ok(renderInstall?.startsWith('npm ci '));
  for(const command of [renderInstall,buildVercelConfig('https://api.example.test').installCommand]){
    npm(command.trim().split(/\s+/).slice(1));
    assert.ok(fs.existsSync(bin),'Actual provider command must install build executable');
    const run=spawnSync(process.execPath,[path.join(app,'node_modules/ecobike-build-probe/probe.cjs')],{cwd:app,env,encoding:'utf8',windowsHide:true});
    assert.equal(run.status,0);assert.equal(run.stdout.trim(),'BUILD_TOOL_AVAILABLE');
  }
});

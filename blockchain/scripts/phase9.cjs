// A dedicated Windows test fixture. Neither the site nor RPC ever receives signing keys.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHmac } = require('node:crypto');
const { setTimeout: sleep } = require('node:timers/promises');
if (process.platform === 'win32') require('node:dns').setDefaultResultOrder('ipv4first');
const { Wallet, Contract, FetchRequest, JsonRpcProvider, keccak256, parseEther } = require('ethers');
const spec = require('../../backend/src/constants/contract.json');
const origin = 'https://healthcare-academic-demo-79kr.onrender.com';
const address = '0x2604c7EF3FE6605086ca1Ae1b00dc75335dd1efe';
const endpoint = 'https://sepolia-rollup.arbitrum.io/rpc';
const chainId = 421614;
const [step, dir] = process.argv.slice(2);
let stage = 'initialization';
class TestStop extends Error {}
function check(value, reason) { if (!value) throw new TestStop('STOP ' + reason); }
const connection = new FetchRequest(endpoint);
connection.timeout = 20000;
const rpc = new JsonRpcProvider(connection, chainId, { batchMaxCount: 1, cacheTimeout: -1 });
const contract = new Contract(address, spec.abi, rpc);
async function network() {
  const previous = stage;
  stage = 'Arbitrum RPC chain ID';
  check(Number(await rpc.send('eth_chainId', [])) === chainId, 'wrong network');
  stage = 'deployed contract code';
  check(keccak256(await rpc.getCode(address)) === spec.runtimeHash, 'contract mismatch');
  stage = previous;
}
// Free instances can sleep during finality waits. Retry only a public GET.
async function ready() {
  stage = 'hosted API readiness';
  for (let i = 0; i < 5; i++) {
    let response;
    try {
      response = await fetch(origin + '/api/roles', {
        redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(30000),
      });
      if (response.ok) {
        const data = await response.json();
        check(['PATIENT','DOCTOR'].every(role => data.roles?.includes(role)), 'unexpected API');
        return;
      }
      await response.body?.cancel();
      check([502,503,504].includes(response.status), 'HTTP ' + response.status);
    } catch (err) {
      if (err instanceof TestStop || (err.name !== 'TimeoutError' &&
          !['ECONNRESET','ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT','UND_ERR_SOCKET'].includes(err.cause?.code))) throw err;
    }
    if (i < 4) {
      console.log('Waiting for hosted API. Retrying public readiness check in 10 seconds.');
      await sleep(10000);
    }
  }
  check(false, 'hosted API unavailable');
}
async function api(actor, route, body, allowed = [200]) {
  stage = route.split('/').slice(0, 2).join('/');
  const form = body instanceof FormData;
  const res = await fetch(origin + '/api/' + route, {
    method: body === undefined ? 'GET' : 'POST', redirect: 'error', signal: AbortSignal.timeout(90000),
    headers: { Origin: origin, ...(actor.cookie ? { Cookie: actor.cookie } : {}),
      ...(body && !form ? { 'Content-Type': 'application/json' } : {}) },
    body: form ? body : JSON.stringify(body),
  });
  check(allowed.includes(res.status), 'HTTP ' + res.status);
  if (route === 'auth/login') {
    const cookie = res.headers.get('set-cookie') || '';
    check(/;\s*HttpOnly/i.test(cookie) && /;\s*Secure/i.test(cookie), 'cookie flags');
    actor.cookie = cookie.split(';')[0];
  }
  if (res.status === 403 || res.status === 401) return null;
  return route.endsWith('/retrieve') ? res.text() : res.json();
}
async function main() {
  check(['prepare', 'run', 'recover'].includes(step) && !process.env.CI, 'Windows interactive test only');
  stage = 'PowerShell input';
  let input = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    input += chunk;
    check(input.length <= 2048, 'unexpected input size');
  }
  const { seed, invite } = JSON.parse(input.trim());
  stage = 'Windows test key';
  check(typeof seed === 'string' && Buffer.from(seed, 'base64').toString('base64') === seed &&
    Buffer.from(seed, 'base64').length === 32, 'test state');
  stage = 'test wallet derivation';
  const derive = label => createHmac('sha256', Buffer.from(seed, 'base64')).update(label).digest('hex');
  const actors = ['PatientA','PatientB','DoctorA','DoctorB'].map((label,i) => {
    const wallet = new Wallet('0x' + derive('wallet-' + label), rpc);
    return { wallet, label, role: i < 2 ? 'PATIENT' : 'DOCTOR',
      email: derive('mail-' + label).slice(0,20) + '@example.invalid',
      password: 'Xy7!' + derive('pwd-' + label).slice(0,32),
      note: 'SYNTHETIC ONLY ' + label + ' ' + derive('fixture-' + label).slice(0,16) };
  });
  const [a,b,x,y] = actors;
  stage = 'local journal';
  const file = path.join(dir, 'journal.json');
  const j = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file,'utf8')) : { owner:a.wallet.address };
  check(j.owner === a.wallet.address, 'wrong journal');
  function save() {
    fs.writeFileSync(file + '.tmp', JSON.stringify(j), {mode:0o600});
    fs.renameSync(file + '.tmp', file);
  }
  await network();
  stage = 'test balance';
  const balance = await rpc.getBalance(a.wallet.address);
  console.log('Arbitrum Sepolia only. Synthetic Patient A public address:', a.wallet.address);
  console.log('Test balance (wei)', String(balance));
  if (step === 'prepare') {
    console.log('PASS verified RPC network and contract runtime. No transactions sent.');
    return;
  }
  stage = 'test authorization';
  if (step === 'recover') check(j.finished, 'complete the initial run before recovery');
  if (step === 'run') {
    check(/^[a-zA-Z0-9_-]{32,128}$/.test(invite), 'invalid registration code format');
    check(j.started || balance >= parseEther('0.0008'), 'use the free faucet on Arbitrum Sepolia');
    j.started = true; save();
  }
  await ready();
  for (const p of actors) {
    const account = { name:'Synthetic ' + p.label, role:p.role, email:p.email, password:p.password };
    if (!j[p.label]) {
      check(step === 'run', 'missing account');
      await api(p, 'auth/register', { ...account, invite }, [201,409]);
      j[p.label] = true; save();
    }
    p.user = (await api(p, 'auth/login', {email:p.email,password:p.password})).user;
    const cfg = await api(p, 'chain');
    check(p.user.role === p.role && cfg.mode === 'arbitrumSepolia' && cfg.chainId === chainId &&
      cfg.contract === address.toLowerCase() && cfg.storage === 'pinata', 'unexpected live configuration');
  }
  console.log('PASS four synthetic logins and hosted network checks');
  async function send(key, p, request, event, target) {
    check(step === 'run', 'recovery cannot send transactions');
    stage = key;
    await network();
    if (!j[key]) {
      const tx = await p.wallet.populateTransaction({ ...request, chainId });
      if (request.data) tx.gasLimit = tx.gasLimit * 13n / 10n;
      const fee = tx.maxFeePerGas ?? tx.gasPrice;
      check(tx.gasLimit * fee <= parseEther('0.00009'), 'fee cap exceeded');
      const raw = await p.wallet.signTransaction(tx);
      j[key] = keccak256(raw); save(); // Never blindly resend on interruption.
      console.log('Saved test hash',j[key]);
      await rpc.broadcastTransaction(raw);
    }
    const hash = j[key];
    console.log(key, 'https://sepolia.arbiscan.io/tx/' + hash);
    const receipt = await rpc.getTransactionReceipt(hash) || await rpc.waitForTransaction(hash, 1, 90000);
    const tx = await rpc.getTransaction(hash);
    check(receipt?.status === 1 && tx.chainId === BigInt(chainId) && tx.from === p.wallet.address &&
      tx.to === request.to && tx.data === (request.data || '0x') && tx.value === (request.value || 0n) &&
      receipt.blockHash === (await rpc.getBlock(receipt.blockNumber)).hash, 'receipt mismatch');
    if (event) {
      const log = receipt.logs.find(l => l.address === address);
      const item = log && contract.interface.parseLog(log);
      check(item?.name === event && (item.args.patient || item.args.doctor) === p.wallet.address &&
        (!target || (item.args.cid || item.args.provider?.toLowerCase()) === target), 'event mismatch');
    }
    return receipt.blockNumber;
  }
  async function refreshSessions() {
    await ready();
    // Only authenticate when resuming work. Do not keep Render awake while waiting.
    for (const p of actors) {
      const active = await api(p,'auth/me',undefined,[200,401]);
      if (!active) {
        const session = await api(p,'auth/login',{email:p.email,password:p.password});
        check(session.user.id===p.user.id,'account changed');
      } else check(active.user.id===p.user.id,'unexpected session');
    }
  }
  async function finalized(height) {
    stage = 'testnet finality';
    let failures = 0;
    for (let i=0; i<80; i++) {
      let block;
      try {
        block = await rpc.getBlock('finalized');
        failures = 0;
      } catch (err) {
        const transient = ['ECONNRESET','ETIMEDOUT','EAI_AGAIN','TIMEOUT','ECONNREFUSED'];
        if (![err.code, err.cause?.code, err.info?.error?.code].some(c => transient.includes(c))
            || ++failures > 5) throw err;
        console.log('Finality read interrupted. Retrying in 30 seconds.', failures, '/ 5');
        await sleep(30000);
        continue;
      }
      if (block && block.number >= height) return refreshSessions();
      if (i % 5 === 0) console.log('Waiting for finalized block', height);
      await sleep(30000);
    }
    check(false,'still pending. Resume later with run');
  }
  if (step === 'run' && !j.roles) {
    for (const p of [b,x,y]) {
      const value = parseEther(p===b ? '0.00025' : '0.00012');
      await send('fund'+p.label, a, {to:p.wallet.address,value});
    }
    let height = 0;
    for (const p of actors) {
      const role = p===a || p===b ? 'Patient' : 'Doctor';
      const data = contract.interface.encodeFunctionData('register'+role);
      height = Math.max(height, await send('role'+p.label,p,{to:address,data},role+'Registered'));
    }
    await finalized(height);
    j.roles = true; save();
  }
  for (const p of actors) {
    if (!p.user.walletAddress) {
      check(step==='run','missing wallet link');
      const data = {walletAddress:p.wallet.address};
      const {message} = await api(p,'auth/challenge',data);
      const lines = message.split('\n');
      const expected = ['Sign this message to authenticate with MedChain L2.','',
        'Account: '+p.user.id,'Origin: '+origin,'Chain: '+chainId,'Action: link','Wallet: '+p.wallet.address,
        lines[7],lines[8],'','This request will NOT trigger any blockchain transaction or gas fee.'];
      check(expected.join('\n')===message && /^Nonce: [0-9a-f]{32}$/.test(lines[7]) &&
        /^Expires: [0-9T:.Z-]+$/.test(lines[8]), 'unexpected signing challenge');
      await api(p,'auth/verify',{...data,signature:await p.wallet.signMessage(message)});
      p.user = (await api(p,'users/'+p.user.id+'/wallet',data)).user;
    }
    check(p.user.walletAddress.toLowerCase()===p.wallet.address.toLowerCase(),'wrong linked wallet');
  }
  console.log('PASS independent wallet roles and links');
  async function batch(method,pairs) {
    let height = 0;
    const pending = [];
    for (const [p,d] of pairs) {
      const key = method+p.label;
      if (j[key+'Done']) continue;
      const upload = method==='addRecord';
      const grant = method==='grantAccess';
      const path = upload ? 'records/upload' : 'access/'+(grant?'grant':'revoke')+'-by-doctor-id';
      const body = upload ? new FormData() : {doctorId:d.user.doctorId};
      if (upload) body.append('file',new Blob([p.note],{type:'text/plain'}),'synthetic.txt');
      if (!j[key+'Op']) {
        const existing = (await api(p,'chain/operations')).pending;
        check(existing.length===0,'unresolved previous operation');
        j[key+'Op'] = (await api(p,path,body,[202])).operation;
        save();
      }
      const op = j[key+'Op'];
      check(op.method===method && op.contract===address.toLowerCase() && op.chainId===chainId &&
        op.patient===p.wallet.address.toLowerCase() && /^[0-9a-f-]{36}$/.test(op.id) &&
        (upload ? /^(b[a-z2-7]{58}|Qm[1-9A-HJ-NP-Za-km-z]{44})$/.test(op.target) :
          op.target===d.wallet.address.toLowerCase()),'unexpected operation');
      const data = contract.interface.encodeFunctionData(method,[op.target]);
      const event = upload ? 'RecordAdded' : grant ? 'AccessGranted' : 'AccessRevoked';
      height = Math.max(height,await send(key,p,{to:address,data},event,op.target));
      pending.push({p,key,op});
    }
    if (!pending.length) return;
    await finalized(height);
    for (const {p,key,op} of pending) {
      const result = await api(p,'chain/operations/'+op.id,{txHash:j[key]},[200,202,409]);
      if (result.status!=='confirmed') {
        check(!(await api(p,'chain/operations')).pending.some(o=>o.id===op.id),'confirmation pending, resume later');
        if (method==='addRecord') {
          check((await api(p,'records')).records.some(r=>r.txHash===j[key]),'unverified upload');
        } else {
          const expected = method==='grantAccess';
          check(await contract.hasAccess(p.wallet.address,op.target)===expected,'unverified consent');
        }
      } else check(result.txHash===j[key],'wrong confirmation');
      j[key+'Done']=true; save();
    }
    console.log('Confirmed',method);
  }
  async function matrix(revoked) {
    for (const [p,doctor] of [[a,x],[b,y]]) {
      const rows = (await api(p,'records')).records;
      check(rows.length===1 && rows[0].txHash===j['addRecord'+p.label],'record count or hash');
      const record = rows[0];
      const stored = await contract.getRecord(record.onChainRecordId);
      check(stored.patient===p.wallet.address && stored.cid===record.cid,'record ownership');
      const route = 'records/'+record.id+'/retrieve';
      check(await api(p,route)===p.note,'patient decryption');
      for (const d of [x,y]) {
        const allowed = d===doctor && !(p===a && revoked);
        check(await contract.hasAccess(p.wallet.address,d.wallet.address)===allowed,'on-chain access');
        const result = await api(d,route,undefined,[allowed?200:403]);
        check(result===(allowed?p.note:null),'doctor access');
      }
    }
    console.log('PASS ownership, exact plaintext recovery and doctor isolation. Revoked A:',revoked);
  }
  if (step==='run' && !j.finished) {
    await batch('addRecord',[[a],[b]]);
    await batch('grantAccess',[[a,x],[b,y]]);
    if (!j.checkedGrants) { await matrix(false); j.checkedGrants=true; save(); }
    await batch('revokeAccess',[[a,x]]);
  }
  await matrix(true);
  for (const p of actors) await api(p,'auth/logout',{});
  if (step==='run') { j.finished=true; save(); }
  console.log(step==='run'?'PASS initial checks. Ready for Render restart.':'PASS recovery checks.');
}
main().catch(e=>{
  // Never forward raw errors: JSON snippets, request bodies and headers can contain secrets.
  const safeCodes = new Set(['EACCES','ENOENT','EPERM','EAGAIN','ENOTFOUND','EAI_AGAIN',
    'ETIMEDOUT','ECONNRESET','ECONNREFUSED','ENETUNREACH','EHOSTUNREACH','TIMEOUT',
    'CERT_HAS_EXPIRED','UNABLE_TO_VERIFY_LEAF_SIGNATURE','SELF_SIGNED_CERT_IN_CHAIN',
    'UNABLE_TO_GET_ISSUER_CERT_LOCALLY','ERR_TLS_CERT_ALTNAME_INVALID',
    'NETWORK_ERROR','SERVER_ERROR','BAD_DATA','UNKNOWN_ERROR','INSUFFICIENT_FUNDS']);
  const code = [e?.cause?.code,e?.info?.error?.code,e?.code].find(c => safeCodes.has(c));
  const reason = e instanceof TestStop ? e.message : e instanceof SyntaxError ? 'Invalid JSON' :
    code || (e?.name === 'TimeoutError' ? 'TIMEOUT' : 'Unexpected failure');
  console.error('Stopped at',stage,reason);
  process.exitCode=1;
}).finally(()=>rpc.destroy());

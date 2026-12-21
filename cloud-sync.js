(() => {
  const key = 'parttime-pay-v1';
  const metaKey = 'payroll-cloud-sync-v1';
  const nav = document.querySelector('.dashboard-nav');
  if (!nav) return;
  const button = document.createElement('button');
  button.type = 'button'; button.id = 'cloudSyncNav'; button.textContent = '클라우드 동기화 ›';
  nav.append(button);
  const dialog = document.createElement('dialog');
  dialog.id = 'cloudSyncDialog'; dialog.className = 'modal';
  dialog.innerHTML = `<div class="formhead"><h2>클라우드 동기화</h2></div>
  <div class="formbody">
   <p id="cloudStatus" role="status">연결 상태를 확인합니다.</p>
   <form id="cloudLogin">
    <label class="field">이메일<input name="email" type="email" autocomplete="username" required></label>
    <label class="field">비밀번호<input name="password" type="password" autocomplete="current-password" required></label>
    <button type="submit" class="back">클라우드 로그인</button>
   </form>
   <div id="cloudActions" hidden>
    <button type="button" class="back" id="cloudUpload">이 기기 데이터를 클라우드에 저장</button>
    <button type="button" class="back" id="cloudDownload">클라우드 데이터 가져오기</button>
    <button type="button" class="back" id="cloudLogout">클라우드 로그아웃</button>
   </div>
  </div>
  <div class="formactions"><button type="button" id="cloudClose">닫기</button></div>`;
  document.body.append(dialog);
  const el = id => document.getElementById(id);
  const status = text => { el('cloudStatus').textContent = text; };
  const read = () => { try { return JSON.parse(localStorage.getItem(metaKey) || 'null'); } catch { return null; } };
  const write = value => localStorage.setItem(metaKey, JSON.stringify(value));
  let connected = false, busy = false, paused = false, timer;
  async function api(method, body) {
    const response = await fetch('/api/payroll', {
      method, credentials: 'same-origin', cache: 'no-store',
      ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {})
    });
    let data; try { data = await response.json(); } catch { data = {}; }
    if (!response.ok) throw Object.assign(new Error(data.error || 'unavailable'), { status: response.status });
    return data;
  }
  function view(signedIn) {
    connected = signedIn;
    el('cloudLogin').hidden = signedIn; el('cloudActions').hidden = !signedIn;
  }
  function problem(error) {
    if (error.status === 401) { view(false); status('클라우드 로그인이 필요합니다.'); }
    else if (error.status === 409) { paused = true; status('다른 기기에서 데이터가 변경되어 동기화를 중지했습니다. 내용을 확인한 후 가져오기 또는 저장을 선택해 주세요.'); }
    else status('연결할 수 없습니다. Vercel 환경변수와 Supabase SQL 설정을 확인해 주세요.');
  }
  async function check() {
    try {
      const { record } = await api('GET'); view(true);
      status(record ? '클라우드 데이터가 있습니다. 처음 연결 시 가져오기 또는 저장을 선택해 주세요.' : '연결되었습니다. 이 기기 데이터를 처음 저장할 수 있습니다.');
      return record;
    } catch (error) { problem(error); return undefined; }
  }
  async function upload(revision) {
    const snapshot = localStorage.getItem(key);
    if (!snapshot) { status('저장할 로컬 데이터가 없습니다.'); return; }
    const { record } = await api('PUT', { state: JSON.parse(snapshot), revision });
    const dirty = localStorage.getItem(key) !== snapshot;
    write({ revision: record.revision, dirty }); paused = false;
    status('클라우드에 저장했습니다.');
    if (dirty) schedule();
  }
  async function push() {
    const meta = read();
    if (!connected || busy || paused || !meta?.dirty) return;
    busy = true;
    try { await upload(meta.revision); } catch (error) { problem(error); }
    finally { busy = false; }
  }
  function schedule() { clearTimeout(timer); timer = setTimeout(push, 1200); }
  window.addEventListener('payroll-local-save', () => {
    const meta = read(); if (!meta) return;
    write({ ...meta, dirty: true }); schedule();
  });
  button.onclick = () => { dialog.showModal(); if (!connected) check(); };
  el('cloudClose').onclick = () => dialog.close();
  el('cloudLogin').onsubmit = async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    try {
      await api('POST', { email: values.get('email'), password: values.get('password') });
      form.reset(); paused = false; await check(); if (read()) await poll();
    } catch (error) { status(error.status === 401 ? '이메일, 비밀번호 또는 허용 계정을 확인해 주세요.' : '클라우드 설정을 확인해 주세요.'); }
  };
  el('cloudUpload').onclick = async () => {
    try {
      const { record } = await api('GET');
      if (!window.confirm(record ? '클라우드 데이터를 이 기기의 데이터로 덮어쓸까요?' : '이 기기의 데이터를 클라우드에 저장할까요?')) return;
      await upload(record?.revision || 0);
    } catch (error) { problem(error); }
  };
  el('cloudDownload').onclick = async () => {
    try {
      const { record } = await api('GET');
      if (!record) { status('클라우드에 저장된 데이터가 없습니다.'); return; }
      if (!window.confirm('이 기기의 데이터를 클라우드 데이터로 교체할까요?')) return;
      localStorage.setItem(key, JSON.stringify(record.state));
      write({ revision: record.revision, dirty: false }); location.reload();
    } catch (error) { problem(error); }
  };
  el('cloudLogout').onclick = async () => {
    try { await api('DELETE'); view(false); paused = true; status('클라우드에서 로그아웃했습니다.'); }
    catch (error) { problem(error); }
  };
  async function poll() {
    const meta = read();
    if (!meta || busy || paused) return;
    try {
      const { record } = await api('GET'); view(true);
      if (!record) return;
      if (meta.dirty) {
        if (record.revision !== meta.revision) { problem({ status: 409 }); return; }
        await push(); return;
      }
      if (record.revision !== meta.revision && !document.querySelector('dialog[open]') &&
          !document.activeElement?.matches('input,textarea,select,[contenteditable]')) {
        localStorage.setItem(key, JSON.stringify(record.state));
        write({ revision: record.revision, dirty: false }); location.reload();
      }
    } catch (error) { problem(error); }
  }
  setInterval(poll, 15000);
  if (read()) poll();
})();

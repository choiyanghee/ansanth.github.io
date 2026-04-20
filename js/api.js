/**
 * Apps Script 백엔드 통신 모듈
 * ----------------------------------------------------------
 * CORS 이슈를 피하기 위해 POST 요청을 'text/plain' 으로 전송합니다.
 * (Apps Script 의 doPost 는 postData.contents 로 원문을 수신)
 */
(function () {
  const cfg = window.APP_CONFIG || {};
  const hasBackend = () => !!(cfg.GAS_WEB_APP_URL && cfg.GAS_WEB_APP_URL.trim());

  async function callApi(action, payload = {}) {
    if (!hasBackend()) {
      throw new Error('BACKEND_NOT_CONFIGURED');
    }
    const url = cfg.GAS_WEB_APP_URL;
    const body = JSON.stringify({
      action,
      secret: cfg.SHARED_SECRET || '',
      ...payload
    });
    const res = await fetch(url, {
      method: 'POST',
      // Apps Script 는 preflight 를 피하기 위해 text/plain 으로 보냅니다.
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body
    });
    if (!res.ok) {
      throw new Error('HTTP ' + res.status);
    }
    const text = await res.text();
    try {
      const json = JSON.parse(text);
      return json;
    } catch (e) {
      throw new Error('응답 파싱 실패: ' + text.slice(0, 200));
    }
  }

  async function ping() {
    try {
      const r = await callApi('ping', {});
      return !!r.ok;
    } catch (_) {
      return false;
    }
  }

  // ---------- 파일을 base64 로 변환 ----------
  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => {
        const result = fr.result || '';
        const idx = String(result).indexOf(',');
        resolve(idx >= 0 ? result.slice(idx + 1) : result);
      };
      fr.onerror = reject;
      fr.readAsDataURL(file);
    });
  }

  // ---------- 파일 해시(중복 판별용) ----------
  async function fileHash(file) {
    const buf = await file.arrayBuffer();
    const hashBuf = await crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(hashBuf))
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');
  }

  window.API = {
    hasBackend,
    ping,
    call: callApi,
    fileToBase64,
    fileHash,
    // 편의 메서드
    checkDuplicate: (userName, hash) => callApi('checkDuplicate', { userName, fileHash: hash }),
    upload: (payload) => callApi('upload', payload),
    list: (userName) => callApi('list', { userName }),
    update: (payload) => callApi('update', payload),
    remove: (id) => callApi('delete', { id }),
    stats: () => callApi('stats', {}),
    exportUrl: () => callApi('exportUrl', {})
  };
})();

/**
 * 메인 앱 로직
 * - 이름 입력 → 메인 → 업로드 → 검토 모달 → 저장(구글 드라이브/시트)
 * - 목록/검색/수정/삭제
 */
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  const State = {
    userName: '',
    records: [],
    pendingExtract: null // { file, parsed, raw, hash, fileBase64, mimeType, duplicate }
  };

  // ==================== 초기화 ====================
  document.addEventListener('DOMContentLoaded', init);

  async function init() {
    $('#app-version').textContent = (window.APP_CONFIG?.VERSION) || '2.0.0';
    bindNameScreen();
    bindMainScreen();
    bindReviewModal();
    bindAdminEntry();
    renderRecentNames();
    await checkBackend();
  }

  async function checkBackend() {
    const badge = $('#connection-badge');
    if (!API.hasBackend()) {
      badge.classList.remove('hidden');
      badge.classList.remove('online');
      badge.classList.add('offline');
      badge.innerHTML = '<span class="w-2 h-2 rounded-full bg-rose-400"></span><span>백엔드 미설정</span>';
      Toast.warning('Apps Script 백엔드가 설정되지 않았습니다. SETUP_GUIDE.md 를 참고해 주세요.', 6000);
      return;
    }
    const ok = await API.ping();
    badge.classList.remove('hidden');
    if (ok) {
      badge.classList.add('online');
      badge.innerHTML = '<span class="w-2 h-2 rounded-full bg-emerald-400"></span><span>구글 연동됨</span>';
    } else {
      badge.classList.add('offline');
      badge.innerHTML = '<span class="w-2 h-2 rounded-full bg-rose-400"></span><span>연결 실패</span>';
      Toast.error('Apps Script에 연결할 수 없습니다. 배포 URL을 확인해 주세요.');
    }
  }

  // ==================== 이름 입력 화면 ====================
  function bindNameScreen() {
    $('#name-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = $('#name-input').value.trim();
      if (!name) return;
      enterApp(name);
    });
  }

  function renderRecentNames() {
    try {
      const recents = JSON.parse(localStorage.getItem('recent_names') || '[]');
      if (!recents.length) return;
      $('#recent-names').classList.remove('hidden');
      const wrap = $('#recent-names-list');
      wrap.innerHTML = '';
      recents.slice(0, 8).forEach(n => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'recent-chip';
        btn.textContent = n;
        btn.onclick = () => {
          $('#name-input').value = n;
          enterApp(n);
        };
        wrap.appendChild(btn);
      });
    } catch (_) {}
  }

  function saveRecentName(name) {
    try {
      let arr = JSON.parse(localStorage.getItem('recent_names') || '[]');
      arr = [name, ...arr.filter(x => x !== name)].slice(0, 10);
      localStorage.setItem('recent_names', JSON.stringify(arr));
    } catch (_) {}
  }

  function enterApp(name) {
    State.userName = name;
    saveRecentName(name);
    $('#name-screen').classList.add('hidden');
    $('#admin-screen').classList.add('hidden');
    $('#main-screen').classList.remove('hidden');
    $('#current-user-name').textContent = name;
    $('#user-initial').textContent = (name[0] || 'U').toUpperCase();
    loadRecords();
  }

  // ==================== 메인 화면 ====================
  function bindMainScreen() {
    $('#logout-btn').addEventListener('click', () => {
      State.userName = '';
      State.records = [];
      $('#main-screen').classList.add('hidden');
      $('#name-screen').classList.remove('hidden');
      $('#name-input').value = '';
      renderRecentNames();
    });

    const dz = $('#drop-zone');
    const fi = $('#file-input');
    dz.addEventListener('click', () => fi.click());
    dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('drag-over'); });
    dz.addEventListener('dragleave', () => dz.classList.remove('drag-over'));
    dz.addEventListener('drop', (e) => {
      e.preventDefault();
      dz.classList.remove('drag-over');
      handleFiles(e.dataTransfer.files);
    });
    fi.addEventListener('change', (e) => {
      handleFiles(e.target.files);
      fi.value = '';
    });

    $('#refresh-btn').addEventListener('click', loadRecords);
    $('#search-input').addEventListener('input', renderRecords);
    $('#open-sheet-btn').addEventListener('click', async () => {
      try {
        const r = await API.exportUrl();
        if (r?.url) window.open(r.url, '_blank');
      } catch (e) {
        Toast.error('시트 주소를 가져올 수 없습니다: ' + e.message);
      }
    });
  }

  // ==================== 파일 처리 ====================
  async function handleFiles(fileList) {
    const files = Array.from(fileList || []).filter(f => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'));
    if (!files.length) {
      Toast.warning('PDF 파일만 업로드할 수 있습니다.');
      return;
    }
    const progressWrap = $('#upload-progress');
    progressWrap.classList.remove('hidden');
    progressWrap.innerHTML = '';

    for (const file of files) {
      const row = document.createElement('div');
      row.className = 'upload-item';
      row.innerHTML = `
        <i class="fa-solid fa-file-pdf text-red-500"></i>
        <span class="file-name">${escapeHtml(file.name)}</span>
        <span class="status working">처리 중…</span>`;
      progressWrap.appendChild(row);
      try {
        await processOneFile(file, row);
      } catch (err) {
        row.querySelector('.status').className = 'status fail';
        row.querySelector('.status').textContent = '실패';
        Toast.error(`${file.name}: ${err.message}`);
      }
    }
  }

  async function processOneFile(file, rowEl) {
    const statusEl = rowEl.querySelector('.status');

    // 1) 해시 계산 (중복 체크)
    statusEl.textContent = '해시 계산…';
    const hash = await API.fileHash(file);

    // 2) 중복 체크
    let duplicate = false;
    if (API.hasBackend()) {
      try {
        const r = await API.checkDuplicate(State.userName, hash);
        duplicate = !!r?.duplicate;
      } catch (_) {}
    }

    // 3) 텍스트 추출
    statusEl.textContent = '텍스트 추출…';
    let { text } = await PDFExtractor.extractTextFromPdf(file);

    // 4) OCR 옵션 + 텍스트 부족하면 OCR
    const ocrOn = $('#ocr-toggle').checked;
    let ocrUsed = false;
    if (ocrOn || text.replace(/\s/g, '').length < 30) {
      statusEl.textContent = 'OCR 중… (이미지형 PDF)';
      try {
        const ocrText = await PDFExtractor.ocrPdf(file, {
          onProgress: (p) => {
            if (p.type === 'ocr-page') statusEl.textContent = `OCR ${p.page}/${p.total}`;
          }
        });
        if (ocrText && ocrText.length > text.length) {
          text = ocrText;
          ocrUsed = true;
        }
      } catch (err) {
        console.warn('OCR 실패:', err);
      }
    }

    // 5) 파싱
    const parsed = PDFExtractor.parseCertificate(text);

    // 6) 파일 base64 (저장에 쓰려고 미리 준비)
    statusEl.textContent = '업로드 준비…';
    const base64 = await API.fileToBase64(file);

    // 7) 검토 모달 띄우기
    statusEl.className = 'status ok';
    statusEl.textContent = '검토 대기';

    State.pendingExtract = {
      file, parsed, raw: text, hash,
      fileBase64: base64,
      mimeType: file.type || 'application/pdf',
      duplicate, ocrUsed, rowEl
    };
    openReviewModal();
  }

  // ==================== 검토 모달 ====================
  function bindReviewModal() {
    $('#review-close').addEventListener('click', closeReviewModal);
    $('#review-cancel').addEventListener('click', closeReviewModal);
    $('#review-save').addEventListener('click', () => saveFromReview(false));
    $('#review-save-force').addEventListener('click', () => saveFromReview(true));
  }

  function openReviewModal() {
    const p = State.pendingExtract;
    if (!p) return;
    $('#review-filename').textContent = p.file.name;
    $('#review-filesize').textContent = formatBytes(p.file.size);
    $('#rv-courseName').value = p.parsed.courseName || '';
    $('#rv-period').value = p.parsed.period || '';
    $('#rv-hours').value = p.parsed.hours || '';
    $('#rv-courseType').value = p.parsed.courseType || '';
    $('#rv-raw').textContent = p.raw || '(추출된 텍스트가 없습니다)';
    $('#review-ocr-tag').classList.toggle('hidden', !p.ocrUsed);

    $('#rv-duplicate-warn').classList.toggle('hidden', !p.duplicate);
    $('#review-save-force').classList.toggle('hidden', !p.duplicate);
    $('#review-save').classList.toggle('hidden', !!p.duplicate);

    $('#review-modal').classList.add('open');
  }

  function closeReviewModal() {
    $('#review-modal').classList.remove('open');
    if (State.pendingExtract?.rowEl) {
      const s = State.pendingExtract.rowEl.querySelector('.status');
      if (s && s.classList.contains('ok') && s.textContent === '검토 대기') {
        s.className = 'status fail';
        s.textContent = '취소됨';
      }
    }
    State.pendingExtract = null;
  }

  async function saveFromReview(force) {
    const p = State.pendingExtract;
    if (!p) return;
    const payload = {
      userName: State.userName,
      courseName: $('#rv-courseName').value.trim(),
      period: $('#rv-period').value.trim(),
      hours: $('#rv-hours').value.trim(),
      courseType: $('#rv-courseType').value.trim(),
      fileName: p.file.name,
      fileDataBase64: p.fileBase64,
      mimeType: p.mimeType,
      fileHash: p.hash,
      allowDuplicate: !!force
    };
    if (!payload.courseName) {
      Toast.warning('연수명은 필수입니다.');
      return;
    }
    if (!API.hasBackend()) {
      Toast.error('백엔드가 설정되지 않았습니다. SETUP_GUIDE.md 를 참고해 주세요.');
      return;
    }

    Loader.show('저장 중…', '구글 드라이브에 파일을, 구글 시트에 데이터를 기록합니다.');
    try {
      const r = await API.upload(payload);
      if (r?.ok) {
        Toast.success('저장되었습니다.');
        if (p.rowEl) {
          const s = p.rowEl.querySelector('.status');
          s.className = 'status ok';
          s.textContent = '완료';
        }
        $('#review-modal').classList.remove('open');
        State.pendingExtract = null;
        loadRecords();
      } else if (r?.duplicate) {
        Toast.warning('중복된 파일입니다. 강제 저장을 이용하세요.');
      } else {
        Toast.error(r?.error || '저장 실패');
      }
    } catch (e) {
      Toast.error('저장 실패: ' + e.message);
    } finally {
      Loader.hide();
    }
  }

  // ==================== 목록 ====================
  async function loadRecords() {
    const tb = $('#records-tbody');
    tb.innerHTML = `<tr><td colspan="7" class="text-center py-12 text-slate-400">불러오는 중…</td></tr>`;
    if (!API.hasBackend()) {
      tb.innerHTML = `<tr><td colspan="7" class="text-center py-12 text-slate-400">
        백엔드 미설정 — <a class="text-blue-600 underline" href="SETUP_GUIDE.md" target="_blank">설정 가이드</a>를 참고하세요.
      </td></tr>`;
      return;
    }
    try {
      const r = await API.list(State.userName);
      State.records = r?.data || [];
      renderRecords();
      updateStats();
    } catch (e) {
      tb.innerHTML = `<tr><td colspan="7" class="text-center py-12 text-rose-500">불러오기 실패: ${escapeHtml(e.message)}</td></tr>`;
    }
  }

  function renderRecords() {
    const kw = ($('#search-input').value || '').trim().toLowerCase();
    const tb = $('#records-tbody');
    let rows = State.records;
    if (kw) {
      rows = rows.filter(r =>
        (r.courseName||'').toLowerCase().includes(kw) ||
        (r.period||'').toLowerCase().includes(kw) ||
        (r.courseType||'').toLowerCase().includes(kw)
      );
    }
    if (!rows.length) {
      tb.innerHTML = `<tr><td colspan="7" class="empty-state">
        <i class="fa-solid fa-inbox text-4xl mb-2 text-slate-300 block"></i>
        ${kw ? '검색 결과가 없습니다.' : '아직 등록된 이수증이 없습니다. 위에서 PDF를 업로드해 주세요.'}
      </td></tr>`;
      return;
    }
    rows.sort((a,b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    tb.innerHTML = rows.map((r, i) => `
      <tr data-id="${r.id}">
        <td class="px-4 py-3 text-slate-400">${i+1}</td>
        <td class="px-4 py-3 font-medium text-slate-800">${escapeHtml(r.courseName||'-')}</td>
        <td class="px-4 py-3 text-slate-600">${escapeHtml(r.period||'-')}</td>
        <td class="px-4 py-3"><span class="tag blue">${escapeHtml(r.hours||'-')}</span></td>
        <td class="px-4 py-3"><span class="tag green">${escapeHtml(r.courseType||'-')}</span></td>
        <td class="px-4 py-3">
          ${r.fileUrl ? `<a href="${r.fileUrl}" target="_blank" class="text-blue-600 hover:underline text-xs"><i class="fa-solid fa-file-pdf mr-1"></i>원본</a>` : '<span class="text-slate-300 text-xs">-</span>'}
        </td>
        <td class="px-4 py-3 text-right whitespace-nowrap">
          <button class="btn-edit text-xs px-2 py-1 text-slate-500 hover:text-blue-600"><i class="fa-solid fa-pen"></i></button>
          <button class="btn-del text-xs px-2 py-1 text-slate-500 hover:text-red-600"><i class="fa-solid fa-trash"></i></button>
        </td>
      </tr>`).join('');

    $$('#records-tbody .btn-del').forEach(b => b.addEventListener('click', onDelete));
    $$('#records-tbody .btn-edit').forEach(b => b.addEventListener('click', onEdit));
  }

  function updateStats() {
    const rows = State.records || [];
    const count = rows.length;
    let totalH = 0;
    const typeSet = new Set();
    let recent = '';
    let recentTs = '';
    rows.forEach(r => {
      const h = parseFloat(String(r.hours || '').replace(/[^\d.]/g, '')) || 0;
      totalH += h;
      if (r.courseType) typeSet.add(r.courseType);
      if (r.createdAt > recentTs) { recentTs = r.createdAt; recent = r.courseName || '-'; }
    });
    $('#stat-count').textContent = count;
    $('#stat-hours').textContent = totalH;
    $('#stat-types').textContent = typeSet.size;
    $('#stat-recent').textContent = recent || '-';
  }

  async function onDelete(e) {
    const tr = e.currentTarget.closest('tr');
    const id = tr.dataset.id;
    if (!confirm('이 이수증을 삭제할까요? 구글 드라이브의 원본 파일도 휴지통으로 이동합니다.')) return;
    Loader.show('삭제 중…');
    try {
      const r = await API.remove(id);
      if (r?.ok) { Toast.success('삭제되었습니다.'); loadRecords(); }
      else Toast.error(r?.error || '삭제 실패');
    } catch (err) {
      Toast.error(err.message);
    } finally { Loader.hide(); }
  }

  async function onEdit(e) {
    const tr = e.currentTarget.closest('tr');
    const id = tr.dataset.id;
    const rec = State.records.find(x => x.id === id);
    if (!rec) return;
    // 간단히 프롬프트 방식 제공 — 모달로도 가능하지만 코드 최소화
    const courseName = prompt('연수명', rec.courseName || '');
    if (courseName === null) return;
    const period = prompt('기간', rec.period || '') || '';
    const hours = prompt('이수시간', rec.hours || '') || '';
    const courseType = prompt('연수종류', rec.courseType || '') || '';
    Loader.show('수정 중…');
    try {
      const r = await API.update({ id, courseName, period, hours, courseType });
      if (r?.ok) { Toast.success('수정되었습니다.'); loadRecords(); }
      else Toast.error(r?.error || '수정 실패');
    } catch (err) {
      Toast.error(err.message);
    } finally { Loader.hide(); }
  }

  // ==================== 관리자 진입 ====================
  function bindAdminEntry() {
    $('#admin-entry-btn').addEventListener('click', () => {
      $('#admin-login-modal').classList.add('open');
      setTimeout(() => $('#admin-password').focus(), 100);
    });
    $('#admin-login-close').addEventListener('click', () => $('#admin-login-modal').classList.remove('open'));
    $('#admin-login-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const pw = $('#admin-password').value;
      if (pw === (window.APP_CONFIG?.ADMIN_PASSWORD || 'admin1234')) {
        $('#admin-login-modal').classList.remove('open');
        $('#admin-password').value = '';
        window.AdminView && window.AdminView.open();
      } else {
        Toast.error('비밀번호가 올바르지 않습니다.');
      }
    });
  }

  // ==================== 유틸 ====================
  function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({
      '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
    })[c]);
  }
  function formatBytes(n) {
    if (!n) return '0 B';
    const u = ['B','KB','MB','GB'];
    let i = 0;
    while (n >= 1024 && i < u.length-1) { n /= 1024; i++; }
    return n.toFixed(1) + ' ' + u[i];
  }

  // ==================== Toast / Loader ====================
  const Toast = window.Toast = {
    show(msg, type='info', dur=3000) {
      const el = document.createElement('div');
      el.className = 'toast ' + type;
      const icon = type === 'success' ? 'check-circle'
                : type === 'error' ? 'circle-xmark'
                : type === 'warning' ? 'triangle-exclamation'
                : 'circle-info';
      el.innerHTML = `<i class="fa-solid fa-${icon}"></i><span>${escapeHtml(msg)}</span>`;
      $('#toast-container').appendChild(el);
      setTimeout(() => { el.style.opacity = 0; setTimeout(()=>el.remove(), 200); }, dur);
    },
    success(m, d) { this.show(m, 'success', d); },
    error(m, d) { this.show(m, 'error', d || 4000); },
    warning(m, d) { this.show(m, 'warning', d); },
    info(m, d) { this.show(m, 'info', d); }
  };

  const Loader = window.Loader = {
    show(title='처리 중…', sub='잠시만 기다려주세요.') {
      $('#loader-title').textContent = title;
      $('#loader-sub').textContent = sub;
      $('#global-loader').classList.add('open');
    },
    hide() { $('#global-loader').classList.remove('open'); }
  };

  window.App = {
    getState: () => State,
    loadRecords
  };
})();

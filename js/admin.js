/**
 * 관리자 화면: 전체 사용자/이수증 목록, 통계, 통합 시트 바로가기
 */
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  let allRecords = [];
  let stats = null;

  async function open() {
    $('#name-screen').classList.add('hidden');
    $('#main-screen').classList.add('hidden');
    $('#admin-screen').classList.remove('hidden');
    bindOnce();
    await refresh();
  }

  function close() {
    $('#admin-screen').classList.add('hidden');
    // 로그인된 사용자가 있으면 메인으로, 아니면 이름입력으로
    const uname = window.App?.getState().userName;
    if (uname) $('#main-screen').classList.remove('hidden');
    else $('#name-screen').classList.remove('hidden');
  }

  let bound = false;
  function bindOnce() {
    if (bound) return;
    bound = true;
    $('#admin-exit-btn').addEventListener('click', close);
    $('#admin-refresh-btn').addEventListener('click', refresh);
    $('#admin-open-sheet').addEventListener('click', async () => {
      try {
        const r = await API.exportUrl();
        if (r?.url) window.open(r.url, '_blank');
      } catch (e) {
        window.Toast?.error('시트 주소를 가져올 수 없습니다: ' + e.message);
      }
    });
    $('#admin-user-search').addEventListener('input', renderUsers);
    $('#admin-record-search').addEventListener('input', renderRecords);
  }

  async function refresh() {
    if (!API.hasBackend()) {
      $('#admin-users-tbody').innerHTML = `<tr><td colspan="4" class="empty-state">백엔드 미설정</td></tr>`;
      $('#admin-records-tbody').innerHTML = `<tr><td colspan="7" class="empty-state">백엔드 미설정</td></tr>`;
      return;
    }
    $('#admin-users-tbody').innerHTML = `<tr><td colspan="4" class="text-center py-12 text-slate-400">불러오는 중…</td></tr>`;
    $('#admin-records-tbody').innerHTML = `<tr><td colspan="7" class="text-center py-12 text-slate-400">불러오는 중…</td></tr>`;
    try {
      const [statsResp, listResp] = await Promise.all([
        API.stats(),
        API.list('') // 전체
      ]);
      stats = statsResp || {};
      allRecords = listResp?.data || [];

      $('#a-total').textContent = stats.total || 0;
      $('#a-users').textContent = stats.userCount || 0;
      $('#a-hours').textContent = stats.totalHours || 0;
      $('#a-types').textContent = Object.keys(stats.byType || {}).length;

      renderUsers();
      renderRecords();
    } catch (e) {
      window.Toast?.error('불러오기 실패: ' + e.message);
    }
  }

  function renderUsers() {
    const kw = ($('#admin-user-search').value || '').trim().toLowerCase();
    const tb = $('#admin-users-tbody');
    const users = (stats?.users || []).filter(u => !kw || u.name.toLowerCase().includes(kw));
    if (!users.length) {
      tb.innerHTML = `<tr><td colspan="4" class="empty-state">데이터 없음</td></tr>`;
      return;
    }
    tb.innerHTML = users.map(u => `
      <tr>
        <td class="px-4 py-3 font-medium">${escapeHtml(u.name)}</td>
        <td class="px-4 py-3"><span class="tag blue">${u.count}건</span></td>
        <td class="px-4 py-3"><span class="tag green">${u.hours}시간</span></td>
        <td class="px-4 py-3 text-right">
          <button class="btn-view-user text-xs px-2 py-1 rounded bg-slate-100 hover:bg-slate-200" data-name="${escapeHtml(u.name)}">
            <i class="fa-solid fa-eye mr-1"></i>상세
          </button>
        </td>
      </tr>`).join('');

    $$('#admin-users-tbody .btn-view-user').forEach(b => {
      b.addEventListener('click', () => {
        const nm = b.dataset.name;
        $('#admin-record-search').value = nm;
        renderRecords();
        document.getElementById('admin-records-tbody').scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    });
  }

  function renderRecords() {
    const kw = ($('#admin-record-search').value || '').trim().toLowerCase();
    const tb = $('#admin-records-tbody');
    let rows = allRecords.slice();
    if (kw) {
      rows = rows.filter(r =>
        (r.userName||'').toLowerCase().includes(kw) ||
        (r.courseName||'').toLowerCase().includes(kw) ||
        (r.period||'').toLowerCase().includes(kw) ||
        (r.courseType||'').toLowerCase().includes(kw)
      );
    }
    rows.sort((a,b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    if (!rows.length) {
      tb.innerHTML = `<tr><td colspan="7" class="empty-state">데이터 없음</td></tr>`;
      return;
    }
    tb.innerHTML = rows.map(r => `
      <tr data-id="${r.id}">
        <td class="px-4 py-3 font-medium">${escapeHtml(r.userName||'-')}</td>
        <td class="px-4 py-3">${escapeHtml(r.courseName||'-')}</td>
        <td class="px-4 py-3 text-slate-600">${escapeHtml(r.period||'-')}</td>
        <td class="px-4 py-3"><span class="tag blue">${escapeHtml(r.hours||'-')}</span></td>
        <td class="px-4 py-3"><span class="tag green">${escapeHtml(r.courseType||'-')}</span></td>
        <td class="px-4 py-3">
          ${r.fileUrl ? `<a href="${r.fileUrl}" target="_blank" class="text-blue-600 hover:underline text-xs"><i class="fa-solid fa-file-pdf mr-1"></i>원본</a>` : '<span class="text-slate-300 text-xs">-</span>'}
        </td>
        <td class="px-4 py-3 text-right">
          <button class="a-btn-del text-xs px-2 py-1 text-slate-500 hover:text-red-600"><i class="fa-solid fa-trash"></i></button>
        </td>
      </tr>`).join('');

    $$('#admin-records-tbody .a-btn-del').forEach(b => b.addEventListener('click', async (e) => {
      const tr = e.currentTarget.closest('tr');
      const id = tr.dataset.id;
      if (!confirm('이 이수증을 삭제할까요? (드라이브 원본도 함께 휴지통으로 이동)')) return;
      window.Loader?.show('삭제 중…');
      try {
        const r = await API.remove(id);
        if (r?.ok) { window.Toast?.success('삭제됨'); refresh(); }
        else window.Toast?.error(r?.error || '삭제 실패');
      } catch (err) {
        window.Toast?.error(err.message);
      } finally { window.Loader?.hide(); }
    }));
  }

  function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({
      '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
    })[c]);
  }

  window.AdminView = { open, close, refresh };
})();

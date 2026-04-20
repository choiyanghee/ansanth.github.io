/*******************************************************************
 * 이수증 관리 시스템 - Google Apps Script 백엔드
 * -----------------------------------------------------------------
 * 이 코드는 "관리자의 구글 계정"으로 배포되어,
 * - 업로드된 PDF 원본을 관리자의 Google Drive 폴더에 저장하고
 * - 추출된 이수증 데이터를 관리자의 Google Sheets에 누적 기록합니다.
 *
 * 배포 후 발급되는 "웹 앱 URL(/exec)"을 프론트엔드(js/config.js)의
 * GAS_WEB_APP_URL 값에 넣어주세요.
 *
 * 자세한 설정 방법은 SETUP_GUIDE.md 를 참고하세요.
 *******************************************************************/

/** ====== [필수] 관리자 설정 영역 ======
 *  아래 두 값을 본인 환경에 맞게 반드시 수정하세요.
 */
const CONFIG = {
  // PDF 원본이 저장될 드라이브 폴더 ID
  // 드라이브에서 폴더 열었을 때 URL: https://drive.google.com/drive/folders/<여기값>
  DRIVE_FOLDER_ID: 'YOUR_DRIVE_FOLDER_ID_HERE',

  // 데이터가 누적 기록될 구글 시트 ID
  // 시트 URL: https://docs.google.com/spreadsheets/d/<여기값>/edit
  SPREADSHEET_ID: 'YOUR_SPREADSHEET_ID_HERE',

  // 메인 데이터 시트 탭 이름 (없으면 자동 생성)
  SHEET_NAME: '이수증_데이터',

  // (선택) 간단한 비밀키. 프론트와 동일하게 맞추면 외부 무작위 호출 방지.
  //  비워두면 체크하지 않습니다.
  SHARED_SECRET: ''
};

/** 시트 헤더 (열 순서) */
const HEADERS = [
  'id',               // A: 고유 ID
  'userName',         // B: 이름
  'courseName',       // C: 연수명
  'period',           // D: 기간
  'hours',            // E: 이수시간
  'courseType',       // F: 연수종류
  'fileName',         // G: 원본 파일명
  'fileId',           // H: Drive 파일 ID
  'fileUrl',          // I: Drive 파일 URL
  'fileHash',         // J: 파일 해시(중복 체크용)
  'createdAt',        // K: 생성일시(ISO)
  'updatedAt'         // L: 수정일시(ISO)
];

/*******************************************************************
 * 라우팅 (GET / POST)
 *******************************************************************/
function doGet(e) {
  return handleRequest(e, 'GET');
}
function doPost(e) {
  return handleRequest(e, 'POST');
}

function handleRequest(e, method) {
  try {
    const params = (e && e.parameter) ? e.parameter : {};
    let body = {};
    if (e && e.postData && e.postData.contents) {
      try { body = JSON.parse(e.postData.contents); } catch (_) { body = {}; }
    }
    const action = (body.action || params.action || '').toString();

    // 보안 체크 (선택)
    if (CONFIG.SHARED_SECRET) {
      const secret = body.secret || params.secret || '';
      if (secret !== CONFIG.SHARED_SECRET) {
        return jsonResponse({ ok: false, error: 'Unauthorized' });
      }
    }

    switch (action) {
      case 'ping':           return jsonResponse({ ok: true, time: new Date().toISOString() });
      case 'checkDuplicate': return jsonResponse(checkDuplicate(body));
      case 'upload':         return jsonResponse(uploadCertificate(body));
      case 'list':           return jsonResponse(listRecords(params, body));
      case 'update':         return jsonResponse(updateRecord(body));
      case 'delete':         return jsonResponse(deleteRecord(body));
      case 'stats':          return jsonResponse(getStats());
      case 'exportUrl':      return jsonResponse({ ok: true, url: getSpreadsheetUrl() });
      default:
        return jsonResponse({ ok: true, message: '이수증 관리 백엔드 동작 중입니다.', time: new Date().toISOString() });
    }
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/*******************************************************************
 * 시트/폴더 접근 유틸
 *******************************************************************/
function getSheet_() {
  const ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  let sheet = ss.getSheetByName(CONFIG.SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(CONFIG.SHEET_NAME);
  }
  // 헤더 보장
  const firstRow = sheet.getRange(1, 1, 1, HEADERS.length).getValues()[0];
  const needsHeader = HEADERS.some((h, i) => firstRow[i] !== h);
  if (needsHeader) {
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
    sheet.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold').setBackground('#1e3a8a').setFontColor('#ffffff');
    sheet.setFrozenRows(1);
    sheet.autoResizeColumns(1, HEADERS.length);
  }
  return sheet;
}

function getFolder_() {
  return DriveApp.getFolderById(CONFIG.DRIVE_FOLDER_ID);
}

function getSpreadsheetUrl() {
  return 'https://docs.google.com/spreadsheets/d/' + CONFIG.SPREADSHEET_ID + '/edit';
}

/*******************************************************************
 * 비즈니스 로직
 *******************************************************************/

/** 중복 체크: 같은 이름 + 동일 파일 해시 이미 존재하는지 */
function checkDuplicate(body) {
  const userName = (body.userName || '').trim();
  const fileHash = (body.fileHash || '').trim();
  if (!userName || !fileHash) return { ok: true, duplicate: false };

  const sheet = getSheet_();
  const last = sheet.getLastRow();
  if (last < 2) return { ok: true, duplicate: false };

  const values = sheet.getRange(2, 1, last - 1, HEADERS.length).getValues();
  const idxName = HEADERS.indexOf('userName');
  const idxHash = HEADERS.indexOf('fileHash');
  for (let i = 0; i < values.length; i++) {
    if (String(values[i][idxName]) === userName && String(values[i][idxHash]) === fileHash) {
      return {
        ok: true,
        duplicate: true,
        existingId: values[i][0],
        existingFileName: values[i][HEADERS.indexOf('fileName')]
      };
    }
  }
  return { ok: true, duplicate: false };
}

/** 업로드 + 데이터 저장 */
function uploadCertificate(body) {
  const userName    = (body.userName || '').trim();
  const courseName  = (body.courseName || '').trim();
  const period      = (body.period || '').trim();
  const hours       = (body.hours || '').toString().trim();
  const courseType  = (body.courseType || '').trim();
  const fileName    = (body.fileName || 'certificate.pdf').trim();
  const fileDataB64 = body.fileDataBase64 || '';
  const mimeType    = body.mimeType || 'application/pdf';
  const fileHash    = (body.fileHash || '').trim();
  const allowDup    = !!body.allowDuplicate;

  if (!userName) return { ok: false, error: '이름이 비어있습니다.' };

  // 중복 체크
  if (fileHash && !allowDup) {
    const dup = checkDuplicate({ userName, fileHash });
    if (dup.duplicate) {
      return { ok: false, duplicate: true, message: '이미 업로드된 동일 파일이 있습니다.', existingId: dup.existingId };
    }
  }

  // Drive 저장
  let fileId = '';
  let fileUrl = '';
  if (fileDataB64) {
    const bytes = Utilities.base64Decode(fileDataB64);
    const blob  = Utilities.newBlob(bytes, mimeType, fileName);
    const folder = getFolder_();

    // 사용자별 하위 폴더
    const subFolder = getOrCreateSubFolder_(folder, userName);
    const file = subFolder.createFile(blob);
    fileId = file.getId();
    fileUrl = file.getUrl();
  }

  // 시트 저장
  const sheet = getSheet_();
  const id = Utilities.getUuid();
  const now = new Date().toISOString();
  const row = HEADERS.map(h => {
    switch (h) {
      case 'id': return id;
      case 'userName': return userName;
      case 'courseName': return courseName;
      case 'period': return period;
      case 'hours': return hours;
      case 'courseType': return courseType;
      case 'fileName': return fileName;
      case 'fileId': return fileId;
      case 'fileUrl': return fileUrl;
      case 'fileHash': return fileHash;
      case 'createdAt': return now;
      case 'updatedAt': return now;
      default: return '';
    }
  });
  sheet.appendRow(row);

  return {
    ok: true,
    record: rowToObject_(row)
  };
}

function getOrCreateSubFolder_(parent, name) {
  const safeName = String(name).replace(/[\\/:*?"<>|]/g, '_');
  const it = parent.getFoldersByName(safeName);
  if (it.hasNext()) return it.next();
  return parent.createFolder(safeName);
}

/** 데이터 조회 */
function listRecords(params, body) {
  const userName = (body.userName || params.userName || '').trim();
  const sheet = getSheet_();
  const last = sheet.getLastRow();
  if (last < 2) return { ok: true, data: [] };
  const values = sheet.getRange(2, 1, last - 1, HEADERS.length).getValues();
  let rows = values.map(rowToObject_);
  if (userName) {
    rows = rows.filter(r => String(r.userName) === userName);
  }
  return { ok: true, data: rows };
}

function rowToObject_(rowArr) {
  const obj = {};
  HEADERS.forEach((h, i) => obj[h] = rowArr[i]);
  return obj;
}

/** 레코드 수정 */
function updateRecord(body) {
  const id = (body.id || '').trim();
  if (!id) return { ok: false, error: 'id 누락' };
  const sheet = getSheet_();
  const last = sheet.getLastRow();
  if (last < 2) return { ok: false, error: '데이터 없음' };
  const range = sheet.getRange(2, 1, last - 1, HEADERS.length);
  const values = range.getValues();
  const idIdx = HEADERS.indexOf('id');
  const now = new Date().toISOString();
  for (let i = 0; i < values.length; i++) {
    if (String(values[i][idIdx]) === id) {
      const editable = ['courseName','period','hours','courseType','userName'];
      editable.forEach(k => {
        if (body[k] !== undefined) {
          values[i][HEADERS.indexOf(k)] = body[k];
        }
      });
      values[i][HEADERS.indexOf('updatedAt')] = now;
      range.setValues(values);
      return { ok: true, record: rowToObject_(values[i]) };
    }
  }
  return { ok: false, error: 'id 찾을 수 없음' };
}

/** 레코드 + Drive 파일 삭제 */
function deleteRecord(body) {
  const id = (body.id || '').trim();
  if (!id) return { ok: false, error: 'id 누락' };
  const sheet = getSheet_();
  const last = sheet.getLastRow();
  if (last < 2) return { ok: false, error: '데이터 없음' };
  const values = sheet.getRange(2, 1, last - 1, HEADERS.length).getValues();
  const idIdx = HEADERS.indexOf('id');
  for (let i = 0; i < values.length; i++) {
    if (String(values[i][idIdx]) === id) {
      const fileId = values[i][HEADERS.indexOf('fileId')];
      if (fileId) {
        try {
          const f = DriveApp.getFileById(fileId);
          f.setTrashed(true);
        } catch (_) {}
      }
      sheet.deleteRow(i + 2);
      return { ok: true };
    }
  }
  return { ok: false, error: 'id 찾을 수 없음' };
}

/** 관리자용 통계 */
function getStats() {
  const sheet = getSheet_();
  const last = sheet.getLastRow();
  if (last < 2) {
    return { ok: true, total: 0, users: [], byType: {}, totalHours: 0 };
  }
  const values = sheet.getRange(2, 1, last - 1, HEADERS.length).getValues();
  const idxName = HEADERS.indexOf('userName');
  const idxHours = HEADERS.indexOf('hours');
  const idxType = HEADERS.indexOf('courseType');

  const userMap = {};
  const typeMap = {};
  let totalHours = 0;

  values.forEach(v => {
    const name = String(v[idxName] || '').trim() || '(이름없음)';
    const h = parseFloat(String(v[idxHours]).replace(/[^\d.]/g, '')) || 0;
    const t = String(v[idxType] || '').trim() || '(미분류)';

    if (!userMap[name]) userMap[name] = { name, count: 0, hours: 0 };
    userMap[name].count += 1;
    userMap[name].hours += h;

    typeMap[t] = (typeMap[t] || 0) + 1;
    totalHours += h;
  });

  const users = Object.values(userMap).sort((a,b) => b.count - a.count);
  return {
    ok: true,
    total: values.length,
    userCount: users.length,
    users: users,
    byType: typeMap,
    totalHours: totalHours,
    spreadsheetUrl: getSpreadsheetUrl()
  };
}

/*******************************************************************
 * (선택) 초기 테스트용 함수 - 에디터에서 직접 실행해서 권한 동의
 *******************************************************************/
function setupTest() {
  const sheet = getSheet_();
  const folder = getFolder_();
  Logger.log('Sheet: ' + sheet.getName());
  Logger.log('Folder: ' + folder.getName());
}

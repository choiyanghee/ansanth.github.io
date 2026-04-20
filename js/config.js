/**
 * ⚙️ 앱 설정 파일
 * -----------------------------------------------------------
 * Google Apps Script를 배포한 뒤 받은 "웹 앱 URL"을 아래
 * GAS_WEB_APP_URL 에 붙여넣어 주세요.
 *
 * 예) https://script.google.com/macros/s/XXXXXXXXXXXXXXXX/exec
 *
 * 설정 전에는 앱이 "로컬 저장 모드"로 동작하며,
 * 구글 연동(드라이브 저장 / 구글 시트 기록)은 되지 않습니다.
 * -----------------------------------------------------------
 */
window.APP_CONFIG = {
  // 🔴 여기에 Apps Script 배포 URL을 입력하세요.
  GAS_WEB_APP_URL: 'https://script.google.com/macros/s/AKfycbxx91zYcp5LSX7cenci5xhEXsi13YfB-dofLj2pKItEwJV27L-LladREU4Yp27OaKae/exec',

  // Apps Script의 CONFIG.SHARED_SECRET 과 동일하게 맞추면
  // 외부 무작위 호출을 차단할 수 있습니다. (비워도 동작)
  SHARED_SECRET: '',

  // 관리자 화면 접근용 비밀번호 (클라이언트 측 간단 보호)
  ADMIN_PASSWORD: 'admin1234',

  // 앱 버전
  VERSION: '2.0.0'
};

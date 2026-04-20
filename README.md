# 🎓 이수증 관리 시스템 v2.0

개인별 이수증 PDF를 업로드하면 자동으로 정보를 추출하여
**관리자 구글 드라이브**에 원본을 저장하고, **구글 시트**에 내용을 누적 기록하는 웹 앱입니다.

---

## ✨ 주요 기능

### 👤 사용자 기능
- **이름 입력 → 시작** (구글 로그인 불필요)
- 이름별 이수증 **누적 저장**
- **드래그앤드롭 PDF 업로드** (여러 파일 동시)
- **자동 추출**: 연수명 / 기간 / 이수시간 / 연수종류
- **스캔 PDF OCR 강화** (Tesseract.js · 한국어 + 영어)
- **검토 모달**: 저장 전 내용 확인 및 수정 가능
- **중복 업로드 방지** (SHA-256 파일 해시 기반)
- **실시간 검색 / 수정 / 삭제**
- **구글 드라이브에 원본 PDF 저장** (사용자별 하위 폴더 자동 생성)
- **구글 시트 바로가기** (통합 엑셀 대체)

### 🔐 관리자 기능
- 비밀번호 보호된 **관리자 화면**
- **전체 이수증 현황** 대시보드 (총 건수 / 사용자 수 / 총 이수시간 / 종류 수)
- **사용자별 요약** + 이름 검색
- **전체 이수증 테이블** + 통합 검색
- **통합 구글 시트 바로가기** (하나의 시트에 모든 데이터 누적)
- 관리자 권한으로 개별 레코드 삭제

### 🎨 UX
- Tailwind CSS 기반 **모던 반응형 디자인**
- 업로드 진행률 / 토스트 알림 / 로딩 오버레이
- 모바일 최적화

---

## 🏗 아키텍처

```
[브라우저 프론트엔드 (이 앱)]
         │
         │  POST text/plain (JSON payload)
         ▼
[Google Apps Script 웹 앱 (관리자 계정)]
         │
         ├─► Google Drive  : PDF 원본 저장 (사용자별 하위 폴더)
         └─► Google Sheets : 추출 데이터 누적 기록
```

- **프론트엔드**: HTML / CSS / JavaScript (정적 사이트)
- **백엔드**: Google Apps Script (관리자 구글 계정으로 1회 배포)
- **저장소**: Google Drive (파일) + Google Sheets (데이터)
- **인증**: 사용자 → 이름만 입력 / 관리자 → 클라이언트 비밀번호

---

## 📂 파일 구조

```
├── index.html               # 메인 HTML (이름 입력 / 메인 / 관리자 / 모달)
├── css/
│   └── style.css            # 디자인 스타일
├── js/
│   ├── config.js            # ⚙️ Apps Script URL / 비밀번호 설정
│   ├── api.js               # 백엔드 통신 (ping / upload / list / ...)
│   ├── pdf-extractor.js     # PDF.js 텍스트 추출 + Tesseract OCR + 필드 파싱
│   ├── app.js               # 메인 앱 로직 (업로드, 검토, 목록)
│   └── admin.js             # 관리자 화면 로직
├── apps-script/
│   └── Code.gs              # 🔴 관리자 구글 계정에 배포할 백엔드 코드
├── SETUP_GUIDE.md           # 🔧 구글 연동 단계별 설정 가이드
└── README.md                # 본 문서
```

---

## 🚀 시작하기

### 1) Apps Script 백엔드 배포 (관리자 1회)
자세한 단계는 👉 **[SETUP_GUIDE.md](SETUP_GUIDE.md)** 참고
요약:
1. 구글 드라이브에 저장 폴더 생성 → **폴더 ID** 복사
2. 구글 시트 생성 → **스프레드시트 ID** 복사
3. [script.google.com](https://script.google.com) 에서 새 프로젝트 → `apps-script/Code.gs` 내용 붙여넣기
4. 상단 `CONFIG` 의 두 ID 값 입력 → 저장
5. `setupTest` 1회 실행해 권한 허용
6. `배포 → 새 배포 → 웹 앱 (모든 사용자 액세스)` → **/exec URL** 복사

### 2) 프론트엔드 설정
`js/config.js` 열기:
```js
window.APP_CONFIG = {
  GAS_WEB_APP_URL: '여기에 /exec URL 붙여넣기',
  SHARED_SECRET  : '',
  ADMIN_PASSWORD : 'admin1234'   // 관리자 화면 비밀번호
};
```

### 3) 배포
**Publish 탭**을 이용해 원클릭 배포하세요.

---

## 🔗 주요 URL / 동작

| 구분 | 설명 |
|------|------|
| `/` (index.html) | 이름 입력 화면 → 메인 업로드/목록 화면 |
| 상단 **관리자** 버튼 | 비밀번호 입력 → 관리자 대시보드 |
| `구글 시트 열기` | 관리자 계정의 통합 시트 새 탭으로 오픈 |
| Apps Script `/exec` | 백엔드 API 엔드포인트 (`action` 파라미터로 분기) |

### Apps Script API 액션
- `ping`: 헬스체크
- `checkDuplicate`: 이름 + 해시로 중복 확인
- `upload`: PDF(base64) + 메타 저장 → Drive/Sheet 기록
- `list`: 이름으로 또는 전체 목록 조회
- `update`: 레코드 필드 수정
- `delete`: 레코드 삭제 + Drive 파일 휴지통 이동
- `stats`: 사용자/종류/시간 집계
- `exportUrl`: 통합 시트 URL 반환

---

## 📊 데이터 모델 (구글 시트 `이수증_데이터` 탭)

| 열 | 필드 | 설명 |
|----|------|------|
| A | id | 고유 ID (UUID) |
| B | userName | 이름 |
| C | courseName | 연수명 |
| D | period | 기간 |
| E | hours | 이수시간 |
| F | courseType | 연수종류 |
| G | fileName | 원본 파일명 |
| H | fileId | Drive 파일 ID |
| I | fileUrl | Drive 파일 URL |
| J | fileHash | SHA-256 (중복 판별용) |
| K | createdAt | 생성일시 |
| L | updatedAt | 수정일시 |

---

## ✅ 구현된 기능 (체크리스트)
- [x] 이름 입력 첫 화면
- [x] 이름별 데이터 누적 (구글 시트)
- [x] PDF 업로드 → 드라이브 저장
- [x] 자동 필드 추출 (연수명/기간/이수시간/연수종류)
- [x] 저장 전 검토 모달
- [x] 스캔 PDF용 OCR 강화 (Tesseract.js, ko+en)
- [x] 중복 업로드 방지 (파일 해시 + 강제 저장 옵션)
- [x] 관리자 화면 (통계 + 사용자별 요약 + 전체 이수증)
- [x] 통합 구글 시트 바로가기
- [x] 디자인 마감 / 반응형
- [x] 구글 연동 설정 가이드 (SETUP_GUIDE.md)

## 🚧 추후 고도화 후보
- [ ] PDF 썸네일 미리보기
- [ ] 관리자 화면에서 CSV 다운로드
- [ ] Apps Script 측 자격증 이미지 업로드 지원
- [ ] 사용자별 접근 토큰 발급(초대 링크)
- [ ] 이수 통계 차트(Chart.js) 추가

---

## ⚠️ 주의사항
- Apps Script 는 **관리자 계정 권한**으로 실행됩니다. 악성 파일 업로드 방지를 위해 필요 시 `SHARED_SECRET` 설정을 권장합니다.
- 업로드 파일 크기는 일반 이수증 PDF(수 MB) 기준으로 테스트되었습니다. 대용량 파일은 전송 시간이 길어질 수 있습니다.
- OCR 결과는 원본 스캔 품질에 따라 정확도가 달라지므로 저장 전 **검토 모달에서 반드시 확인**하세요.

---

앱 버전: **v2.0.0** · Powered by **Google Apps Script + PDF.js + Tesseract.js**

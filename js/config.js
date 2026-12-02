// 선생님이 채우는 설정 파일입니다. docs/setup-guide.md 의 안내를 따라 값을 바꿔 주세요.

// Firebase 콘솔 → 프로젝트 설정 → 내 앱 → SDK 설정 및 구성 에서 복사한 값
export const firebaseConfig = const firebaseConfig = {
  apiKey: "AIzaSyAIshADrxCoTon_FSUV1BBYH6BcfC2z_qo",
  authDomain: "casual-review.firebaseapp.com",
  databaseURL: "https://casual-review-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "casual-review",
  storageBucket: "casual-review.firebasestorage.app",
  messagingSenderId: "604078354606",
  appId: "1:604078354606:web:050cd70b8729a26511fd3f",
  measurementId: "G-9T76RTSEMQ"
};

// 관리 비밀번호의 SHA-256 값 (tools/pin-hash.html 에서 만들기). 아래 값은 비밀번호 0000 입니다.
export const adminPinHash = '9af15b336e6a9619928537df30b2e6a2376569fcf9d7e773eccede65606529a0';

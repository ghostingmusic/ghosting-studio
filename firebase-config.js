// ============================================================
// ตั้งค่า Firebase (แผน Spark ฟรี 100% ไม่ต้องผูกบัตร)
// วิธีเอาค่านี้:
// 1. เข้า https://console.firebase.google.com/ สร้างโปรเจกต์ใหม่
// 2. กดเพิ่มเว็บแอป (ไอคอน </>) แล้วคัดลอก firebaseConfig มาวางทับด้านล่าง
// 3. เปิดใช้งาน Authentication (Google / Email) และ Firestore Database
// ============================================================

export const FIREBASE_CONFIG = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT.firebasestorage.app",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID"
};

export function isFirebaseConfigured() {
  return Boolean(
    FIREBASE_CONFIG.apiKey &&
    FIREBASE_CONFIG.apiKey !== "YOUR_API_KEY" &&
    FIREBASE_CONFIG.projectId &&
    FIREBASE_CONFIG.projectId !== "YOUR_PROJECT_ID"
  );
}

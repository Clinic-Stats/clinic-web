import { initializeApp } from "https://www.gstatic.com/firebasejs/10.11.0/firebase-app.js";
import { getFirestore, collection, addDoc, getDocs, query, where, Timestamp, doc, getDoc, setDoc, deleteDoc, enableIndexedDbPersistence } 
  from "https://www.gstatic.com/firebasejs/10.11.0/firebase-firestore.js";
import { getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged }
  from "https://www.gstatic.com/firebasejs/10.11.0/firebase-auth.js";

// Firebase config
const firebaseConfig = {
  apiKey: "AIzaSyBY15gxSoGhtx1LTRzfC_P9Jz_a2avUaLg",
  authDomain: "clinic-stats.firebaseapp.com",
  projectId: "clinic-stats",
  storageBucket: "clinic-stats.firebasestorage.app",
  messagingSenderId: "122761541077",
  appId: "1:122761541077:web:967c2618895fe57d51b95c"
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const auth = getAuth(app);
enableIndexedDbPersistence(db).catch(err => console.log("Offline error:", err.code));

let currentUser = null;
let chartInstance = null;
let monthlyChartInstance = null;
let isCurrentUserAdmin = false;
let selectedWeekNumber = getWeekNumber(new Date());
let currentYear = new Date().getFullYear();
let currentTheme = localStorage.getItem('theme') || 'light';
let allStaffList = [];
let patientsList = []; 

// ================= THEME & UTILS =================
function applyTheme(theme) {
  if (theme === 'dark') {
    document.body.classList.add('dark-mode');
    if(document.getElementById('themeToggle')) document.getElementById('themeToggle').innerHTML = '☀️';
    if(document.getElementById('themeSidebarBtn')) document.getElementById('themeSidebarBtn').innerHTML = '☀️ Light Mode';
  } else {
    document.body.classList.remove('dark-mode');
    if(document.getElementById('themeToggle')) document.getElementById('themeToggle').innerHTML = '🌙';
    if(document.getElementById('themeSidebarBtn')) document.getElementById('themeSidebarBtn').innerHTML = '🌙 Dark Mode';
  }
  localStorage.setItem('theme', theme);
  currentTheme = theme;
}

window.toggleTheme = function() {
  const newTheme = currentTheme === 'light' ? 'dark' : 'light';
  applyTheme(newTheme);
};

function showLoading() { document.getElementById('loadingSpinner').style.display = 'flex'; }
function hideLoading() { document.getElementById('loadingSpinner').style.display = 'none'; }

function getWeekNumber(d) {
  const date = new Date(d);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + 3 - (date.getDay() + 6) % 7);
  const w1 = new Date(date.getFullYear(), 0, 4);
  return 1 + Math.round(((date - w1) / 86400000 - 3 + (w1.getDay() + 6) % 7) / 7);
}

function getLocalISODate(dateObj) {
  const offset = dateObj.getTimezoneOffset() * 60000;
  return (new Date(dateObj.getTime() - offset)).toISOString().split('T')[0];
}

// ================= AUTOCOMPLETE LOGIC =================
async function loadAllPatients() {
  try {
    const snap = await getDocs(collection(db, "patients"));
    patientsList = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  } catch (e) {
    console.log("Error loading patients:", e);
  }
}

function setupAutocomplete(inputId, listId, onSelectCallback) {
  const inputEl = document.getElementById(inputId);
  if(!inputEl) return;
  
  inputEl.addEventListener("keyup", function() {
    const val = this.value.trim().toLowerCase();
    const listContainer = document.getElementById(listId);
    listContainer.innerHTML = "";
    if (!val) return;
    
    const matches = patientsList.filter(p => p.name.toLowerCase().includes(val));
    matches.forEach(p => {
      const div = document.createElement("div");
      div.textContent = `${p.name} (${p.age} ساڵ - ${p.gender})`;
      div.onclick = function() {
        inputEl.value = p.name;
        listContainer.innerHTML = "";
        if (onSelectCallback) onSelectCallback(p);
      };
      listContainer.appendChild(div);
    });
  });
  
  document.addEventListener("click", function(e) {
    if (e.target.id !== inputId) {
      document.getElementById(listId).innerHTML = "";
    }
  });
}

// ================= AUTH =================
onAuthStateChanged(auth, async (user) => {
  if (user) {
    currentUser = user;
    document.getElementById("loginPage").style.display = "none";
    document.getElementById("dashboard").style.display = "block";
    let userEmail = user.email.toLowerCase();
    let displayName = userEmail.split('@')[0];
    document.getElementById("currentUserName").textContent = "👤 " + displayName;
    const sidebarName = document.getElementById("sidebarUserName");
    if(sidebarName) sidebarName.textContent = "👤 " + displayName;

    isCurrentUserAdmin = false;
    try {
      const userDoc = await getDoc(doc(db, "users", userEmail));
      if (userDoc.exists() && userDoc.data().role === "admin") isCurrentUserAdmin = true;
    } catch (e) {}

    if (isCurrentUserAdmin) {
      document.getElementById("adminSection").style.display = "block";
      document.getElementById("searchSection").style.display = "block";
      document.getElementById("backupSection").style.display = "block";
      document.getElementById("qrCodeSection").style.display = "block";
      await loadStaffList();
    } else {
      document.getElementById("adminSection").style.display = "none";
      document.getElementById("searchSection").style.display = "none";
      document.getElementById("backupSection").style.display = "none";
      document.getElementById("qrCodeSection").style.display = "none";
    }

    setTodayDate();
    populateWeekDropdown();
    populateMonthDropdown();
    applyTheme(currentTheme);
    
    await loadAllPatients(); // هێنانی لیستی نەخۆشەکان
    
    // ڕێکخستنی گەڕانەکان بۆ هەردوو بەشەکە
    setupAutocomplete("patientName", "autocompleteList", (p) => {
      document.getElementById("patientAge").value = p.age;
      document.getElementById("hiddenPatientId").value = p.id;
      document.querySelectorAll('.gender-btn').forEach(b => b.classList.remove('active'));
      const gBtn = document.querySelector(`.gender-btn[data-gender="${p.gender}"]`);
      if(gBtn) gBtn.classList.add('active');
    });

    setupAutocomplete("historySearchName", "historyAutocompleteList", (p) => {
      window.searchPatientHistory(p.id, p.name);
    });

    const outputIds = ["dailyOutput", "weeklyOutput", "monthlyOutput", "searchOutput", "patientHistoryOutput"];
    outputIds.forEach(id => { const el = document.getElementById(id); if (el) el.innerHTML = ""; });
  } else {
    currentUser = null;
    isCurrentUserAdmin = false;
    document.getElementById("loginPage").style.display = "flex";
    document.getElementById("dashboard").style.display = "none";
  }
});

async function loadStaffList() {
  try {
    const entriesSnap = await getDocs(collection(db, "entries"));
    const staffSet = new Set();
    entriesSnap.forEach(d => { if(d.data().staff) staffSet.add(d.data().staff); });
    allStaffList = Array.from(staffSet).sort();
    const select = document.getElementById("staffSearchSelect");
    if (select) {
      select.innerHTML = '<option value="">-- هەموو کارمەندەکان --</option>';
      allStaffList.forEach(staff => { select.innerHTML += `<option value="${staff}">${staff}</option>`; });
    }
  } catch (e) {}
}

window.login = async function () {
  let email = document.getElementById("loginEmail").value.trim().toLowerCase();
  const passInput = document.getElementById("loginPassword");
  if (email && !email.includes('@')) email = email + "@clinic.com";
  showLoading();
  try {
    await signInWithEmailAndPassword(auth, email, passInput.value);
  } catch {
    document.getElementById("loginError").textContent = "❌ پاسوۆرد یان ناو هەڵەیە!";
  } finally { hideLoading(); }
};
window.logout = async function () { showLoading(); await signOut(auth); hideLoading(); };

function setTodayDate() {
  const todayStr = getLocalISODate(new Date());
  document.getElementById("entryDate").value = todayStr;
  document.getElementById("dailyFilterDate").value = todayStr;
}

// ================= PATIENT HISTORY SEARCH =================
window.searchPatientHistory = async function(pId, pName) {
  showLoading();
  try {
    const snap = await getDocs(query(collection(db, "entries"), where("patientId", "==", pId)));
    const out = document.getElementById("patientHistoryOutput");
    
    if(snap.empty) {
      out.innerHTML = `<p style="color:#e74c3c; text-align:center;">هیچ سەردانێک نەدۆزرایەوە بۆ ${pName}</p>`;
      hideLoading(); return;
    }
    
    let visits = [];
    snap.forEach(d => visits.push(d.data()));
    // ڕیزکردن بەپێی ڕێکەوت (نوێترین لەسەرەوە بێت)
    visits.sort((a,b) => b.date.toMillis() - a.date.toMillis());

    let html = `<h3 style="margin-bottom:15px; color:#3498db; text-align:center;">
                  مێژووی: ${pName} 
                  <span style="background:#27ae60; color:white; padding:4px 10px; border-radius:12px; font-size:13px; margin-right:8px;">${visits.length} سەردان</span>
                </h3>`;
    html += `<table><thead><tr><th>ڕێکەوت</th><th>جۆری نەخۆشی</th><th>تێبینی</th><th>کارمەند</th></tr></thead><tbody>`;
    
    visits.forEach(v => {
      html += `<tr>
        <td>${v.date.toDate().toLocaleDateString('en-GB')}</td>
        <td>${v.diseaseType || '-'}</td>
        <td>${v.notes || '-'}</td>
        <td>${v.staff}</td>
      </tr>`;
    });
    
    html += `</tbody></table>`;
    out.innerHTML = html;
  } catch(e) {
    console.error(e);
  }
  hideLoading();
}

// ================= SAVE ENTRY (PATIENTS + VISITS) =================
window.saveEntry = async function () {
  const name = document.getElementById("patientName").value.trim();
  const age = parseInt(document.getElementById("patientAge").value);
  const genderBtn = document.querySelector('.gender-btn.active');
  const gender = genderBtn ? genderBtn.getAttribute('data-gender') : "نێر";
  const disease = document.getElementById("selectedDisease").value;
  const notes = document.getElementById("visitNotes").value.trim();
  const dateVal = document.getElementById("entryDate").value;
  let pId = document.getElementById("hiddenPatientId").value;
  const msg = document.getElementById("statusMsg");

  if (!name || isNaN(age) || age < 1) {
    msg.textContent = "⚠️ تکایە ناو و تەمەنی نەخۆش بنووسە!";
    msg.style.color = "red";
    setTimeout(() => { msg.textContent = ""; }, 3000);
    return;
  }
  if (!disease) {
    msg.textContent = "⚠️ تکایە جۆری نەخۆشی دیاری بکە!";
    msg.style.color = "red";
    setTimeout(() => { msg.textContent = ""; }, 3000);
    return;
  }
  if (!dateVal) {
    msg.textContent = "⚠️ تکایە ڕێکەوت هەڵبژێرە!";
    msg.style.color = "red";
    setTimeout(() => { msg.textContent = ""; }, 3000);
    return;
  }

  const parts = dateVal.split('-');
  const chosen = new Date(parts[0], parts[1] - 1, parts[2]);
  const today = new Date(); today.setHours(0,0,0,0);
  if (chosen > today) {
    msg.textContent = "⚠️ ناتوانیت بۆ ڕێکەوتی داهاتوو تۆمار بکەیت!";
    msg.style.color = "red";
    setTimeout(() => { msg.textContent = ""; }, 3000);
    return;
  }

  const countAdult = age >= 18 ? 1 : 0;
  const countChild = age < 18 ? 1 : 0;
  const dateObj = new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0); 
  let staffSimpleName = currentUser.email.toLowerCase().split('@')[0];

  showLoading();
  
  try {
    if (!pId) {
      const newPatientRef = await addDoc(collection(db, "patients"), {
        name: name, age: age, gender: gender, createdAt: Timestamp.now()
      });
      pId = newPatientRef.id;
      patientsList.push({ id: pId, name: name, age: age, gender: gender });
    }

    const weekNo = getWeekNumber(dateObj);
    await addDoc(collection(db, "entries"), {
      patientId: pId,
      staff: staffSimpleName,
      patientName: name,
      patientAge: age,
      patientGender: gender,
      diseaseType: disease,
      notes: notes,
      countAdult: countAdult,
      countChild: countChild,
      date: Timestamp.fromDate(dateObj),
      weekNumber: weekNo,
      month: dateObj.getMonth(),
      year: dateObj.getFullYear()
    });

    msg.textContent = "✅ سەردانەکە بە سەرکەوتوویی تۆمار کرا!";
    msg.style.color = "green";
    
    document.getElementById("patientName").value = "";
    document.getElementById("patientAge").value = "";
    document.getElementById("hiddenPatientId").value = "";
    document.getElementById("selectedDisease").value = "";
    document.getElementById("visitNotes").value = "";
    document.querySelectorAll('.chip').forEach(c => c.classList.remove('selected'));
    setTimeout(() => { msg.textContent = ""; }, 3000);
  } catch (e) {
    msg.textContent = "❌ هەڵە لە پاشەکەوتکردن: " + e.message;
    msg.style.color = "red";
  } finally { hideLoading(); }
};

// ================= DAILY STATS =================
async function fetchDailyForCurrentUser() {
  const dateVal = document.getElementById("dailyFilterDate").value;
  if (!dateVal) return null;
  const parts = dateVal.split('-');
  const selectedDate = new Date(parts[0], parts[1] - 1, parts[2], 0, 0, 0);
  const nextDay = new Date(parts[0], parts[1] - 1, parts[2], 23, 59, 59);
  return getDocs(query(collection(db, "entries"), where("date", ">=", Timestamp.fromDate(selectedDate)), where("date", "<=", Timestamp.fromDate(nextDay))));
}

window.loadDaily = async function () {
  showLoading();
  const snap = await fetchDailyForCurrentUser();
  const output = document.getElementById("dailyOutput");

  if (!snap || snap.empty) {
    output.innerHTML = "هیچ تۆمارێک نییە بۆ ئەم ڕۆژە";
    hideLoading(); return;
  }

  const staffName = currentUser.email.toLowerCase().split('@')[0];
  let html = `<table><thead><tr><th>کارمەند</th><th>ناوی نەخۆش</th><th>تەمەن/ڕەگەز</th><th>جۆری نەخۆشی</th><th>تێبینی</th><th>ڕێکەوت</th><th>کردار</th></tr></thead><tbody>`;
  let totalAdult = 0, totalChild = 0, totalAll = 0;

  snap.forEach(d => {
    const data = d.data();
    const docId = d.id;
    if (!isCurrentUserAdmin && data.staff !== staffName) return;

    const adult = data.countAdult ?? data.count ?? 0;
    const child = data.countChild ?? 0;
    totalAdult += adult;
    totalChild += child;
    totalAll += (adult + child);

    const pName = data.patientName || "(سیستەمی کۆن)";
    const pAgeGender = data.patientAge ? `${data.patientAge} - ${data.patientGender}` : (adult > 0 ? "گەورە" : "منداڵ");
    
    let actionButtons = "";
    if (isCurrentUserAdmin || data.staff === staffName) {
      actionButtons = `<button onclick="deleteEntry('${docId}')" style="width:auto;padding:4px 8px;margin:0;font-size:11px;background:#e74c3c;border-radius:6px;">🗑️</button>`;
    }

    html += `<tr><td>${data.staff}</td><td>${pName}</td><td>${pAgeGender}</td><td>${data.diseaseType || '-'}</td><td>${data.notes || '-'}</td><td>${data.date.toDate().toLocaleDateString("en-GB")}</td><td>${actionButtons}</td></tr>`;
  });

  if (totalAll > 0) {
    html += `<tr class="total-row"><td colspan="7">پوختە: (گەورە: ${totalAdult}) - (منداڵ: ${totalChild}) - کۆی گشتی: ${totalAll} نەخۆش</td></tr>`;
  }
  html += `</tbody></table>`;
  output.innerHTML = html;
  hideLoading();
};

window.deleteEntry = async function(docId) {
  if (!confirm("⚠️ دڵنیایت لە سڕینەوەی ئەم تۆمارە؟")) return;
  showLoading();
  try {
    await deleteDoc(doc(db, "entries", docId));
    alert("✅ تۆمارەکە سڕایەوە!");
    window.loadDaily();
  } catch(e) { alert("❌ هەڵە: " + e.message); } finally { hideLoading(); }
};

// ================= WEEKLY / MONTHLY =================
function getMondayOfWeek(weekNo, year) {
  const jan4 = new Date(year, 0, 4);
  const jan4Day = (jan4.getDay() + 6) % 7;
  const firstMonday = new Date(year, 0, 4 - jan4Day);
  const monday = new Date(firstMonday);
  monday.setDate(firstMonday.getDate() + (weekNo - 1) * 7);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return { monday, sunday };
}
function getDateRangeOfWeek(weekNo, year) {
  const { monday, sunday } = getMondayOfWeek(weekNo, year);
  return `[ لە ${monday.getDate()}/${monday.getMonth()+1}/${monday.getFullYear()} بۆ ${sunday.getDate()}/${sunday.getMonth()+1}/${sunday.getFullYear()} ]`;
}
function populateWeekDropdown() {
  const select = document.getElementById("weekSelector");
  if (!select) return;
  select.innerHTML = "";
  const currentWk = getWeekNumber(new Date());
  for (let i = 1; i <= 53; i++) {
    const { monday, sunday } = getMondayOfWeek(i, currentYear);
    const option = document.createElement("option"); option.value = i; option.textContent = `هەفتەی ${i}`;
    if (i === currentWk) option.selected = true;
    select.appendChild(option);
  }
  selectedWeekNumber = currentWk;
  if(document.getElementById("weekDateRangeLabel")) document.getElementById("weekDateRangeLabel").textContent = getDateRangeOfWeek(currentWk, currentYear);
}
window.selectWeekFromDropdown = function() {
  selectedWeekNumber = parseInt(document.getElementById("weekSelector").value);
  if(document.getElementById("weekDateRangeLabel")) document.getElementById("weekDateRangeLabel").textContent = getDateRangeOfWeek(selectedWeekNumber, currentYear);
};

window.loadWeekly = async function () {
  showLoading();
  const snap = await getDocs(query(collection(db, "entries"), where("weekNumber", "==", selectedWeekNumber)));
  const weeklyOutput = document.getElementById("weeklyOutput");
  const chartContainer = document.getElementById("weeklyChartContainer");

  if (snap.empty) {
    weeklyOutput.innerHTML = "هیچ تۆمارێک نییە";
    if (chartContainer) chartContainer.style.display = "none";
    hideLoading(); return;
  }

  const staffName = currentUser ? currentUser.email.toLowerCase().split('@')[0] : "";
  const totals = {};
  
  snap.forEach(d => {
    const x = d.data();
    if (x.year && x.year !== currentYear) return;
    if (!isCurrentUserAdmin && x.staff !== staffName) return;
    const adult = x.countAdult ?? x.count ?? 0;
    const child = x.countChild ?? 0;
    if (!totals[x.staff]) totals[x.staff] = { adult: 0, child: 0, dates: [] };
    totals[x.staff].adult += adult;
    totals[x.staff].child += child;
    totals[x.staff].dates.push(x.date.toDate().toLocaleDateString("en-GB"));
  });

  let html = `<table><thead><tr><th>کارمەند</th><th>🧑 گەورە</th><th>🧒 منال</th><th>کۆی گشتی</th></tr></thead><tbody>`;
  const chartLabels = [], chartData = [];
  for (const [s, t] of Object.entries(totals)) {
    const total = t.adult + t.child;
    html += `<tr><td>${s}</td><td>${t.adult}</td><td>${t.child}</td><td>${total}</td></tr>`;
    chartLabels.push(s); chartData.push(total);
  }
  html += `</tbody></table>`;
  weeklyOutput.innerHTML = html;
  
  if (chartContainer) {
    chartContainer.style.display = "block";
    drawChart(chartLabels, chartData);
  }
  hideLoading();
};

function drawChart(labels, data) {
  const ctx = document.getElementById("weeklyChart").getContext("2d");
  if (chartInstance) chartInstance.destroy();
  chartInstance = new Chart(ctx, { type: "bar", data: { labels, datasets: [{ label: "نەخۆشان", data, backgroundColor: "rgba(52,152,219,0.7)" }] }});
}

function populateMonthDropdown() {
  const select = document.getElementById("monthSelector");
  if (!select) return;
  const months = ["کانوونی دووەم", "شوبات", "ئازار", "نیسان", "ئایار", "حوزەیران", "تەمموز", "ئاب", "ئەیلول", "تشرینی یەکەم", "تشرینی دووەم", "کانوونی یەکەم"];
  const currentMonth = new Date().getMonth();
  for (let i = 0; i < 12; i++) {
    const option = document.createElement("option"); option.value = i; option.textContent = months[i];
    if (i === currentMonth) option.selected = true;
    select.appendChild(option);
  }
}

window.loadMonthly = async function () {
  showLoading();
  const monthVal = parseInt(document.getElementById("monthSelector").value);
  const startDate = new Date(currentYear, monthVal, 1, 0, 0, 0);
  const endDate = new Date(currentYear, monthVal + 1, 0, 23, 59, 59);
  const snap = await getDocs(query(collection(db, "entries"), where("date", ">=", Timestamp.fromDate(startDate)), where("date", "<=", Timestamp.fromDate(endDate))));
  
  const monthlyOutput = document.getElementById("monthlyOutput");
  if (snap.empty) { monthlyOutput.innerHTML = "هیچ داتایەک نییە"; hideLoading(); return; }

  const staffName = currentUser.email.toLowerCase().split('@')[0];
  const staffTotals = {};
  
  snap.forEach(d => {
    const x = d.data();
    if (!isCurrentUserAdmin && x.staff !== staffName) return;
    if (!staffTotals[x.staff]) staffTotals[x.staff] = { adult: 0, child: 0 };
    staffTotals[x.staff].adult += (x.countAdult ?? x.count ?? 0);
    staffTotals[x.staff].child += (x.countChild ?? 0);
  });
  
  let html = `<table><thead><tr><th>کارمەند</th><th>🧑 گەورە</th><th>🧒 منال</th><th>کۆی گشتی</th></tr></thead><tbody>`;
  for (const [staff, t] of Object.entries(staffTotals)) {
    html += `<tr><td>${staff}</td><td>${t.adult}</td><td>${t.child}</td><td>${t.adult + t.child}</td></tr>`;
  }
  html += `</tbody></table>`;
  monthlyOutput.innerHTML = html;
  hideLoading();
};

// ================= EVENT LISTENERS =================
document.addEventListener("DOMContentLoaded", () => {
  if(document.getElementById("btnLogin")) document.getElementById("btnLogin").addEventListener("click", window.login);
  if(document.getElementById("btnLogout")) document.getElementById("btnLogout").addEventListener("click", window.logout);
  if(document.getElementById("btnLogoutMobile")) document.getElementById("btnLogoutMobile").addEventListener("click", window.logout);
  if(document.getElementById("themeToggle")) document.getElementById("themeToggle").addEventListener("click", window.toggleTheme);
  
  if(document.getElementById("btnSaveEntry")) document.getElementById("btnSaveEntry").addEventListener("click", window.saveEntry);
  
  if(document.getElementById("btnLoadDaily")) document.getElementById("btnLoadDaily").addEventListener("click", window.loadDaily);
  if(document.getElementById("dailyFilterDate")) document.getElementById("dailyFilterDate").addEventListener("change", window.loadDaily);
  
  if(document.getElementById("btnLoadWeekly")) document.getElementById("btnLoadWeekly").addEventListener("click", window.loadWeekly);
  if(document.getElementById("btnLoadMonthly")) document.getElementById("btnLoadMonthly").addEventListener("click", window.loadMonthly);
});
// ================================================================= */
//                     FRONTEND CONTROLLER (Vanilla JS)              */
//                     ระบบบริหารงานบุคลากร วิทยาลัยสารพัดช่างน่าน             */
// ================================================================= */


// Automatically detect backend API domain
const API_BASE_URL = window.location.hostname !== 'service.npc.ac.th'
  ? `http://${window.location.hostname || 'localhost'}:5000`
  : 'https://service.npc.ac.th/npc_eleve_backend'; // Replace with your production Node.js API domain

// ---------------------------------------------------------------
// Global fetch interceptor — auto-retries transient 502/503/504 & handles banner recovery
// ---------------------------------------------------------------
let _serverDown = false;
let _serverRecoveryTimer = null;
const originalFetch = window.fetch;
window.originalFetch = originalFetch;

window.fetch = async function(...args) {
  const urlStr = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].url ? args[0].url : '');
  const isApi = urlStr.includes('/api/');
  const method = ((args[1] && args[1].method) || (args[0] && typeof args[0] === 'object' && args[0].method) || 'GET').toUpperCase();
  const isBackgroundPoll = urlStr.includes('/api/smartflow/status') || urlStr.includes('/api/health');
  // Automatically retry idempotent GET requests when backend briefly restarts (502/503/504 or transient network drop)
  const retryDelays = (isApi && method === 'GET' && !urlStr.includes('/api/health')) ? [1200, 2200, 3200] : [];

  for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
    try {
      const res = await originalFetch(...args);

      if (isApi) {
        const contentType = res.headers.get('content-type') || '';
        const isTransientGateway = res.status === 502 || res.status === 503 || res.status === 504;
        const isNonJsonError = !contentType.includes('application/json');

        if (isNonJsonError || isTransientGateway) {
          if ((isTransientGateway || res.status >= 500) && attempt < retryDelays.length) {
            await new Promise(r => setTimeout(r, retryDelays[attempt]));
            continue;
          }
          if (res.status >= 500 && !isBackgroundPoll) {
            showServerDownBanner(res.status);
          }
          throw new Error(`เซิร์ฟเวอร์ไม่พร้อมใช้งาน (HTTP ${res.status}) — กรุณาลองใหม่อีกครั้งในภายหลัง`);
        }

        if (_serverDown && res.ok) {
          hideServerDownBanner();
        }
      }
      return res;
    } catch (err) {
      if (isApi && err.name === 'TypeError') {
        if (attempt < retryDelays.length) {
          await new Promise(r => setTimeout(r, retryDelays[attempt]));
          continue;
        }
        if (!isBackgroundPoll) {
          showServerDownBanner(0);
        }
        throw new Error('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ — กรุณาตรวจสอบการเชื่อมต่ออินเทอร์เน็ต');
      }
      throw err;
    }
  }
};

function startServerRecoveryCheck() {
  if (_serverRecoveryTimer) return;
  _serverRecoveryTimer = setInterval(async () => {
    if (!_serverDown) {
      clearInterval(_serverRecoveryTimer);
      _serverRecoveryTimer = null;
      return;
    }
    try {
      const res = await originalFetch(`${API_BASE_URL}/api/health`, { cache: 'no-store' });
      const ct = res.headers.get('content-type') || '';
      if (res.ok && ct.includes('application/json')) {
        hideServerDownBanner();
      }
    } catch (_) {
      // Still restarting; check again on next interval
    }
  }, 5000);
}

function showServerDownBanner(code) {
  if (_serverDown) return;
  _serverDown = true;
  let banner = document.getElementById('server-down-banner');
  if (!banner) {
    banner = document.createElement('div');
    banner.id = 'server-down-banner';
    banner.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:99999;background:#dc2626;color:#fff;text-align:center;padding:10px 16px;font-size:0.88rem;font-weight:600;display:flex;justify-content:center;align-items:center;gap:12px;';
    banner.innerHTML = `⚠️ ระบบหลังบ้านกำลังรีสตาร์ทหรือไม่พร้อมใช้งาน${code ? ' (HTTP ' + code + ')' : ''} — ระบบกำลังเชื่อมต่อใหม่อัตโนมัติ
      <button onclick="location.reload()" style="background:#fff;color:#dc2626;border:none;border-radius:4px;padding:4px 12px;cursor:pointer;font-weight:700;margin-left:8px;">🔄 รีเฟรช</button>`;
    document.body.prepend(banner);
  }
  startServerRecoveryCheck();
}

function hideServerDownBanner() {
  _serverDown = false;
  if (_serverRecoveryTimer) {
    clearInterval(_serverRecoveryTimer);
    _serverRecoveryTimer = null;
  }
  const banner = document.getElementById('server-down-banner');
  if (banner) banner.remove();
}

function getCleanFrontendUrl() {
  let url = window.location.origin + window.location.pathname;
  if (url.endsWith('index.html')) {
    url = url.substring(0, url.length - 10);
  }
  if (!url.endsWith('/')) {
    url += '/';
  }
  return url;
}



let currentUser = null;
let settings = {};
let holidaysList = [];
let leaveTypeChartInstance = null;
let monthlyLeaveChartInstance = null;
let travelVehicleChartInstance = null;
let monthlyTravelChartInstance = null;
let monthlyActivityChartInstance = null;
let aprGroupChartInstance = null;
let attendanceRatioChartInstance = null;
let monthlyAttendanceChartInstance = null;
let currentDashboardData = null;
let signaturePad = null;
let adminSignaturePad = null;
let currentAttendanceData = [];

// Page Routing
const pages = document.querySelectorAll('.page');
function showPage(pageId) {
  pages.forEach(p => {
    if (p.id === pageId) {
      p.classList.remove('hidden');
    } else {
      p.classList.add('hidden');
    }
  });
  
  // Update nav active link state
  document.querySelectorAll('.nav-link').forEach(link => {
    if (link.getAttribute('data-page') === pageId) {
      link.classList.add('active');
    } else {
      link.classList.remove('active');
    }
  });

  // Update sub-nav active state
  document.querySelectorAll('.btn-sub-nav').forEach(btn => {
    if (btn.getAttribute('data-sub-page') === pageId) {
      btn.classList.add('active');
    } else {
      btn.classList.remove('active');
    }
  });

  window.scrollTo(0, 0);
  
  // Close mobile menu if open
  const mobileMenu = document.getElementById('mobile-menu');
  if (mobileMenu) mobileMenu.classList.add('hidden');
}

let redirectAfterLogin = null;
async function enterModule(pageId, adminOnly) {
  if (pageId === 'activity-page') {
    if (currentUser) {
      // Check if we already have aprStaffId in the session
      if (!currentUser.aprStaffId) {
        showLoading('กำลังเข้าสู่ระบบกิจกรรม...');
        try {
          const res = await fetch(`${API_BASE_URL}/api/auth/get-apr-id?username=${currentUser.username}`);
          const data = await res.json();
          if (data.success && data.aprStaffId) {
            currentUser.aprStaffId = data.aprStaffId;
            localStorage.setItem('currentUser', JSON.stringify(currentUser)); sessionStorage.setItem('currentUser', JSON.stringify(currentUser));
          }
        } catch (e) {
          console.error('Failed to fetch APR staff ID dynamically:', e);
        }
        Swal.close();
      }

      const srsUser = {
        id: currentUser.aprStaffId || currentUser.userId,
        staff_code: currentUser.username,
        full_name: currentUser.fullName,
        role: currentUser.role
      };
      localStorage.setItem('srs_user', JSON.stringify(srsUser));
    } else {
      localStorage.removeItem('srs_user');
    }

    // Environment-aware redirection URL
    const targetUrl = window.location.origin.includes('localhost') 
      ? 'http://localhost/APR' 
      : 'https://service.npc.ac.th/APR';
    
    window.location.href = targetUrl;
    return;
  }

  if (!currentUser) {
    redirectAfterLogin = { pageId, adminOnly };
    showLoginModal();
    return;
  }
  
  if (adminOnly && currentUser.role !== 'admin') {
    Swal.fire('ปฏิเสธการเข้าถึง', 'เฉพาะผู้ดูแลระบบเท่านั้นที่สามารถเข้าใช้งานหน้านี้ได้', 'warning');
    return;
  }
  
  showPage(pageId);
  
  // Call the appropriate page initializer function
  if (pageId === 'dashboard-page') {
    loadDashboardData();
  } else if (pageId === 'history-page') {
    loadHistory();
  } else if (pageId === 'attendance-page') {
    initAttendancePage();
  } else if (pageId === 'travel-page') {
    initTravelPage();
  } else if (pageId === 'travel-report-page') {
    initTravelReportPage();
  } else if (pageId === 'training-page') {
    initTrainingPage();
  } else if (pageId === 'approval-page') {
    loadApprovalPage();
  } else if (pageId === 'report-page') {
    loadReportPage();
  } else if (pageId === 'user-management-page') {
    loadUserManagementPage();
  } else if (pageId === 'admin-settings-page') {
    loadAdminSettingsPage();
  } else if (pageId === 'travel-rates-settings-page') {
    loadTravelRatesSettingsPage();
  } else if (pageId === 'travel-order-page') {
    initTravelOrderPage();
  } else if (pageId === 'personnel-summary-report-page') {
    initPersonnelSummaryReportPage();
  }
}

window.showPage = showPage;
window.enterModule = enterModule;

// Initialize on Load
document.addEventListener('DOMContentLoaded', async () => {
  // Sidebar toggle button
  const sidebarToggleBtn = document.getElementById('sidebar-toggle-btn');
  const appContainer = document.querySelector('.app-container');
  if (sidebarToggleBtn && appContainer) {
    sidebarToggleBtn.addEventListener('click', () => {
      if (window.innerWidth <= 768) {
        // Mobile: toggle active drawer state only
        appContainer.classList.toggle('sidebar-active');
        appContainer.classList.remove('sidebar-collapsed'); // avoid desktop conflicts
      } else {
        // Desktop: toggle collapsed state only
        appContainer.classList.toggle('sidebar-collapsed');
        appContainer.classList.remove('sidebar-active');
      }
    });
  }

  // Close sidebar on mobile when clicking overlay
  const sidebarOverlay = document.getElementById('sidebar-overlay');
  if (sidebarOverlay && appContainer) {
    sidebarOverlay.addEventListener('click', () => {
      appContainer.classList.remove('sidebar-active');
    });
  }

  // Close sidebar on mobile when clicking on main content
  const mainContent = document.querySelector('.main-content');
  if (mainContent && appContainer) {
    mainContent.addEventListener('click', () => {
      if (appContainer.classList.contains('sidebar-active')) {
        appContainer.classList.remove('sidebar-active');
      }
    });
  }

  // Home logo link
  document.getElementById('home-link').addEventListener('click', (e) => {
    e.preventDefault();
    showPage('portal-page');
  });

  // Authentication buttons
  document.getElementById('login-btn').addEventListener('click', showLoginModal);
  const regBtn = document.getElementById('register-btn'); if (regBtn) regBtn.addEventListener('click', showRegisterModal);

  // Close login modal when clicking outside
  const loginModalEl = document.getElementById('login-modal');
  if (loginModalEl) {
    loginModalEl.addEventListener('click', (e) => {
      if (e.target === loginModalEl) {
        hideLoginModal();
      }
    });
  }

  // Forms submit & events
  document.getElementById('leave-request-form').addEventListener('submit', handleLeaveSubmit);
  document.getElementById('export-excel-btn').addEventListener('click', handleExportExcel);
  const syncReportBtn = document.getElementById('sync-sheets-report-btn');
  if (syncReportBtn) {
    syncReportBtn.addEventListener('click', async () => {
      showLoading('กำลังตรวจสอบและซิงค์ข้อมูลจาก Google Sheets...');
      try {
        const res = await fetch(`${API_BASE_URL}/api/admin/sync-sheets`, { method: 'POST' });
        const json = await res.json();
        Swal.close();
        if (json.success) {
          Swal.fire({
            title: 'ซิงค์ข้อมูลสำเร็จ!',
            text: `นำเข้าข้อมูลประวัติการลาใหม่ ${json.insertedLeaves || 0} รายการ (อัปเดตสถานะ ${json.updatedLeaves || 0} รายการ)`,
            icon: 'success'
          }).then(() => loadReportPage());
        } else {
          Swal.fire('ข้อผิดพลาด', json.message || 'ไม่สามารถซิงค์ได้', 'error');
        }
      } catch (e) {
        Swal.close();
        Swal.fire('ข้อผิดพลาด', e.message, 'error');
      }
    });
  }
  document.getElementById('import-excel-input').addEventListener('change', handleImportExcel);
  document.getElementById('print-report-btn').addEventListener('click', handlePrintReport);
  
  // New Forms submit & events
  const travelForm = document.getElementById('travel-request-form');
  if (travelForm) travelForm.addEventListener('submit', handleTravelSubmit);
  
  const travelReportForm = document.getElementById('travel-report-form');
  if (travelReportForm) travelReportForm.addEventListener('submit', handleTravelReportSubmit);
  
  const trainingForm = document.getElementById('training-form');
  if (trainingForm) trainingForm.addEventListener('submit', handleTrainingSubmit);
  
  const activityForm = document.getElementById('activity-create-form');
  if (activityForm) activityForm.addEventListener('submit', handleActivityCreate);
  
  // Date calculation events for travel
  const tSd = document.getElementById('travel-start-date');
  const tEd = document.getElementById('travel-end-date');
  if (tSd) tSd.addEventListener('change', calculateTravelDays);
  if (tEd) tEd.addEventListener('change', calculateTravelDays);
  
  // Automatic date calculations
  const sd = document.getElementById('form-start-date');
  const ed = document.getElementById('form-end-date');
  const lt = document.getElementById('form-leave-type');
  const handleDateOrTypeChange = async () => {
    await calculateLeaveDays();
    await updateLeaveStatsTable();
    await loadLastApprovedLeave();
  };
  [sd, ed, lt].forEach(el => el.addEventListener('change', handleDateOrTypeChange));
  document.querySelectorAll('input[name="dayType"]').forEach(el => {
    el.addEventListener('change', handleDateOrTypeChange);
  });
  
  document.getElementById('form-last-start-date').addEventListener('change', calculateLastLeaveDays);
  document.getElementById('form-last-end-date').addEventListener('change', calculateLastLeaveDays);

  // Attendance page actions
  document.getElementById('btn-load-attendance').addEventListener('click', loadAttendanceData);
  document.getElementById('btn-save-attendance').addEventListener('click', saveAttendanceData);
  const dateInputEl = document.getElementById('attendance-date');
  if (dateInputEl) dateInputEl.addEventListener('change', () => loadAttendanceData());
  const btnLoadAttReport = document.getElementById('btn-load-att-report');
  if (btnLoadAttReport) btnLoadAttReport.addEventListener('click', loadAttendanceSummaryReport);
  const btnExportAttExcel = document.getElementById('btn-export-att-report-excel');
  if (btnExportAttExcel) btnExportAttExcel.addEventListener('click', exportAttendanceReportToExcel);
  const btnViewDaily = document.getElementById('btn-view-att-daily');
  if (btnViewDaily) btnViewDaily.addEventListener('click', () => switchAttendanceView('daily'));
  const btnViewReport = document.getElementById('btn-view-att-report');
  if (btnViewReport) btnViewReport.addEventListener('click', () => switchAttendanceView('report'));
  const btnGotoReport = document.getElementById('btn-goto-att-report');
  if (btnGotoReport) btnGotoReport.addEventListener('click', () => switchAttendanceView('report'));
  const filterSelect = document.getElementById('attendance-filter-type');
  if (filterSelect) {
    filterSelect.addEventListener('change', filterAndRenderAttendance);
  }

  // Setup signature pad
  const canvas = document.getElementById('signature-pad');
  signaturePad = new SignaturePad(canvas, { backgroundColor: 'rgb(255, 255, 255)' });
  document.getElementById('clear-signature').addEventListener('click', () => signaturePad.clear());
  document.getElementById('upload-signature').addEventListener('change', e => processSignatureFile(e.target.files[0]));
  
  // Signature Drag & Drop zones
  const uploadZone = document.getElementById('upload-zone');
  uploadZone.addEventListener('dragover', e => { e.preventDefault(); uploadZone.classList.add('drag-over'); });
  uploadZone.addEventListener('dragleave', () => uploadZone.classList.remove('drag-over'));
  uploadZone.addEventListener('drop', e => { 
    e.preventDefault(); 
    uploadZone.classList.remove('drag-over'); 
    if (e.dataTransfer.files.length) processSignatureFile(e.dataTransfer.files[0]); 
  });
  
  window.addEventListener('resize', resizeCanvas);

  // Load Initial Settings & Session
  showLoading('กำลังดาวน์โหลดข้อมูลเริ่มต้น...');
  try {
    // Fetch Settings
    const setRes = await fetch(`${API_BASE_URL}/api/settings`);
    settings = await setRes.json();
    
    // Check local session
    const storedUser = localStorage.getItem('currentUser') || sessionStorage.getItem('currentUser');
    if (storedUser) {
      currentUser = JSON.parse(storedUser);
      updateUIAfterLogin();
    } else {
      updateUIAfterLogout();
    }
    
    // Start SmartFlow Live Status Polling
    setTimeout(() => checkSmartFlowStatus(false), 800);
    setInterval(() => checkSmartFlowStatus(false), 60000);
    
    const urlParams = new URLSearchParams(window.location.search);
    const targetPage = urlParams.get('page');
    if (targetPage) {
      const isAdminPage = ['approval-page', 'user-management-page', 'admin-settings-page', 'travel-rates-settings-page', 'travel-order-page', 'personnel-summary-report-page'].includes(targetPage);
      enterModule(targetPage, isAdminPage);
    } else {
      loadDashboardData();
    }
    Swal.close();
  } catch (err) {
    const storedUser = localStorage.getItem('currentUser') || sessionStorage.getItem('currentUser');
    if (storedUser) {
      try {
        currentUser = JSON.parse(storedUser);
        updateUIAfterLogin();
      } catch (_) {
        updateUIAfterLogout();
      }
    } else {
      updateUIAfterLogout();
    }
    Swal.fire({
      icon: 'error',
      title: 'เชื่อมต่อระบบหลังบ้านไม่สำเร็จ',
      text: err.message || 'เซิร์ฟเวอร์ไม่พร้อมใช้งานชั่วคราว กรุณาลองใหม่อีกครั้ง',
      confirmButtonText: 'ลองเชื่อมต่อใหม่',
      showCancelButton: true,
      cancelButtonText: 'ปิด',
      confirmButtonColor: '#4f46e5'
    }).then((result) => {
      if (result.isConfirmed) location.reload();
    });
  }
});

// Resizing Canvas for Signature Pad
function resizeCanvas() {
  const canvas = document.getElementById('signature-pad');
  if (canvas && canvas.offsetParent) {
    const ratio = Math.max(window.devicePixelRatio || 1, 1);
    canvas.width = canvas.parentElement.offsetWidth;
    canvas.height = 160;
    signaturePad.clear(); // clears the canvas on resize
  }
}

// Process manual signature upload
function processSignatureFile(file) {
  if (file && file.type.startsWith('image/')) {
    const reader = new FileReader();
    reader.onload = (e) => {
      signaturePad.fromDataURL(e.target.result);
    };
    reader.readAsDataURL(file);
  } else {
    showError('กรุณาเลือกไฟล์ที่เป็นรูปภาพเท่านั้น');
  }
}

// --- Auth Functions ---

function showLoginModal() {
  const modal = document.getElementById('login-modal');
  if (modal) {
    modal.classList.remove('hidden');
    document.getElementById('login-u').value = '';
    document.getElementById('login-p').value = '';
    document.getElementById('login-u').focus();
  }
}

window.hideLoginModal = () => {
  const modal = document.getElementById('login-modal');
  if (modal) {
    modal.classList.add('hidden');
  }
};

window.toggleLoginPassword = () => {
  const passField = document.getElementById('login-p');
  const eyeIcon = document.getElementById('eye-icon');
  if (!passField || !eyeIcon) return;
  
  if (passField.type === 'password') {
    passField.type = 'text';
    eyeIcon.innerHTML = `<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line>`;
  } else {
    passField.type = 'password';
    eyeIcon.innerHTML = `<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle>`;
  }
};

window.handleForgotPassword = (e) => {
  e.preventDefault();
  hideLoginModal();

  Swal.fire({
    title: 'รีเซ็ตรหัสผ่านด้วย LINE ID',
    html: `
      <div style="text-align: left; display:flex; flex-direction:column; gap:12px;">
        <div>
          <label class="form-label">ชื่อผู้ใช้ (Username)</label>
          <input id="reset-username" class="form-input" placeholder="กรอก Username ของท่าน" autocomplete="off">
        </div>
        <div>
          <label class="form-label" style="display:flex; justify-content:space-between; align-items:center;">
            <span>LINE User ID (ที่ผูกไว้กับระบบ)</span>
            <a href="https://line.me/R/ti/p/@943jvlmv" target="_blank" style="background:#06c755; color:white; padding:4px 10px; font-size:11px; border-radius:6px; font-weight:bold; text-decoration:none; display:inline-flex; align-items:center; gap:4px;">💬 แชทบอตขอ ID</a>
          </label>
          <input id="reset-lineid" class="form-input" placeholder="กรอกรหัสผู้ใช้ไลน์ (ขึ้นต้นด้วย U...)" autocomplete="off">
          <p style="font-size:11px; color:var(--secondary); margin-top:4px;">*กดปุ่มสีเขียวเพื่อเปิดแชทกับบอต -> พิมพ์ "ขอ ID" ส่งไปในแชทเพื่อขอรหัส</p>
        </div>
        <div>
          <label class="form-label">รหัสผ่านใหม่ที่ต้องการตั้ง</label>
          <input id="reset-newpassword" type="password" class="form-input" placeholder="ระบุรหัสผ่านใหม่" autocomplete="new-password">
        </div>
      </div>
    `,
    showCancelButton: true,
    confirmButtonText: 'ยืนยันการเปลี่ยนรหัสผ่าน',
    cancelButtonText: 'ยกเลิก',
    preConfirm: () => {
      const u = document.getElementById('reset-username').value.trim();
      const lid = document.getElementById('reset-lineid').value.trim();
      const np = document.getElementById('reset-newpassword').value;

      if (!u || !lid || !np) {
        Swal.showValidationMessage('กรุณากรอกข้อมูลให้ครบทุกช่อง');
        return false;
      }
      return { username: u, lineUserId: lid, newPassword: np };
    }
  }).then(async (result) => {
    if (result.isConfirmed) {
      showLoading('กำลังดำเนินการตรวจสอบข้อมูล...');
      try {
        const res = await fetch(`${API_BASE_URL}/api/auth/reset-password`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(result.value)
        });
        const data = await res.json();
        if (data.success) {
          Swal.fire('สำเร็จ', data.message, 'success').then(() => {
            showLoginModal();
          });
        } else {
          showError(data.message).then(() => {
            showLoginModal();
          });
        }
      } catch (err) {
        showError('เกิดข้อผิดพลาดในการเชื่อมต่อ: ' + err.message).then(() => {
          showLoginModal();
        });
      }
    } else {
      showLoginModal();
    }
  });
};

window.showSelfEditModal = () => {
  if (!currentUser) return;
  Swal.fire({
    title: 'แก้ไขข้อมูลส่วนตัว',
    html: `
      <!-- Dummy fields to prevent browser autofill -->
      <input type="text" style="display:none;" name="dummy-username" autocomplete="username">
      <input type="password" style="display:none;" name="dummy-password" autocomplete="new-password">

      <div style="text-align: left; display:flex; flex-direction:column; gap:12px;">
        <div>
          <label class="form-label">ชื่อ-นามสกุล (ระบุคำนำหน้าด้วย เช่น นาย / นาง / นางสาว)</label>
          <input id="self-fn" class="form-input" value="${currentUser.fullName || ''}" autocomplete="off">
        </div>
        <div>
          <label class="form-label">ตำแหน่ง</label>
          <input id="self-pos" class="form-input" value="${currentUser.position || ''}" autocomplete="off">
        </div>
        <div>
          <label class="form-label" style="display:flex; justify-content:space-between; align-items:center;">
            <span>LINE User ID</span>
            <a href="https://line.me/R/ti/p/@943jvlmv" target="_blank" style="background:#06c755; color:white; padding:4px 10px; font-size:11px; border-radius:6px; font-weight:bold; text-decoration:none; display:inline-flex; align-items:center; gap:4px;">💬 แชทบอตขอ ID</a>
          </label>
          <input id="self-lid" class="form-input" value="${currentUser.lineUserId || ''}" placeholder="ระบุ LINE User ID (เริ่มต้นด้วย U...)" autocomplete="off">
          <p style="font-size:10px; color:var(--text-muted); margin-top:4px;">*พิมพ์ "ขอ ID" ในห้องแชทเพื่อขอรหัสจากบอต</p>
        </div>
        <div>
          <label class="form-label">รหัสผ่านใหม่ (ปล่อยว่างหากไม่ต้องการเปลี่ยน)</label>
          <input id="self-eps" type="password" class="form-input" placeholder="กรอกรหัสผ่านใหม่" autocomplete="new-password">
        </div>
      </div>
    `,
    showCancelButton: true,
    confirmButtonText: 'บันทึก',
    cancelButtonText: 'ยกเลิก',
    preConfirm: () => {
      const fn = document.getElementById('self-fn').value.trim();
      const pos = document.getElementById('self-pos').value.trim();
      const lid = document.getElementById('self-lid').value.trim();
      const ps = document.getElementById('self-eps').value;
      if (!fn || !pos) {
        Swal.showValidationMessage('กรุณากรอกชื่อและตำแหน่งงาน');
        return false;
      }
      return { fullName: fn, position: pos, lineUserId: lid, password: ps };
    }
  }).then(async (result) => {
    if (result.isConfirmed) {
      const payload = {
        ...result.value,
        role: currentUser.role,
        staffType: currentUser.staffType
      };

      showLoading('กำลังบันทึกข้อมูล...');
      try {
        const res = await fetch(`${API_BASE_URL}/api/users/${currentUser.userId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (data.success) {
          // Update local session storage details
          currentUser.fullName = payload.fullName;
          currentUser.position = payload.position;
          currentUser.lineUserId = payload.lineUserId;
          localStorage.setItem('currentUser', JSON.stringify(currentUser)); sessionStorage.setItem('currentUser', JSON.stringify(currentUser));
          
          // Refresh UI
          updateUIAfterLogin();

          Swal.fire('สำเร็จ', 'อัปเดตข้อมูลส่วนตัวเรียบร้อยแล้ว', 'success');
        } else {
          showError(data.message);
        }
      } catch (err) {
        showError('เกิดข้อผิดพลาดในการเชื่อมต่อ: ' + err.message);
      }
    }
  });
};

// Start Keycloak SSO Login
window.startKeycloakLogin = function() {
  const currentPath = window.location.pathname + window.location.search;
  window.location.href = `${API_BASE_URL}/api/auth/kc-login?redirect=${encodeURIComponent(currentPath)}`;
};

window.handleCustomLogin = async (e) => {
  e.preventDefault();
  const u = document.getElementById('login-u').value;
  const p = document.getElementById('login-p').value;
  
  showLoading('กำลังเข้าสู่ระบบ...');
  try {
    const res = await fetch(`${API_BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: u, password: p })
    });
    const data = await res.json();
    
    if (data.success) {
      currentUser = data.user;
      localStorage.setItem('currentUser', JSON.stringify(currentUser)); sessionStorage.setItem('currentUser', JSON.stringify(currentUser));
      updateUIAfterLogin();
      hideLoginModal();
      
      Swal.fire({
        icon: 'success',
        title: 'เข้าสู่ระบบสำเร็จ',
        showConfirmButton: false,
        timer: 1500
      });
      
      if (typeof redirectAfterLogin === 'object' && redirectAfterLogin !== null) {
        const { pageId, adminOnly } = redirectAfterLogin;
        redirectAfterLogin = null;
        enterModule(pageId, adminOnly);
      } else {
        showPage('portal-page');
      }
    } else {
      showError(data.message);
    }
  } catch (err) {
    showError('เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์: ' + err.message);
  }
};

function showRegisterModal() {
  Swal.fire({
    title: 'ลงทะเบียนเข้าใช้งาน',
    html: `
      <div style="text-align: left; display:flex; flex-direction:column; gap:12px;">
        <div>
          <label class="form-label">ชื่อ-นามสกุล (ระบุคำนำหน้าด้วย เช่น นาย / นาง / นางสาว)</label>
          <input id="reg-fn" class="form-input" placeholder="เช่น นายสมชาย ใจดี">
        </div>
        <div>
          <label class="form-label">ตำแหน่ง</label>
          <input id="reg-pos" class="form-input" placeholder="เช่น ครูวิทยฐานะชำนาญการพิเศษ">
        </div>
        <div>
          <label class="form-label">ประเภทบุคลากร</label>
          <select id="reg-type" class="form-input">
            <option value="ข้าราชการ" selected>ข้าราชการ</option>
            <option value="พนักงานราชการ">พนักงานราชการ</option>
            <option value="ครูพิเศษสอนรายเดือน">ครูพิเศษสอนรายเดือน</option>
            <option value="ครูพิเศษสอนรายชั่วโมง">ครูพิเศษสอนรายชั่วโมง</option>
            <option value="ลูกจ้างชั่วคราว">ลูกจ้างชั่วคราว</option>
            <option value="จ้างเหมาบริการ">จ้างเหมาบริการ</option>
          </select>
        </div>
        <div>
          <label class="form-label">ชื่อผู้ใช้ (ภาษาอังกฤษ)</label>
          <input id="reg-ru" class="form-input" placeholder="Username สำหรับเข้าสู่ระบบ">
        </div>
        <div>
          <label class="form-label">รหัสผ่าน</label>
          <input id="reg-rp" type="password" class="form-input" placeholder="Password">
        </div>
        <div>
          <label class="form-label" style="display:flex; justify-content:space-between; align-items:center;">
            <span>การเชื่อมต่อ LINE User ID (สำคัญมากเพื่อรับแจ้งเตือน)</span>
            <a href="https://line.me/R/ti/p/@943jvlmv" target="_blank" style="background:#06c755; color:white; padding:4px 10px; font-size:11px; border-radius:6px; font-weight:bold;">💬 ขอรับรหัส LINE ID</a>
          </label>
          <input id="reg-lid" class="form-input" placeholder="กรอกรหัสผู้ใช้ไลน์ของคุณ (เริ่มต้นด้วย U...)">
          <p style="font-size:10px; color:var(--secondary); margin-top:4px;">*กดปุ่มเขียวแอดบอทไลน์ -> พิมพ์คำว่า "ขอ ID" ในช่องแชท -> นำรหัสที่ได้มาวางช่องนี้</p>
        </div>
      </div>
    `,
    confirmButtonText: 'ลงทะเบียน',
    showCancelButton: true,
    cancelButtonText: 'ยกเลิก',
    preConfirm: () => {
      const fn = document.getElementById('reg-fn').value;
      const pos = document.getElementById('reg-pos').value;
      const type = document.getElementById('reg-type').value;
      const ru = document.getElementById('reg-ru').value;
      const rp = document.getElementById('reg-rp').value;
      const lid = document.getElementById('reg-lid').value.trim();

      if (!fn || !pos || !ru || !rp) {
        Swal.showValidationMessage('กรุณากรอกข้อมูลหลักให้ครบถ้วน');
      }
      return { fullName: fn, position: pos, staffType: type, username: ru, password: rp, lineUserId: lid };
    }
  }).then(async (result) => {
    if (result.isConfirmed) {
      showLoading('กำลังลงทะเบียน...');
      try {
        const res = await fetch(`${API_BASE_URL}/api/auth/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(result.value)
        });
        const data = await res.json();
        
        if (data.success) {
          Swal.fire({
            icon: 'success',
            title: 'ลงทะเบียนสำเร็จ',
            text: data.message,
            confirmButtonText: 'ตกลง'
          });
        } else {
          showError(data.message);
        }
      } catch (err) {
        showError('เกิดข้อผิดพลาดในการเชื่อมต่อ: ' + err.message);
      }
    }
  });
}

function handleLogout() {
  currentUser = null;
  localStorage.removeItem('currentUser'); sessionStorage.removeItem('currentUser');
  updateUIAfterLogout();
  Swal.fire({
    icon: 'info',
    title: 'ออกจากระบบเรียบร้อย',
    showConfirmButton: false,
    timer: 1500
  });
  showPage('portal-page');
}

function updateUIAfterLogin() {
  document.getElementById('auth-buttons').classList.add('hidden');
  const userMenu = document.getElementById('user-menu');
  userMenu.classList.remove('hidden');
  
  // Render user profile dropdown
  userMenu.innerHTML = `
    <div class="user-menu-relative">
      <button class="user-menu-btn" id="user-menu-trigger">
        <div class="user-avatar">${currentUser.fullName.charAt(0)}</div>
      </button>
      <div id="user-dropdown" class="user-dropdown hidden">
        <div class="user-dropdown-header">
          <p class="user-dropdown-name">${currentUser.fullName}</p>
          <span class="user-dropdown-role">${currentUser.role === 'admin' ? 'ผู้ดูแลระบบ' : 'บุคลากร'}</span>
        </div>
        <div id="user-dropdown-items"></div>
        <button id="logout-btn" class="user-dropdown-item logout">ออกจากระบบ</button>
      </div>
    </div>
  `;

  // Populate Header Shortcuts
  const headerShortcuts = document.getElementById('header-shortcuts');
  if (headerShortcuts) {
    headerShortcuts.innerHTML = '';
    
    const btn = document.createElement('button');
    btn.className = 'btn btn-primary btn-shortcut';
    btn.style.cssText = 'padding: 6px 12px; font-size: 0.9rem; font-weight: bold; border-radius: 20px; display: inline-flex; align-items: center; gap: 6px;';
    
    if (currentUser.role === 'admin') {
      btn.innerHTML = `<span>⚖️</span> <span class="shortcut-text">อนุมัติการลา</span>`;
      btn.onclick = () => {
        enterModule('approval-page', true);
      };
    } else {
      btn.innerHTML = `<span>📅</span> <span class="shortcut-text">ระบบการยื่นลา</span>`;
      btn.onclick = () => {
        enterModule('history-page', false);
      };
    }
    headerShortcuts.appendChild(btn);
    headerShortcuts.classList.remove('hidden');
  }

  // Menu clicks
  document.getElementById('user-menu-trigger').onclick = (e) => {
    e.stopPropagation();
    document.getElementById('user-dropdown').classList.toggle('hidden');
  };
  
  document.addEventListener('click', () => {
    const drop = document.getElementById('user-dropdown');
    if (drop) drop.classList.add('hidden');
  });

  document.getElementById('logout-btn').onclick = handleLogout;
  
  // Update welcome message
  const welcomeEl = document.getElementById('portal-user-welcome');
  if (welcomeEl) {
    welcomeEl.innerHTML = `👤 สวัสดีคุณ <strong>${currentUser.fullName}</strong> (${currentUser.role === 'admin' ? 'ผู้ดูแลระบบ' : 'บุคลากร'}) | ยินดีต้อนรับเข้าสู่ระบบ`;
  }
  
  buildNavigation();
}

function updateUIAfterLogout() {
  document.getElementById('auth-buttons').classList.remove('hidden');
  document.getElementById('user-menu').classList.add('hidden');
  
  const headerShortcuts = document.getElementById('header-shortcuts');
  if (headerShortcuts) {
    headerShortcuts.innerHTML = '';
    headerShortcuts.classList.add('hidden');
  }
  
  // Update welcome message
  const welcomeEl = document.getElementById('portal-user-welcome');
  if (welcomeEl) {
    welcomeEl.innerHTML = `👤 ยินดีต้อนรับผู้เยี่ยมชม | กรุณาเข้าสู่ระบบเพื่อใช้งานระบบบริหารงานบุคคล`;
  }

  buildNavigation();
}

function buildNavigation() {
  const navMenu = document.getElementById('nav-menu');
  const mobileNav = document.getElementById('mobile-nav-links');
  if (navMenu) navMenu.innerHTML = '';
  if (mobileNav) mobileNav.innerHTML = '';

  let menuItems = [
    { text: 'หน้าหลักพอร์ทัล', icon: '🏠', page: 'portal-page', action: () => showPage('portal-page') }
  ];

  if (currentUser) {
    // Add Portal Links
    menuItems.push({ text: 'แดชบอร์ดภาพรวม', icon: '📊', page: 'dashboard-page', action: loadDashboardData });
    menuItems.push({ text: 'ระบบการยื่นลา', icon: '📅', page: 'history-page', action: () => { showPage('history-page'); loadHistory(); } });
    menuItems.push({ text: 'ระบบขอไปราชการ', icon: '✈️', page: 'travel-page', action: initTravelPage });
    menuItems.push({ text: 'ระบบรายงานราชการ', icon: '📝', page: 'travel-report-page', action: initTravelReportPage });
    menuItems.push({ text: 'ระบบบันทึกอบรม', icon: '🎓', page: 'training-page', action: initTrainingPage });

    if (currentUser.role === 'admin') {
      menuItems.push(
        { text: 'เช็คชื่อปฏิบัติงาน', icon: '⏱️', page: 'attendance-page', action: initAttendancePage },
        { text: 'พิจารณาอนุมัติการลา', icon: '⚖️', page: 'approval-page', action: loadApprovalPage },
        { text: 'รายงานสรุปการลา', icon: '📊', page: 'report-page', action: loadReportPage },
        { text: 'สรุปรายงานภาพรวมบุคลากร', icon: '📑', page: 'personnel-summary-report-page', action: initPersonnelSummaryReportPage },
        { text: 'จัดการผู้ใช้งาน', icon: '⚙️', page: 'user-management-page', action: loadUserManagementPage },
        { text: 'ตั้งค่าปีงบประมาณ', icon: '🔧', page: 'admin-settings-page', action: loadAdminSettingsPage },
        { text: 'ตั้งค่าเบี้ยเลี้ยง/ค่าที่พัก', icon: '💰', page: 'travel-rates-settings-page', action: loadTravelRatesSettingsPage },
        { text: 'ออกคำสั่งไปราชการ', icon: '📜', page: 'travel-order-page', action: initTravelOrderPage }
      );
    }
  }

  // Populate Sidebar (Desktop/Mobile conditional)
  let sidebarItems = [...menuItems];
  if (window.innerWidth <= 768) {
    // Mobile sidebar should be simplified (only show Portal Home, Dashboard and Leave System)
    sidebarItems = menuItems.filter(item => ['portal-page', 'dashboard-page', 'history-page'].includes(item.page));
  }

  sidebarItems.forEach(item => {
    const isAdminOnly = ['attendance-page', 'approval-page', 'report-page', 'personnel-summary-report-page', 'user-management-page', 'admin-settings-page', 'travel-rates-settings-page', 'travel-order-page'].includes(item.page);
    const dLink = document.createElement('a');
    dLink.innerHTML = `<span style="font-size: 1.15rem; width: 24px; text-align: center;">${item.icon}</span> <span>${item.text}</span>`;
    dLink.className = 'nav-link';
    dLink.setAttribute('data-page', item.page);
    dLink.onclick = (e) => {
      e.preventDefault();
      enterModule(item.page, isAdminOnly);
      
      // Auto close sidebar on mobile screen size after click
      const appContainer = document.querySelector('.app-container');
      if (appContainer) appContainer.classList.remove('sidebar-active');
    };
    if (navMenu) navMenu.appendChild(dLink);
  });

  // Mobile Nav fallback if present
  if (mobileNav) {
    menuItems.forEach(item => {
      const isAdminOnly = ['attendance-page', 'approval-page', 'report-page', 'user-management-page', 'admin-settings-page', 'travel-rates-settings-page'].includes(item.page);
      const mLink = document.createElement('a');
      mLink.innerHTML = `<span style="font-size: 1.15rem; width: 24px; text-align: center;">${item.icon}</span> <span>${item.text}</span>`;
      mLink.className = 'nav-link';
      mLink.style.display = 'flex';
      mLink.style.alignItems = 'center';
      mLink.style.gap = '12px';
      mLink.style.padding = '12px 16px';
      mLink.onclick = (e) => {
        e.preventDefault();
        enterModule(item.page, isAdminOnly);
      };
      mobileNav.appendChild(mLink);
    });
  }

  // Populate Dropdown items if user logged in
  if (currentUser) {
    const dropdownItems = document.getElementById('user-dropdown-items');
    if (dropdownItems) {
      dropdownItems.innerHTML = '';
      
      // Add edit profile button for the current user
      const editProfileBtn = document.createElement('button');
      editProfileBtn.className = 'user-dropdown-item';
      editProfileBtn.style.fontWeight = '600';
      editProfileBtn.style.borderBottom = '1px solid var(--neutral-200)';
      editProfileBtn.style.paddingBottom = '10px';
      editProfileBtn.style.marginBottom = '6px';
      editProfileBtn.innerHTML = `<span style="margin-right: 8px;">👤</span> แก้ไขข้อมูลส่วนตัว / รหัสผ่าน`;
      editProfileBtn.onclick = () => {
        showSelfEditModal();
      };
      dropdownItems.appendChild(editProfileBtn);
      
      // Add same navigation items into user dropdown for convenience
      menuItems.slice(1).forEach(item => {
        const isAdminOnly = ['attendance-page', 'approval-page', 'report-page', 'user-management-page', 'admin-settings-page', 'travel-rates-settings-page'].includes(item.page);
        const dropLink = document.createElement('button');
        dropLink.className = 'user-dropdown-item';
        dropLink.innerHTML = `<span style="margin-right: 8px;">${item.icon}</span> ${item.text}`;
        dropLink.onclick = () => {
          enterModule(item.page, isAdminOnly);
        };
        dropdownItems.appendChild(dropLink);
      });
    }
  }
}

// --- Dashboard Loading ---

// Helper to format days count nicely (e.g. 2.5 วัน, 1 วัน, 0 วัน)
function formatDays(val) {
  const num = parseFloat(val) || 0;
  return num.toFixed(1).replace('.0', '') + ' วัน';
}

async function loadDashboardData() {
  try {
    const select = document.getElementById('dashboard-fiscal-year-select');
    if (select && select.options.length === 0) {
      populateDashboardFiscalYearDropdown();
    }
    const fiscalYear = select ? select.value : '';

    let url = `${API_BASE_URL}/api/dashboard`;
    let queryParams = [];
    if (currentUser) {
      queryParams.push(`userId=${currentUser.userId}`);
      queryParams.push(`role=${currentUser.role}`);
    }
    if (fiscalYear) {
      queryParams.push(`fiscalYear=${fiscalYear}`);
    }
    if (queryParams.length > 0) {
      url += `?${queryParams.join('&')}`;
    }
    const res = await fetch(url);
    const d = await res.json();
    
    if (d && d.stats) {
      currentDashboardData = d;
      
      const dashboardTitle = document.getElementById('dashboard-main-title');
      const yrDisplay = fiscalYear ? `ปีงบประมาณ ${fiscalYear}` : 'ปีงบประมาณปัจจุบัน';
      if (dashboardTitle) {
        if (currentUser && currentUser.role === 'admin') {
          dashboardTitle.textContent = `แดชบอร์ดข้อมูลภาพรวม ${yrDisplay}`;
        } else {
          dashboardTitle.textContent = `แดชบอร์ดข้อมูลของฉัน ${yrDisplay}`;
        }
      }

      // Render the active tab content
      const activeTab = document.querySelector('.dashboard-tabs button.active')?.id.replace('dash-tab-', '') || 'leave';
      renderSpecificDashboardTab(activeTab, d);
      
      // Render Recent Leaves Table (always keep updated if element exists)
      const tb = document.getElementById('recent-leaves-table');
      if (tb) {
        tb.innerHTML = '';
        if (!d.recentLeaves || !d.recentLeaves.length) {
          tb.innerHTML = `<tr><td colspan="6" class="text-center" style="color:var(--neutral-400); padding:24px;">ไม่มีข้อมูลคำขอลาล่าสุด</td></tr>`;
        } else {
          d.recentLeaves.forEach(l => {
            tb.innerHTML += `
              <tr>
                <td style="font-weight: 500;">${l.fullName}</td>
                <td>${l.leaveType}</td>
                <td>${formatDate(l.startDate)} - ${formatDate(l.endDate)}</td>
                <td style="text-align: center; font-weight: bold;">${l.totalDays}</td>
                <td>${renderBadge(l.status)}</td>
                <td>
                  ${l.pdfUrl ? `<a href="${l.pdfUrl}" target="_blank" style="color:var(--primary); font-weight:600;">พิมพ์ใบลา</a>` : '-'}
                </td>
              </tr>
            `;
          });
        }
      }
    }
  } catch (err) {
    console.error('Error loading dashboard stats:', err);
  }
}

// --- Leave Request Form ---
let currentLeaveApplicant = null;

async function prepareLeaveForm() {
  if (!currentUser) return showLoginModal();
  
  // Reset Form
  document.getElementById('leave-request-form').reset();
  signaturePad.clear();

  // Admin Mode: Allow Admin to submit leave on behalf of any staff
  const adminCard = document.getElementById('admin-leave-on-behalf-card');
  const userSelect = document.getElementById('admin-select-leave-user');
  let applicant = currentUser;

  if (currentUser.role === 'admin' && adminCard && userSelect) {
    adminCard.classList.remove('hidden');
    try {
      const res = await fetch(`${API_BASE_URL}/api/users`);
      const allUsers = await res.json();

      userSelect.innerHTML = '';

      // Option 1: Admin themselves
      const optSelf = document.createElement('option');
      optSelf.value = currentUser.userId;
      optSelf.textContent = `👤 ตัวเอง (แอดมิน: ${currentUser.fullName})`;
      userSelect.appendChild(optSelf);

      // Other staff members sorted by Thai name
      allUsers
        .filter(u => u.userId !== currentUser.userId)
        .sort((a, b) => (a.fullName || '').localeCompare(b.fullName || '', 'th'))
        .forEach(u => {
          const opt = document.createElement('option');
          opt.value = u.userId;
          opt.textContent = `${u.fullName} (${u.position || 'บุคลากร'})`;
          userSelect.appendChild(opt);
        });

      if (currentLeaveApplicant) {
        userSelect.value = currentLeaveApplicant.userId;
        applicant = currentLeaveApplicant;
      } else {
        userSelect.value = currentUser.userId;
        applicant = currentUser;
      }
    } catch (e) {
      console.warn('Could not populate users in admin leave on-behalf:', e);
    }
  } else if (adminCard) {
    adminCard.classList.add('hidden');
    currentLeaveApplicant = null;
    applicant = currentUser;
  }
  
  // Prefill School Name and Details for applicant
  document.getElementById('form-school-name').value = settings.schoolName || 'วิทยาลัยสารพัดช่างน่าน';
  const reqDateInp = document.getElementById('form-request-date');
  if (reqDateInp) {
    reqDateInp.value = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
    reqDateInp.readOnly = !(currentUser && currentUser.role === 'admin');
  }
  document.getElementById('form-user-name').value = applicant.fullName;
  document.getElementById('form-user-position').value = applicant.position || '-';

  await loadLastApprovedLeave();

  // Update leave stats table
  await updateLeaveStatsTable();
  
  // Handle canvas scaling
  setTimeout(resizeCanvas, 300);
}

// Calculate Official Leave Days via Node.js API
async function calculateLeaveDays() {
  const s = document.getElementById('form-start-date').value;
  const e = document.getElementById('form-end-date').value;
  const t = document.getElementById('form-leave-type').value;
  
  let isHalfDay = false;
  document.querySelectorAll('input[name="dayType"]').forEach(el => {
    if (el.checked && el.value !== 'full') isHalfDay = true;
  });

  if (isHalfDay) {
    document.getElementById('form-total-days').value = 0.5;
    return;
  }

  if (!s || !e) return;
  
  if (!t) {
    // Normal calendar days calculation as fallback if type not selected
    const diffTime = Math.abs(new Date(e) - new Date(s));
    document.getElementById('form-total-days').value = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;
    return;
  }

  document.getElementById('form-total-days').value = 'คำนวณ...';
  
  try {
    const res = await fetch(`${API_BASE_URL}/api/leaves/calculate-days`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ startDate: s, endDate: e, leaveType: t, isHalfDay })
    });
    const result = await res.json();
    document.getElementById('form-total-days').value = result.days;
  } catch (err) {
    console.error(err);
    document.getElementById('form-total-days').value = 'Error';
  }
}

// Calculate Last Leave Days on date changes
function calculateLastLeaveDays() {
  const s = document.getElementById('form-last-start-date').value;
  const e = document.getElementById('form-last-end-date').value;
  if (s && e) {
    const diffTime = Math.abs(new Date(e) - new Date(s));
    document.getElementById('form-last-total-days').value = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;
  }
}

// Retrieve last approved leave to auto fill history table within current fiscal year
async function loadLastApprovedLeave(targetUserId = null) {
  if (!currentUser) return;
  const applicant = targetUserId ? (currentLeaveApplicant || currentUser) : (currentLeaveApplicant || currentUser);
  const sInput = document.getElementById('form-start-date');
  const refDate = (sInput && sInput.value) ? sInput.value : new Date().toISOString().split('T')[0];
  const editLeaveId = document.getElementById('form-leave-id') ? document.getElementById('form-leave-id').value : '';

  try {
    const url = `${API_BASE_URL}/api/leaves/last-approved/${applicant.userId}?beforeDate=${refDate}${editLeaveId ? `&excludeLeaveId=${editLeaveId}` : ''}`;
    const res = await fetch(url);
    const l = await res.json();
    const sel = document.getElementById('form-last-leave-type');

    if (l) {
      let found = false;
      const cleanType = (l.leaveType || '').replace(/^ได้\s*/, '').trim();
      const targetText = "ได้ " + cleanType;
      for (let i = 0; i < sel.options.length; i++) {
        if (sel.options[i].text === targetText || sel.options[i].value === l.leaveType) {
          sel.selectedIndex = i;
          found = true;
          break;
        }
      }
      if (!found) sel.value = l.leaveType;
      document.getElementById('form-last-start-date').value = l.startDate ? l.startDate.split('T')[0] : '';
      document.getElementById('form-last-end-date').value = l.endDate ? l.endDate.split('T')[0] : '';
      document.getElementById('form-last-total-days').value = l.totalDays;
    } else {
      sel.value = "ไม่ได้ลาในรอบครึ่งปีก่อน";
      document.getElementById('form-last-start-date').value = '';
      document.getElementById('form-last-end-date').value = '';
      document.getElementById('form-last-total-days').value = '0';
    }
  } catch (err) {
    console.error('Error loading last leave data:', err);
  }
}
window.loadLastApprovedLeave = loadLastApprovedLeave;

// Update Leave Statistics Table in the Form
async function updateLeaveStatsTable(targetUserId = null) {
  if (!currentUser) return;
  const effectiveUid = targetUserId || (currentLeaveApplicant ? currentLeaveApplicant.userId : currentUser.userId);
  
  const t = document.getElementById('form-leave-type').value;
  const currDays = parseFloat(document.getElementById('form-total-days').value) || 0;

  // Use end of current fiscal year (Sep 30) as beforeDate
  // so "ลามาแล้ว" always shows the full fiscal year count
  const today = new Date();
  const todayMonth = today.getMonth(); // 0-indexed; 9 = October
  // Fiscal year ends Sep 30. If current month is Oct-Dec, fiscal year ends this year's Sep 30 (next year).
  // If Jan-Sep, fiscal year ends this year's Sep 30.
  const fiscalEndYear = todayMonth >= 9 ? today.getFullYear() + 1 : today.getFullYear();
  const beforeDate = `${fiscalEndYear}-09-30`;
  
  try {
    const sInput = document.getElementById('form-start-date');
    const refDate = (sInput && sInput.value) ? sInput.value : beforeDate;
    const editLeaveId = document.getElementById('form-leave-id') ? document.getElementById('form-leave-id').value : '';
    const queryUrl = `${API_BASE_URL}/api/leaves/stats/${effectiveUid}?beforeDate=${refDate}${editLeaveId ? `&excludeLeaveId=${editLeaveId}` : ''}`;
    const res = await fetch(queryUrl);
    const stats = await res.json();

    if (stats.fiscalYear) {
      const fyEl = document.getElementById('form-stats-fiscal-year');
      if (fyEl) fyEl.textContent = stats.fiscalYear;
    }
    
    // 1. Sick Leave (ลาป่วย)
    const prevSickCount = stats["ป่วย"].count;
    const prevSickDays = stats["ป่วย"].days;
    const currSickCount = t === 'ลาป่วย' && currDays > 0 ? 1 : 0;
    const currSickDays = t === 'ลาป่วย' ? currDays : 0;
    
    document.getElementById('stats-sick-prev').textContent = `${prevSickCount} ครั้ง / ${prevSickDays.toFixed(1).replace('.0', '')} วัน`;
    document.getElementById('stats-sick-curr').textContent = `${currSickCount} ครั้ง / ${currSickDays.toFixed(1).replace('.0', '')} วัน`;
    document.getElementById('stats-sick-total').textContent = `${prevSickCount + currSickCount} ครั้ง / ${(prevSickDays + currSickDays).toFixed(1).replace('.0', '')} วัน`;
    
    // 2. Personal Leave (ลากิจส่วนตัว)
    const prevPersCount = stats["กิจ"].count;
    const prevPersDays = stats["กิจ"].days;
    const isPers = (t === 'ลากิจส่วนตัว' || t === 'ลากิจ');
    const currPersCount = isPers && currDays > 0 ? 1 : 0;
    const currPersDays = isPers ? currDays : 0;
    
    document.getElementById('stats-personal-prev').textContent = `${prevPersCount} ครั้ง / ${prevPersDays.toFixed(1).replace('.0', '')} วัน`;
    document.getElementById('stats-personal-curr').textContent = `${currPersCount} ครั้ง / ${currPersDays.toFixed(1).replace('.0', '')} วัน`;
    document.getElementById('stats-personal-total').textContent = `${prevPersCount + currPersCount} ครั้ง / ${(prevPersDays + currPersDays).toFixed(1).replace('.0', '')} วัน`;
    
    // 3. Maternity Leave (ลาคลอดบุตร)
    const prevMatCount = stats["คลอด"].count;
    const prevMatDays = stats["คลอด"].days;
    const isMat = (t === 'ลาคลอดบุตร' || t === 'ลาคลอด');
    const currMatCount = isMat && currDays > 0 ? 1 : 0;
    const currMatDays = isMat ? currDays : 0;
    
    document.getElementById('stats-maternity-prev').textContent = `${prevMatCount} ครั้ง / ${prevMatDays.toFixed(1).replace('.0', '')} วัน`;
    document.getElementById('stats-maternity-curr').textContent = `${currMatCount} ครั้ง / ${currMatDays.toFixed(1).replace('.0', '')} วัน`;
    document.getElementById('stats-maternity-total').textContent = `${prevMatCount + currMatCount} ครั้ง / ${(prevMatDays + currMatDays).toFixed(1).replace('.0', '')} วัน`;
    
  } catch (err) {
    console.error('Error updating leave stats table:', err);
  }
}

// Submit Leave Request

// Handler when Admin changes the leave applicant in the dropdown
window.onAdminChangeLeaveApplicant = async function(targetUserId) {
  if (!currentUser || currentUser.role !== 'admin') return;
  showLoading('กำลังโหลดข้อมูลบุคลากร...');
  try {
    if (targetUserId === currentUser.userId) {
      currentLeaveApplicant = null;
    } else {
      const res = await fetch(`${API_BASE_URL}/api/users`);
      const allUsers = await res.json();
      currentLeaveApplicant = allUsers.find(u => u.userId === targetUserId) || null;
    }

    const applicant = currentLeaveApplicant || currentUser;
    document.getElementById('form-user-name').value = applicant.fullName;
    document.getElementById('form-user-position').value = applicant.position || '-';

    await loadLastApprovedLeave(applicant.userId);

    // Update leave stats table for this applicant
    await updateLeaveStatsTable(applicant.userId);
    Swal.close();
  } catch (err) {
    showError('เกิดข้อผิดพลาดในการโหลดข้อมูล: ' + err.message);
  }
};

// Shortcut from User Management page: Admin applies leave on behalf of a user
window.adminApplyLeaveForUser = async function(userId) {
  if (!currentUser || currentUser.role !== 'admin') {
    return showError('สิทธิ์นี้เฉพาะผู้ดูแลระบบเท่านั้น');
  }
  showLoading('กำลังเตรียมแบบฟอร์มยื่นใบลาแทน...');
  try {
    const res = await fetch(`${API_BASE_URL}/api/users`);
    const allUsers = await res.json();
    const targetUser = allUsers.find(u => u.userId === userId);
    if (!targetUser) {
      Swal.close();
      return showError('ไม่พบข้อมูลบุคลากรที่เลือก');
    }

    currentLeaveApplicant = targetUser;
    showPage('leave-form-page');
    await prepareLeaveForm();
    Swal.close();
    
    Swal.fire({
      icon: 'info',
      title: 'ยื่นใบลาแทนบุคลากร',
      html: `<div style="text-align:center;">กำลังดำเนินการยื่นใบลาในนามของ:<br><b style="font-size:1.15rem; color:#0284c7;">${targetUser.fullName}</b><br><span style="color:#64748b;">(${targetUser.position || 'บุคลากร'})</span></div>`,
      timer: 2000,
      showConfirmButton: false
    });
  } catch (err) {
    showError('เกิดข้อผิดพลาด: ' + err.message);
  }
};

async function handleLeaveSubmit(e) {
  e.preventDefault();
  
  if (signaturePad.isEmpty()) {
    return showError('กรุณาลงลายมือชื่อก่อนกดยืนยันการลา');
  }

  const frontendUrl = getCleanFrontendUrl();

  const applicant = (currentUser.role === 'admin' && currentLeaveApplicant) ? currentLeaveApplicant : currentUser;
  const submittedByAdmin = (currentUser.role === 'admin' && currentLeaveApplicant && currentLeaveApplicant.userId !== currentUser.userId) ? currentUser.fullName : null;

  const leavePayload = {
    currentUser: applicant,
    submittedByAdmin: submittedByAdmin,
    schoolName: document.getElementById('form-school-name').value,
    requestDate: document.getElementById('form-request-date').value,
    leaveType: document.getElementById('form-leave-type').value,
    reason: document.getElementById('form-reason').value,
    startDate: document.getElementById('form-start-date').value,
    endDate: document.getElementById('form-end-date').value,
    totalDays: parseFloat(document.getElementById('form-total-days').value) || 0,
    teacherName: document.getElementById('form-teacher-name').value,
    subject: document.getElementById('form-subject').value,
    
    lastLeaveType: document.getElementById('form-last-leave-type').value,
    lastLeaveStartDate: document.getElementById('form-last-start-date').value || null,
    lastLeaveEndDate: document.getElementById('form-last-end-date').value || null,
    lastLeaveTotalDays: parseFloat(document.getElementById('form-last-total-days').value) || 0,
    
    contactAddress: document.getElementById('form-contact-address').value,
    contactPhone: document.getElementById('form-contact-phone').value,
    signatureDataUrl: signaturePad.toDataURL(),
    frontendUrl: frontendUrl // Links back to GitHub Pages
  };

  showLoading('กำลังบันทึกคำขอลาและส่งแจ้งเตือน LINE...');
  
  try {
    const res = await fetch(`${API_BASE_URL}/api/leaves`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(leavePayload)
    });
    const result = await res.json();
    
    if (result.success) {
      Swal.fire({
        icon: 'success',
        title: 'ยื่นใบลาสำเร็จ',
        text: 'ระบบได้ส่งเรื่องให้หัวหน้างาน/ผู้อนุมัติ เรียบร้อยแล้ว',
        confirmButtonText: 'ตกลง'
      });
      showPage('history-page');
      loadHistory();
    } else {
      showError(result.message);
    }
  } catch (err) {
    showError('เกิดข้อผิดพลาดในการยื่นใบลา: ' + err.message);
  }
}

// --- History Page Loading ---

function loadHistory() {
  if (!currentUser) return;
  const filterSec = document.getElementById('history-filters');
  const userColHeader = document.getElementById('history-table-user-header');
  
  // Populate fiscal year dropdown for history page
  populateHistoryFiscalYearDropdown();
  
  if (currentUser.role === 'admin') {
    document.getElementById('history-title').textContent = 'ประวัติการลาของบุคลากรทั้งหมด';
    userColHeader.classList.remove('hidden');
    filterSec.classList.remove('hidden');
    
    // Load users dropdown for filter
    const selectUser = document.getElementById('filter-user');
    if (selectUser.options.length <= 1) {
      fetch(`${API_BASE_URL}/api/users`)
        .then(res => res.json())
        .then(users => {
          users.forEach(u => {
            const opt = document.createElement('option');
            opt.value = u.userId;
            opt.textContent = u.fullName;
            selectUser.appendChild(opt);
          });
        });
    }
    
    document.getElementById('filter-btn').onclick = loadHistoryData;
    
    const syncSheetsBtn = document.getElementById('sync-sheets-btn');
    if (syncSheetsBtn) {
      syncSheetsBtn.onclick = async () => {
        showLoading('กำลังตรวจสอบและซิงค์ข้อมูลจาก Google Sheets...');
        try {
          const res = await fetch(`${API_BASE_URL}/api/admin/sync-sheets`, { method: 'POST' });
          const json = await res.json();
          Swal.close();
          if (json.success) {
            Swal.fire({
              title: 'ซิงค์ข้อมูลสำเร็จ!',
              text: `นำเข้าข้อมูลประวัติการลาใหม่ ${json.insertedLeaves || 0} รายการ (อัปเดตสถานะ ${json.updatedLeaves || 0} รายการ)`,
              icon: 'success'
            }).then(() => loadHistoryData());
          } else {
            Swal.fire('ข้อผิดพลาด', json.message || 'ไม่สามารถซิงค์ได้', 'error');
          }
        } catch (e) {
          Swal.close();
          Swal.fire('ข้อผิดพลาด', e.message, 'error');
        }
      };
    }
  } else {
    document.getElementById('history-title').textContent = 'ประวัติการลาของข้าพเจ้า';
    userColHeader.classList.add('hidden');
    filterSec.classList.add('hidden');
  }
  
  loadHistoryData();
}

async function loadHistoryData() {
  showLoading('กำลังโหลดข้อมูลประวัติ...');
  
  const fySelect = document.getElementById('history-fiscal-year-select');
  const filterPayload = {
    role: currentUser.role,
    userId: currentUser.userId,
    filterUserId: document.getElementById('filter-user')?.value || 'all',
    filterStartDate: document.getElementById('filter-start-date')?.value || '',
    filterEndDate: document.getElementById('filter-end-date')?.value || '',
    fiscalYear: fySelect ? fySelect.value : ''
  };

  try {
    const res = await fetch(`${API_BASE_URL}/api/leaves/history`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(filterPayload)
    });
    const d = await res.json();
    
    Swal.close();
    
    const tb = document.getElementById('history-table-body');
    tb.innerHTML = '';
    
    if (!d || !d.length) {
      tb.innerHTML = `<tr><td colspan="6" class="text-center" style="color:var(--neutral-400); padding:24px;">ไม่พบข้อมูลประวัติการลา</td></tr>`;
    } else {
      d.forEach(i => {
        tb.innerHTML += `
          <tr>
            <td>${formatDate(i.requestDate, true)}</td>
            ${currentUser.role === 'admin' ? `<td style="font-weight: 500;">${i.fullName}</td>` : ''}
            <td style="color:var(--primary); font-weight:600;">${i.leaveType}</td>
            <td>${formatDate(i.startDate)} - ${formatDate(i.endDate)}</td>
            <td>${renderBadge(i.status)}</td>
            <td>
              <div style="display:flex; gap:8px;">
                ${i.pdfUrl ? `<a href="${i.pdfUrl}" target="_blank" class="btn btn-outline btn-sm">🖨️ พิมพ์ใบลา</a>` : ''}
                ${i.status === 'รอการอนุมัติ' ? `<button onclick="cancelLeave('${i.leaveId}')" class="btn btn-secondary btn-sm" style="padding: 4px 10px;">ยกเลิก</button>` : ''}
                ${currentUser.role === 'admin' ? `<button onclick="deleteLeaveRecord('${i.leaveId}')" class="btn btn-secondary btn-sm" style="padding: 4px 10px; background:#f43f5e;">ลบ</button>` : ''}
              </div>
            </td>
          </tr>
        `;
      });
    }
  } catch (err) {
    showError('ไม่สามารถดึงข้อมูลประวัติการลาได้: ' + err.message);
  }
}

// Cancel Leave Request (by User)
window.cancelLeave = (leaveId) => {
  Swal.fire({
    title: 'ต้องการยกเลิกใบลา?',
    text: "คำขอลาจะถูกยกเลิกการทำงาน",
    icon: 'warning',
    showCancelButton: true,
    confirmButtonColor: 'var(--secondary)',
    confirmButtonText: 'ยืนยันยกเลิก',
    cancelButtonText: 'ปิด'
  }).then(async (result) => {
    if (result.isConfirmed) {
      showLoading('กำลังดำเนินการยกเลิก...');
      try {
        const res = await fetch(`${API_BASE_URL}/api/leaves/cancel`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ leaveId, userId: currentUser.userId })
        });
        const r = await res.json();
        
        if (r.success) {
          Swal.fire('สำเร็จ', 'ยกเลิกใบลาเรียบร้อยแล้ว', 'success');
          loadHistory();
        } else {
          showError(r.message);
        }
      } catch (err) {
        showError(err.message);
      }
    }
  });
};

// Delete Leave Request (by Admin)
window.deleteLeaveRecord = (leaveId) => {
  Swal.fire({
    title: 'ต้องการลบประวัติต้นฉบับ?',
    text: "ประวัติการลานี้รวมถึงไฟล์แนบต่างๆ บนเซิร์ฟเวอร์จะถูกลบถาวร",
    icon: 'error',
    showCancelButton: true,
    confirmButtonColor: '#ef4444',
    confirmButtonText: 'ยืนยันลบข้อมูล',
    cancelButtonText: 'ปิด'
  }).then(async (result) => {
    if (result.isConfirmed) {
      showLoading('กำลังลบข้อมูล...');
      try {
        const res = await fetch(`${API_BASE_URL}/api/leaves/${leaveId}`, {
          method: 'DELETE'
        });
        const r = await res.json();
        if (r.success) {
          Swal.fire('สำเร็จ', 'ลบประวัติคำขอเรียบร้อยแล้ว', 'success');
          loadHistory();
        } else {
          showError(r.message);
        }
      } catch (err) {
        showError(err.message);
      }
    }
  });
};

// --- Admin Approval Page ---

async function loadApprovalPage() {
  if (!currentUser || currentUser.role !== 'admin') return;
  showLoading('กำลังโหลดรายการรออนุมัติ...');
  
  try {
    const res = await fetch(`${API_BASE_URL}/api/leaves/pending`);
    const d = await res.json();
    
    Swal.close();
    const tb = document.getElementById('approval-table-body');
    tb.innerHTML = '';
    
    if (!d || !d.length) {
      tb.innerHTML = `<tr><td colspan="5" class="text-center" style="color:var(--neutral-400); padding:24px;">ไม่มีรายการใบลาที่รอการอนุมัติในขณะนี้</td></tr>`;
    } else {
      d.forEach(l => {
        tb.innerHTML += `
          <tr>
            <td style="font-weight: 500;">${l.fullName}</td>
            <td>${l.position}</td>
            <td style="color:var(--primary); font-weight:600;">${l.leaveType}</td>
            <td>${formatDate(l.startDate)} - ${formatDate(l.endDate)} (รวม ${l.totalDays} วัน)</td>
            <td>
              <button onclick='openApprovalModal(${JSON.stringify(l)})' class="btn btn-primary btn-sm">📄 ตรวจสอบและอนุมัติ</button>
            </td>
          </tr>
        `;
      });
    }
  } catch (err) {
    showError('ไม่สามารถโหลดข้อมูลคำขออนุมัติได้: ' + err.message);
  }
}

window.openApprovalModal = (l) => {
  const frontendUrl = getCleanFrontendUrl();

  Swal.fire({
    title: 'พิจารณาคำขอลา',
    html: `
      <div style="text-align: left; background:var(--neutral-50); padding:16px; border-radius:12px; margin-bottom:16px; font-size:14px; border:1px solid var(--neutral-200);">
        <p style="margin-bottom:6px;"><strong>ผู้ขอลา:</strong> ${l.fullName}</p>
        <p style="margin-bottom:6px;"><strong>ประเภทการลา:</strong> ${l.leaveType}</p>
        <p style="margin-bottom:6px;"><strong>เหตุผลการลา:</strong> ${l.reason}</p>
        <p style="margin-bottom:6px;"><strong>ผู้สอนแทน:</strong> ${l.teacherName} (วิชา: ${l.subject})</p>
        <p><strong>ที่อยู่ติดต่อ:</strong> ${l.contactAddress} (โทร: ${l.contactPhone})</p>
      </div>
      
      <div style="text-align: left; display:flex; flex-direction:column; gap:12px;">
        <div>
          <label class="form-label">คำสั่ง / ความเห็น</label>
          <select id="swal-status" class="form-input">
            <option value="อนุมัติ">✅ อนุมัติการลา</option>
            <option value="ไม่อนุมัติ">❌ ไม่อนุมัติการลา</option>
          </select>
        </div>
        
        <div id="swal-comment-div" style="display:none;">
          <label class="form-label">หมายเหตุ (กรณีไม่อนุมัติ)</label>
          <textarea id="swal-comment" class="form-input" placeholder="ระบุสาเหตุ..."></textarea>
        </div>
        
        <div>
          <label class="form-label">ลงนามลายมือชื่อผู้อนุมัติ</label>
          <div style="background:white; border:2px dashed var(--neutral-400); border-radius:12px; padding:10px; width:100%;">
            <canvas id="swal-admin-sig" class="signature-canvas" style="width:100%; height:120px;"></canvas>
            <div style="text-align:right; margin-top:8px;">
              <button type="button" id="swal-clear-sig" style="font-size:12px; color:var(--secondary); font-weight:bold; border:none; background:none; cursor:pointer;">ล้างลายเซ็น</button>
            </div>
          </div>
        </div>
      </div>
    `,
    showCancelButton: true,
    confirmButtonText: 'บันทึกคำสั่ง',
    cancelButtonText: 'ปิดหน้าต่าง',
    didOpen: () => {
      const c = document.getElementById('swal-admin-sig');
      c.width = c.parentElement.offsetWidth - 20;
      c.height = 120;
      adminSignaturePad = new SignaturePad(c, { backgroundColor: 'rgb(255, 255, 255)' });
      
      document.getElementById('swal-clear-sig').onclick = () => adminSignaturePad.clear();
      
      document.getElementById('swal-status').onchange = (e) => {
        const commentDiv = document.getElementById('swal-comment-div');
        if (e.target.value === 'ไม่อนุมัติ') {
          commentDiv.style.display = 'block';
        } else {
          commentDiv.style.display = 'none';
        }
      };
    },
    preConfirm: () => {
      const status = document.getElementById('swal-status').value;
      const comment = document.getElementById('swal-comment').value;
      
      if (status === 'ไม่อนุมัติ' && !comment.trim()) {
        Swal.showValidationMessage('กรุณาระบุหมายเหตุการไม่อนุมัติ');
      }
      
      if (adminSignaturePad.isEmpty()) {
        Swal.showValidationMessage('กรุณาเซ็นชื่อรับรอง');
      }
      
      return {
        leaveId: l.leaveId,
        status,
        comment,
        adminSignature: adminSignaturePad.toDataURL(),
        adminUser: currentUser,
        frontendUrl: frontendUrl
      };
    }
  }).then(async (result) => {
    if (result.isConfirmed) {
      showLoading('กำลังบันทึกคำสั่งอนุมัติและแจ้งเตือนผู้ลา...');
      try {
        const res = await fetch(`${API_BASE_URL}/api/leaves/approve`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(result.value)
        });
        const r = await res.json();
        
        if (r.success) {
          Swal.fire({
            icon: 'success',
            title: 'ดำเนินการอนุมัติสำเร็จ',
            text: `ส่งผลพิจารณาทาง LINE ไปยังผู้ลาเรียบร้อยแล้ว`,
            confirmButtonText: 'ตกลง'
          });
          loadApprovalPage();
        } else {
          showError(r.message);
        }
      } catch (err) {
        showError(err.message);
      }
    }
  });
};

// --- Report Page ---

// Helper: Populate Fiscal Year dropdown on Report Page
function populateReportFiscalYearDropdown() {
  const select = document.getElementById('report-fiscal-year-select');
  if (!select) return;

  const currentVal = select.value;
  select.innerHTML = '';

  let years = [];
  if (settings && settings.fiscal_years) {
    years = settings.fiscal_years.split(',').map(y => y.trim()).filter(Boolean);
  }

  const today = new Date();
  const tYear = today.getFullYear();
  const tMonth = today.getMonth() + 1;
  let currentFY = tYear + 543;
  if (tMonth >= 10) {
    currentFY += 1;
  }
  const currentFYStr = String(currentFY);

  if (years.length === 0) {
    years = [currentFYStr, String(currentFY - 1), String(currentFY - 2)];
  } else if (!years.includes(currentFYStr)) {
    years.unshift(currentFYStr);
  }

  years.sort((a, b) => parseInt(b) - parseInt(a));

  // Option 1: Custom date range option
  const optCustom = document.createElement('option');
  optCustom.value = 'custom';
  optCustom.textContent = '✏️ กำหนดช่วงวันที่เอง (ระบุวัน)';
  select.appendChild(optCustom);

  // Fiscal years options
  years.forEach(yr => {
    const opt = document.createElement('option');
    opt.value = yr;
    const startBE = parseInt(yr) - 1;
    opt.textContent = `📅 ปีงบประมาณ ${yr} (1 ต.ค. ${startBE} - 30 ก.ย. ${yr})`;
    select.appendChild(opt);
  });

  // Default selection
  let selectedYear = '';
  if (currentVal && (years.includes(currentVal) || currentVal === 'custom')) {
    selectedYear = currentVal;
  } else if (settings && settings.default_fiscal_year && years.includes(settings.default_fiscal_year)) {
    selectedYear = settings.default_fiscal_year;
  } else {
    selectedYear = years[0];
  }
  select.value = selectedYear;

  // Apply dates if a fiscal year is selected
  if (selectedYear !== 'custom') {
    applyFiscalYearDates(selectedYear);
  }
}

// Helper: Apply fiscal year start/end dates to inputs
function applyFiscalYearDates(fy) {
  if (!fy || fy === 'custom') return;
  const targetBE = parseInt(fy);
  if (isNaN(targetBE)) return;
  const startAD = `${targetBE - 544}-10-01`;
  const endAD = `${targetBE - 543}-09-30`;
  const sInput = document.getElementById('print-start-date');
  const eInput = document.getElementById('print-end-date');
  if (sInput) sInput.value = startAD;
  if (eInput) eInput.value = endAD;
}

// Handler when user changes fiscal year select
window.onReportFiscalYearChange = async function() {
  const select = document.getElementById('report-fiscal-year-select');
  if (!select) return;
  const val = select.value;
  if (val !== 'custom') {
    applyFiscalYearDates(val);
  }
  await loadReportTableData();
};

// Handler when user manually modifies start or end date
window.onReportCustomDateChange = async function() {
  const select = document.getElementById('report-fiscal-year-select');
  if (select) {
    select.value = 'custom';
  }
  await loadReportTableData();
};

// Load Report Page main entry point
async function loadReportPage() {
  if (!currentUser) return;
  populateReportFiscalYearDropdown();
  await loadReportTableData();
}

// Load Report table data based on current date range / fiscal year
async function loadReportTableData() {
  const s = document.getElementById('print-start-date') ? document.getElementById('print-start-date').value : '';
  const e = document.getElementById('print-end-date') ? document.getElementById('print-end-date').value : '';
  const tb = document.getElementById('report-table-body');
  if (!tb) return;

  tb.innerHTML = '<tr><td colspan="6" class="text-center" style="color:var(--neutral-400); padding:24px;">⏳ กำลังโหลดข้อมูล...</td></tr>';

  try {
    let url = `${API_BASE_URL}/api/reports/all`;
    const params = [];
    if (s) params.push(`startDate=${encodeURIComponent(s)}`);
    if (e) params.push(`endDate=${encodeURIComponent(e)}`);
    if (params.length) url += `?${params.join('&')}`;

    const res = await fetch(url);
    const data = await res.json();
    tb.innerHTML = '';

    if (!data || !data.length) {
      tb.innerHTML = '<tr><td colspan="6" class="text-center" style="color:var(--neutral-400); padding:24px;">ไม่พบข้อมูลประวัติคำขอลาในช่วงเวลาที่เลือก</td></tr>';
      return;
    }

    data.forEach(l => {
      tb.innerHTML += `
        <tr>
          <td style="font-weight: 500;">${l.fullName}</td>
          <td>${l.leaveType}</td>
          <td>${formatDate(l.startDate)} - ${formatDate(l.endDate)}</td>
          <td style="text-align: center; font-weight: bold;">${l.totalDays}</td>
          <td>${renderBadge(l.status)}</td>
          <td>
            ${l.pdfUrl ? `<a href="${l.pdfUrl}" target="_blank" style="color:var(--primary); font-weight:600;">พิมพ์ใบลา</a>` : '-'}
          </td>
        </tr>
      `;
    });
  } catch (err) {
    tb.innerHTML = `<tr><td colspan="6" class="text-center" style="color:var(--danger); padding:24px;">เกิดข้อผิดพลาดในการโหลดข้อมูล: ${err.message}</td></tr>`;
  }
}

// Export excel report
async function handleExportExcel() {
  const s = document.getElementById('print-start-date') ? document.getElementById('print-start-date').value : '';
  const e = document.getElementById('print-end-date') ? document.getElementById('print-end-date').value : '';
  const fySelect = document.getElementById('report-fiscal-year-select');
  const fyVal = fySelect && fySelect.value !== 'custom' ? `_ปีงบประมาณ_${fySelect.value}` : '';

  showLoading('กำลังดึงข้อมูลเพื่อส่งออกไฟล์ Excel...');
  try {
    let url = `${API_BASE_URL}/api/reports/all`;
    const params = [];
    if (s) params.push(`startDate=${encodeURIComponent(s)}`);
    if (e) params.push(`endDate=${encodeURIComponent(e)}`);
    if (params.length) url += `?${params.join('&')}`;

    const res = await fetch(url);
    const data = await res.json();
    
    Swal.close();
    
    if (data && data.length) {
      const formatted = data.map((item, index) => ({
        "ลำดับ": index + 1,
        "ชื่อ-นามสกุล": item.fullName,
        "ตำแหน่ง": item.position,
        "วันที่ยื่นใบลา": formatDate(item.requestDate),
        "ประเภทการลา": item.leaveType,
        "วันเริ่มลา": formatDate(item.startDate),
        "วันสิ้นสุดลา": formatDate(item.endDate),
        "รวมจำนวน (วัน)": item.totalDays,
        "สถานะ": item.status,
        "ลิงก์เอกสารพิมพ์": item.pdfUrl || ''
      }));
      
      const ws = XLSX.utils.json_to_sheet(formatted);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "ประวัติการลา");
      
      const max_len = formatted.reduce((acc, row) => {
        Object.keys(row).forEach((k, i) => {
          const w = String(row[k]).length;
          acc[i] = Math.max(acc[i] || 0, w);
        });
        return acc;
      }, []);
      ws['!cols'] = max_len.map(w => ({ w: Math.min(w + 3, 30) }));

      XLSX.writeFile(wb, `รายงานสรุปการลา${fyVal}_${new Date().toISOString().split('T')[0]}.xlsx`);
    } else {
      showError('ไม่พบข้อมูลสำหรับจัดทำรายงาน Excel ในช่วงเวลาที่เลือก');
    }
  } catch (err) {
    showError(err.message);
  }
}

// Print Summary Report Modal
async function handlePrintReport() {
  const s = document.getElementById('print-start-date').value;
  const e = document.getElementById('print-end-date').value;
  const fySelect = document.getElementById('report-fiscal-year-select');
  const fy = fySelect && fySelect.value !== 'custom' ? fySelect.value : null;

  showLoading('กำลังคำนวณสรุป...');
  try {
    const res = await fetch(`${API_BASE_URL}/api/reports/summary`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ startDate: s, endDate: e, fiscalYear: fy })
    });
    const data = await res.json();
    
    Swal.close();
    
    if (!data || !data.length) {
      return showError('ไม่พบข้อมูลการลาในช่วงเวลาที่เลือก');
    }
    
    // Prepare HTML content for printing
    let html = `
      <html>
      <head>
        <title>รายงานสรุปสถิติการลาบุคคล</title>
        <style>
          body { font-family: 'Sarabun', sans-serif; padding: 20px; color: #1e293b; }
          h2 { text-align: center; margin-bottom: 5px; font-size: 20px; font-weight: 700; }
          .sub { text-align: center; margin-bottom: 25px; font-size: 14px; color: #475569; line-height: 1.6; }
          table { width: 100%; border-collapse: collapse; margin-top: 15px; }
          th, td { border: 1px solid #94a3b8; padding: 8px 12px; text-align: left; }
          th { background-color: #f1f5f9; font-weight: bold; color: #0f172a; }
          .text-center { text-align: center; }
          .text-right { text-align: right; }
          @media print {
            body { padding: 0; }
            th { background-color: #f1f5f9 !important; -webkit-print-color-adjust: exact; }
          }
        </style>
      </head>
      <body>
        <h2>รายงานสรุปสถิติการอนุมัติการลา (รายบุคคล)</h2>
        <div class="sub">
          วิทยาลัยสารพัดช่างน่าน <br>
          ${fy ? `<b style="font-size:15px; color:#0f172a;">ประจำปีงบประมาณ พ.ศ. ${fy}</b><br>` : ''}
          ${s ? `ตั้งแต่วันที่ ${formatDateThai(s)}` : ''} ${e ? `ถึงวันที่ ${formatDateThai(e)}` : ''} 
          <br><span style="font-size:12px; color:#64748b;">(เฉพาะรายการที่ได้รับการอนุมัติ)</span>
        </div>
        <table>
          <thead>
            <tr>
              <th class="text-center" style="width: 50px;">ที่</th>
              <th>ชื่อ-นามสกุล</th>
              <th>ตำแหน่ง</th>
              <th class="text-center" style="width: 110px;">จำนวนครั้งลา</th>
              <th class="text-center" style="width: 120px;">รวมจำนวน (วัน)</th>
            </tr>
          </thead>
          <tbody>
    `;
    
    data.forEach((item, index) => {
      html += `
        <tr>
          <td class="text-center">${index + 1}</td>
          <td style="font-weight: 600;">${item.fullName}</td>
          <td>${item.position || '-'}</td>
          <td class="text-center">${item.totalLeaves}</td>
          <td class="text-center" style="font-weight: bold;">${item.totalDays}</td>
        </tr>
      `;
    });
    
    html += `
          </tbody>
        </table>
        <div style="margin-top:35px; text-align:right; font-size:12px; color:#64748b;">
          พิมพ์รายงานเมื่อวันที่: ${new Date().toLocaleString('th-TH')}
        </div>
      </body>
      </html>
    `;
    
    const win = window.open('', '_blank');
    win.document.write(html);
    win.document.close();
    
    // Print window
    setTimeout(() => {
      win.print();
    }, 500);
    
  } catch (err) {
    showError(err.message);
  }
}

// --- User Management ---

async function loadUserManagementPage() {
  if (!currentUser || currentUser.role !== 'admin') return;
  showLoading('กำลังโหลดรายชื่อผู้ใช้งาน...');
  
  try {
    const res = await fetch(`${API_BASE_URL}/api/users`);
    const users = await res.json();
    
    Swal.close();
    const tb = document.getElementById('users-table-body');
    tb.innerHTML = '';
    
    users.forEach(x => {
      tb.innerHTML += `
        <tr>
          <td style="font-weight: 600; font-size: 0.825rem; white-space: nowrap;">${x.fullName}</td>
          <td style="font-size: 0.825rem; white-space: nowrap;">${x.username}</td>
          <td style="font-size: 0.825rem; white-space: nowrap;">
            ${x.email ? `<span style="color:#0284c7; font-weight:600; display:inline-flex; align-items:center; gap:4px;">📧 ${x.email}</span>` : `<span style="color:#94a3b8; font-size:11px; font-style:italic;">⚪ ยังไม่มีอีเมล</span>`}
          </td>
          <td>
            ${x.lineUserId ? `
              <span class="badge" style="background: #e6fdf0; color: #15803d; border-color: #bbf7d0; font-weight: 600; display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; font-size: 11px; padding: 3px 6px;">
                🟢 เชื่อมต่อแล้ว
              </span>
            ` : `
              <span class="badge" style="background: #f8fafc; color: #64748b; border-color: #e2e8f0; font-weight: 500; display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; font-size: 11px; padding: 3px 6px;">
                ⚪ ยังไม่เชื่อมต่อ
              </span>
            `}
          </td>
          <td>
            <div style="display:flex; gap:8px; align-items:center;">
              ${x.status === 'pending' ? `<button onclick="approveUser('${x.userId}')" class="btn btn-primary btn-sm" style="padding:4px 8px; font-size: 11px; background:#10b981; box-shadow:none;">อนุมัติ</button>` : ''}
              <button onclick="adminApplyLeaveForUser('${x.userId}')" class="btn btn-sm" style="padding:4px 8px; font-size: 11px; background:#e0f2fe; color:#0369a1; border:1px solid #bae6fd; font-weight:600; white-space:nowrap;" title="ยื่นใบลาแทนบุคลากรท่านนี้">✍️ ยื่นลาแทน</button>
              <button onclick='editUser(${JSON.stringify(x)})' class="btn btn-outline btn-sm" style="padding:4px 8px; font-size: 11px;">แก้ไข</button>
              <button onclick="deleteUser('${x.userId}')" class="btn btn-secondary btn-sm" style="padding:4px 8px; font-size: 11px; background:#f43f5e; box-shadow:none;">ลบ</button>
            </div>
          </td>
        </tr>
      `;
    });
  } catch (err) {
    showError('ไม่สามารถโหลดรายชื่อบุคลากรได้: ' + err.message);
  }
}

// Approve User Registration
window.approveUser = async (userId) => {
  showLoading('กำลังบันทึกอนุมัติบัญชี...');
  try {
    const res = await fetch(`${API_BASE_URL}/api/users/approve/${userId}`, { method: 'POST' });
    const r = await res.json();
    if (r.success) {
      Swal.fire('สำเร็จ', 'อนุมัติการใช้งานบัญชีเรียบร้อย', 'success');
      loadUserManagementPage();
    } else {
      showError(r.message);
    }
  } catch (err) {
    showError(err.message);
  }
};

// Delete User Account
window.deleteUser = (userId) => {
  Swal.fire({
    title: 'ต้องการลบบัญชีบุคลากร?',
    text: "บัญชีและประวัติการลากรอกข้อมูลทั้งหมดของบัญชีนี้จะถูกลบถาวร",
    icon: 'warning',
    showCancelButton: true,
    confirmButtonColor: '#ef4444',
    confirmButtonText: 'ยืนยันลบ',
    cancelButtonText: 'ปิด'
  }).then(async (result) => {
    if (result.isConfirmed) {
      showLoading('กำลังลบบัญชี...');
      try {
        const res = await fetch(`${API_BASE_URL}/api/users/${userId}`, { method: 'DELETE' });
        const r = await res.json();
        if (r.success) {
          Swal.fire('สำเร็จ', 'ลบบัญชีผู้ใช้เรียบร้อยแล้ว', 'success');
          loadUserManagementPage();
        } else {
          showError(r.message);
        }
      } catch (err) {
        showError(err.message);
      }
    }
  });
};

// Edit User Account Details
window.editUser = (u) => {
  Swal.fire({
    title: 'แก้ไขข้อมูลผู้ใช้',
    html: `
      <!-- Dummy fields to prevent browser autofill -->
      <input type="text" style="display:none;" name="dummy-username" autocomplete="username">
      <input type="password" style="display:none;" name="dummy-password" autocomplete="new-password">

      <div style="text-align: left; display:flex; flex-direction:column; gap:12px;">
        <div>
          <label class="form-label">ชื่อ-นามสกุล (ระบุคำนำหน้าด้วย เช่น นาย / นาง / นางสาว)</label>
          <input id="edit-fn" class="form-input" value="${u.fullName}" autocomplete="off">
        </div>
        <div>
          <label class="form-label">ตำแหน่ง</label>
          <input id="edit-pos" class="form-input" value="${u.position}" autocomplete="off">
        </div>
        <div>
          <label class="form-label">อีเมลองค์กร (@npc.ac.th)</label>
          <input id="edit-email" type="email" class="form-input" value="${u.email || ''}" placeholder="เช่น somchai@npc.ac.th" autocomplete="off">
        </div>
        <div>
          <label class="form-label">ประเภทบุคลากร</label>
          <select id="edit-type" class="form-input">
            <option value="" ${!u.staffType ? 'selected' : ''}>-- ไม่ระบุ --</option>
            <option value="ข้าราชการ" ${u.staffType === 'ข้าราชการ' ? 'selected' : ''}>ข้าราชการ</option>
            <option value="พนักงานราชการ" ${u.staffType === 'พนักงานราชการ' ? 'selected' : ''}>พนักงานราชการ</option>
            <option value="ครูพิเศษสอนรายเดือน" ${u.staffType === 'ครูพิเศษสอนรายเดือน' ? 'selected' : ''}>ครูพิเศษสอนรายเดือน</option>
            <option value="ครูพิเศษสอนรายชั่วโมง" ${u.staffType === 'ครูพิเศษสอนรายชั่วโมง' ? 'selected' : ''}>ครูพิเศษสอนรายชั่วโมง</option>
            <option value="ลูกจ้างชั่วคราว" ${u.staffType === 'ลูกจ้างชั่วคราว' ? 'selected' : ''}>ลูกจ้างชั่วคราว</option>
            <option value="จ้างเหมาบริการ" ${u.staffType === 'จ้างเหมาบริการ' ? 'selected' : ''}>จ้างเหมาบริการ</option>
          </select>
        </div>
        <div>
          <label class="form-label">สิทธิ์การเข้าถึง</label>
          <select id="edit-er" class="form-input">
            <option value="user" ${u.role === 'user' ? 'selected' : ''}>บุคลากร (User)</option>
            <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>ผู้ดูแลระบบ (Admin)</option>
          </select>
        </div>
        <div>
          <label class="form-label" style="display:flex; justify-content:space-between; align-items:center;">
            <span>LINE User ID</span>
            <a href="https://line.me/R/ti/p/@943jvlmv" target="_blank" style="background:#06c755; color:white; padding:4px 10px; font-size:11px; border-radius:6px; font-weight:bold; text-decoration:none; display:inline-flex; align-items:center; gap:4px;">💬 แชทบอตขอ ID</a>
          </label>
          <input id="edit-lid" class="form-input" value="${u.lineUserId || ''}" placeholder="ระบุ LINE User ID (เริ่มต้นด้วย U...)" autocomplete="off">
          <p style="font-size:10px; color:var(--text-muted); margin-top:4px;">*พิมพ์ "ขอ ID" ในห้องแชทเพื่อขอรหัสจากบอต</p>
        </div>
        <div>
          <label class="form-label">รหัสผ่านใหม่ (ปล่อยว่างหากไม่ต้องการเปลี่ยน)</label>
          <input id="edit-eps" type="password" class="form-input" placeholder="กรอกรหัสผ่านใหม่" autocomplete="new-password">
        </div>
      </div>
    `,
    showCancelButton: true,
    confirmButtonText: 'บันทึก',
    cancelButtonText: 'ยกเลิก',
    preConfirm: () => {
      return {
        fullName: document.getElementById('edit-fn').value,
        position: document.getElementById('edit-pos').value,
        email: document.getElementById('edit-email').value.trim() || null,
        staffType: document.getElementById('edit-type').value || null,
        role: document.getElementById('edit-er').value,
        lineUserId: document.getElementById('edit-lid').value.trim() || null,
        password: document.getElementById('edit-eps').value
      };
    }
  }).then(async (result) => {
    if (result.isConfirmed) {
      showLoading('กำลังบันทึกข้อมูล...');
      try {
        const res = await fetch(`${API_BASE_URL}/api/users/${u.userId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(result.value)
        });
        const r = await res.json();
        
        if (r.success) {
          Swal.fire('สำเร็จ', 'อัปเดตข้อมูลผู้ใช้งานเรียบร้อยแล้ว', 'success');
          loadUserManagementPage();
        } else {
          showError(r.message);
        }
      } catch (err) {
        showError(err.message);
      }
    }
  });
};

// Show modal to add new user manually
window.showAddUserModal = () => {
  Swal.fire({
    title: 'เพิ่มผู้ใช้งานใหม่',
    html: `
      <!-- Dummy fields to prevent browser autofill -->
      <input type="text" style="display:none;" name="dummy-username" autocomplete="username">
      <input type="password" style="display:none;" name="dummy-password" autocomplete="new-password">

      <div style="text-align: left; display:flex; flex-direction:column; gap:12px;">
        <div>
          <label class="form-label">ชื่อ-นามสกุล <span style="color:var(--danger)">*</span></label>
          <input id="add-fn" class="form-input" placeholder="เช่น นายสมชาย ใจดี" autocomplete="off">
        </div>
        <div>
          <label class="form-label">ตำแหน่ง <span style="color:var(--danger)">*</span></label>
          <input id="add-pos" class="form-input" placeholder="เช่น ครูวิทยฐานะชำนาญการ" autocomplete="off">
        </div>
        <div>
          <label class="form-label">อีเมลองค์กร (@npc.ac.th)</label>
          <input id="add-email" type="email" class="form-input" placeholder="เช่น somchai@npc.ac.th" autocomplete="off">
        </div>
        <div>
          <label class="form-label">ประเภทบุคลากร</label>
          <select id="add-type" class="form-input">
            <option value="ข้าราชการ" selected>ข้าราชการ</option>
            <option value="พนักงานราชการ">พนักงานราชการ</option>
            <option value="ครูพิเศษสอนรายเดือน">ครูพิเศษสอนรายเดือน</option>
            <option value="ครูพิเศษสอนรายชั่วโมง">ครูพิเศษสอนรายชั่วโมง</option>
            <option value="ลูกจ้างชั่วคราว">ลูกจ้างชั่วคราว</option>
            <option value="จ้างเหมาบริการ">จ้างเหมาบริการ</option>
          </select>
        </div>
        <div>
          <label class="form-label">สิทธิ์การเข้าถึง</label>
          <select id="add-er" class="form-input">
            <option value="user" selected>บุคลากร (User)</option>
            <option value="admin">ผู้ดูแลระบบ (Admin)</option>
          </select>
        </div>
        <div>
          <label class="form-label">สถานะบัญชี</label>
          <select id="add-status" class="form-input">
            <option value="approved" selected>อนุมัติแล้ว (Approved)</option>
            <option value="pending">รออนุมัติ (Pending)</option>
          </select>
        </div>
        <div>
          <label class="form-label">ชื่อผู้ใช้ (ภาษาอังกฤษ) <span style="color:var(--danger)">*</span></label>
          <input id="add-ru" class="form-input" placeholder="Username สำหรับเข้าสู่ระบบ" autocomplete="off">
        </div>
        <div>
          <label class="form-label">รหัสผ่าน <span style="color:var(--danger)">*</span></label>
          <input id="add-rp" type="password" class="form-input" placeholder="Password สำหรับเข้าใช้งาน" autocomplete="new-password">
        </div>
        <div>
          <label class="form-label" style="display:flex; justify-content:space-between; align-items:center;">
            <span>LINE User ID</span>
            <a href="https://line.me/R/ti/p/@943jvlmv" target="_blank" style="background:#06c755; color:white; padding:4px 10px; font-size:11px; border-radius:6px; font-weight:bold; text-decoration:none; display:inline-flex; align-items:center; gap:4px;">💬 แชทบอตขอ ID</a>
          </label>
          <input id="add-lid" class="form-input" placeholder="ระบุ LINE User ID (เริ่มต้นด้วย U...)" autocomplete="off">
          <p style="font-size:10px; color:var(--text-muted); margin-top:4px;">*พิมพ์ "ขอ ID" ในห้องแชทเพื่อขอรหัสจากบอต</p>
        </div>
      </div>
    `,
    showCancelButton: true,
    confirmButtonText: 'บันทึก',
    cancelButtonText: 'ยกเลิก',
    preConfirm: () => {
      const fn = document.getElementById('add-fn').value;
      const pos = document.getElementById('add-pos').value;
      const type = document.getElementById('add-type').value;
      const role = document.getElementById('add-er').value;
      const status = document.getElementById('add-status').value;
      const ru = document.getElementById('add-ru').value;
      const rp = document.getElementById('add-rp').value;
      const lid = document.getElementById('add-lid').value.trim();

      if (!fn || !pos || !ru || !rp) {
        Swal.showValidationMessage('กรุณากรอกข้อมูลหลักที่จำเป็น (*) ให้ครบถ้วน');
        return false;
      }
      return {
        fullName: fn,
        position: pos,
        staffType: type || null,
        role: role,
        status: status,
        username: ru,
        password: rp,
        lineUserId: lid || null
      };
    }
  }).then(async (result) => {
    if (result.isConfirmed) {
      showLoading('กำลังบันทึกข้อมูลผู้ใช้งานใหม่...');
      try {
        const res = await fetch(`${API_BASE_URL}/api/users`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(result.value)
        });
        const r = await res.json();
        
        if (r.success) {
          Swal.fire('สำเร็จ', 'เพิ่มผู้ใช้งานใหม่เรียบร้อยแล้ว', 'success');
          loadUserManagementPage();
        } else {
          showError(r.message);
        }
      } catch (err) {
        showError(err.message);
      }
    }
  });
};

// Import Users from Excel
function handleImportExcel(e) {
  const file = e.target.files[0];
  if (!file) return;
  
  showLoading('กำลังอ่านไฟล์ Excel...');
  const reader = new FileReader();
  reader.onload = async (evt) => {
    try {
      const data = new Uint8Array(evt.target.result);
      const workbook = XLSX.read(data, { type: 'array' });
      const sheetName = workbook.SheetNames[0];
      const json = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName]);
      
      showLoading('กำลังนำเข้าข้อมูลสมาชิก...');
      const res = await fetch(`${API_BASE_URL}/api/users/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(json)
      });
      const result = await res.json();
      
      if (result.success) {
        Swal.fire('นำเข้าสำเร็จ', result.message, 'success');
        loadUserManagementPage();
      } else {
        showError(result.message);
      }
    } catch (err) {
      showError('ไม่สามารถอ่านไฟล์ได้: ' + err.message);
    }
  };
  reader.readAsArrayBuffer(file);
}

// --- Utils ---

function showLoading(msg) {
  Swal.fire({
    title: msg,
    didOpen: () => {
      Swal.showLoading();
    },
    allowOutsideClick: false,
    showConfirmButton: false,
    customClass: {
      popup: 'rounded-2xl'
    }
  });
}

function showError(msg) {
  return Swal.fire({
    title: 'เกิดข้อผิดพลาด',
    text: typeof msg === 'object' ? JSON.stringify(msg) : msg,
    icon: 'error',
    confirmButtonText: 'ตกลง',
    confirmButtonColor: 'var(--primary)'
  });
}

function formatDate(dateValue, longFormat = false) {
  if (!dateValue) return '-';
  try {
    const d = new Date(dateValue);
    if (isNaN(d.getTime())) return dateValue;
    return d.toLocaleDateString('th-TH', {
      year: 'numeric',
      month: longFormat ? 'long' : 'short',
      day: 'numeric'
    });
  } catch (e) {
    return dateValue;
  }
}

function formatDateThai(dateValue) {
  return formatDate(dateValue, true);
}

function renderBadge(status, isUserStatus = false) {
  let className = 'badge-pending';
  let label = status || '-';

  if (isUserStatus) {
    if (status === 'approved') {
      className = 'badge-approved';
      label = 'อนุมัติแล้ว';
    } else if (status === 'pending') {
      className = 'badge-pending';
      label = 'รออนุมัติ';
    }
  } else {
    if (status === 'อนุมัติ') {
      className = 'badge-approved';
    } else if (status === 'รับทราบ') {
      className = 'badge-acknowledged';
    } else if (status === 'รอการอนุมัติ') {
      className = 'badge-pending';
    } else if (status === 'ไม่อนุมัติ') {
      className = 'badge-rejected';
    } else if (status === 'ส่งกลับแก้ไข') {
      className = 'badge-returned';
    } else if (status === 'ยกเลิกโดยผู้ใช้') {
      className = 'badge-cancelled';
    }
  }

  return `<span class="badge ${className}">${label}</span>`;
}

// Switch Dashboard Tab controller
window.switchDashboardTab = function(tabName) {
  const tabs = ['leave', 'travel', 'activity', 'attendance'];
  tabs.forEach(t => {
    const btn = document.getElementById(`dash-tab-${t}`);
    const block = document.getElementById(`dash-content-${t}`);
    if (btn) {
      if (t === tabName) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    }
    if (block) {
      if (t === tabName) {
        block.classList.remove('hidden');
      } else {
        block.classList.add('hidden');
      }
    }
  });

  if (currentDashboardData) {
    renderSpecificDashboardTab(tabName, currentDashboardData);
  }
};

// Render Specific Sub-Dashboard Content
function renderSpecificDashboardTab(tabName, d) {
  if (!d) return;

  const select = document.getElementById('dashboard-fiscal-year-select');
  const fiscalYear = select ? select.value : '';
  const yrDisplay = fiscalYear ? `ปีงบประมาณ ${fiscalYear}` : 'ปีงบประมาณปัจจุบัน';

  if (tabName === 'leave') {
    const totalLabel = document.getElementById('stat-total-label');
    const totalStaffEl = document.getElementById('stat-total-staff');
    const approvedEl = document.getElementById('stat-approved');
    const pendingEl = document.getElementById('stat-pending');
    const rejectedEl = document.getElementById('stat-rejected');

    if (currentUser && currentUser.role === 'admin') {
      if (totalLabel) totalLabel.textContent = 'บุคลากรทั้งหมด';
      if (totalStaffEl) totalStaffEl.textContent = d.stats.totalStaff;
      if (approvedEl) approvedEl.textContent = d.stats.approved;
      if (pendingEl) pendingEl.textContent = d.stats.pending;
      if (rejectedEl) rejectedEl.textContent = d.stats.rejected;
    } else {
      if (totalLabel) totalLabel.textContent = `วันลาสะสม${yrDisplay}`;
      if (totalStaffEl) totalStaffEl.textContent = formatDays(d.stats.totalStaff);
      if (approvedEl) approvedEl.textContent = formatDays(d.stats.approved);
      if (pendingEl) pendingEl.textContent = formatDays(d.stats.pending);
      if (rejectedEl) rejectedEl.textContent = formatDays(d.stats.rejected);
    }

    renderLeaveCharts(d.charts);
    renderDashboardDetailTable('leave');

  } else if (tabName === 'travel') {
    const travelLabel = document.getElementById('stat-travel-label');
    const travelsEl = document.getElementById('stat-travels');
    const loanEl = document.getElementById('stat-loan-total');
    const travelApprovedEl = document.getElementById('stat-travel-approved');
    const travelPendingEl = document.getElementById('stat-travel-pending');

    const tStats = d.travelStats || { approved: 0, pending: 0, rejected: 0 };

    if (currentUser && currentUser.role === 'admin') {
      if (travelLabel) travelLabel.textContent = 'ไปราชการทั้งหมด (ครั้ง)';
      if (travelsEl) travelsEl.textContent = d.stats.totalTravels;
      if (travelApprovedEl) travelApprovedEl.textContent = tStats.approved + ' ครั้ง';
      if (travelPendingEl) travelPendingEl.textContent = tStats.pending + ' ครั้ง';
    } else {
      if (travelLabel) travelLabel.textContent = 'เดินทางไปราชการ (วัน)';
      if (travelsEl) travelsEl.textContent = formatDays(d.stats.totalTravels);
      if (travelApprovedEl) travelApprovedEl.textContent = formatDays(tStats.approved);
      if (travelPendingEl) travelPendingEl.textContent = formatDays(tStats.pending);
    }

    if (loanEl) {
      const total = parseFloat(d.stats.totalLoanBudget) || 0;
      const cleared = parseFloat(d.stats.clearedLoanBudget) || 0;
      const pending = parseFloat(d.stats.pendingLoanBudget) || 0;
      loanEl.innerHTML = `<span style="font-size:0.95rem;">${total.toLocaleString('th-TH')} บาท</span><br><small style="font-size:0.7rem;color:#0d9488;font-weight:500;">เคลียร์แล้ว ${cleared.toLocaleString('th-TH')} บาท</small><br><small style="font-size:0.7rem;color:#f59e0b;font-weight:500;">ค้างเคลียร์ ${pending.toLocaleString('th-TH')} บาท</small>`;
    }

    renderTravelCharts(d.charts);
    renderDashboardDetailTable('travel');

  } else if (tabName === 'activity') {
    const actStats = d.activityStats || { total: 0, registered: 0, thisMonth: 0 };
    
    const actTotalEl = document.getElementById('stat-act-total');
    const actRegLabel = document.getElementById('stat-act-registered-label');
    const actRegEl = document.getElementById('stat-act-registered');
    const actThisMonthEl = document.getElementById('stat-act-this-month');

    if (actTotalEl) actTotalEl.textContent = actStats.total + ' กิจกรรม';
    if (actRegLabel) {
      actRegLabel.textContent = (currentUser && currentUser.role === 'admin') ? 'จำนวนผู้ร่วมกิจกรรมสะสม' : 'จำนวนกิจกรรมที่เข้าร่วม';
    }
    if (actRegEl) actRegEl.textContent = actStats.registered + ' คน-ครั้ง';
    if (actThisMonthEl) actThisMonthEl.textContent = actStats.thisMonth + ' กิจกรรม';

    renderActivityCharts(d.charts);
    renderDashboardDetailTable('activity');
    fetchAndRenderAprDashboard();

  } else if (tabName === 'attendance') {
    const attStats = d.attendanceStats || { present: 0, late: 0, absent: 0, unknown: 0 };

    const attPresentEl = document.getElementById('stat-att-present');
    const attLateEl = document.getElementById('stat-att-late');
    const attAbsentEl = document.getElementById('stat-att-absent');
    const attUnknownEl = document.getElementById('stat-att-unknown');

    const attPresentLabel = document.getElementById('stat-att-present-label');
    if (currentUser && currentUser.role === 'admin') {
      if (attPresentLabel) attPresentLabel.textContent = 'จำนวนบุคลากรทั้งหมด';
      if (attPresentEl) attPresentEl.textContent = d.stats.totalStaff + ' คน';
    } else {
      if (attPresentLabel) attPresentLabel.textContent = 'มาปฏิบัติงานปกติ (ครั้ง)';
      if (attPresentEl) attPresentEl.textContent = attStats.present + ' ครั้ง';
    }
    if (attLateEl) attLateEl.textContent = attStats.late + ' ครั้ง';
    if (attAbsentEl) attAbsentEl.textContent = attStats.absent + ' ครั้ง';
    if (attUnknownEl) attUnknownEl.textContent = attStats.unknown + ' ครั้ง';

    renderAttendanceCharts(d.charts);
    renderDashboardDetailTable('attendance');
  }
}

window.renderDashboardDetailTable = (tabName) => {
  const d = currentDashboardData;
  if (!d) return;
  const q = (document.getElementById(`dash-search-${tabName}`)?.value || '').trim().toLowerCase();

  if (tabName === 'leave') {
    const tbody = document.getElementById('dash-detail-leave-body');
    if (!tbody) return;
    const rows = (d.recentLeaves || []).filter(r =>
      !q || `${r.fullName} ${r.leaveType} ${r.status}`.toLowerCase().includes(q)
    );
    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" class="text-center" style="padding:16px; color:var(--neutral-400);">ไม่พบข้อมูลการลาในช่วงปีงบประมาณนี้</td></tr>';
      return;
    }
    tbody.innerHTML = rows.map(r => {
      const badgeCls = r.status === 'อนุมัติ' ? 'badge-approved' : (r.status === 'ไม่อนุมัติ' ? 'badge-rejected' : 'badge-pending');
      const printLink = r.leaveId
        ? `<button type="button" class="btn btn-outline btn-xs" onclick="window.open('print_template.html?leaveId=${encodeURIComponent(r.leaveId)}','_blank')" style="padding:3px 8px; font-size:0.75rem;">🖨️ พิมพ์</button>`
        : '-';
      return `<tr>
        <td style="font-weight:600;">${escapeHtml(r.fullName || '-')}</td>
        <td>${escapeHtml(r.leaveType || '-')}</td>
        <td>${formatDate(r.startDate)} – ${formatDate(r.endDate)}</td>
        <td style="text-align:center;">${parseFloat(r.totalDays) || 0}</td>
        <td><span class="badge ${badgeCls}">${escapeHtml(r.status || '-')}</span></td>
        <td style="text-align:center;">${printLink}</td>
      </tr>`;
    }).join('');
  } else if (tabName === 'travel') {
    const tbody = document.getElementById('dash-detail-travel-body');
    if (!tbody) return;
    const rows = (d.recentTravels || []).filter(r =>
      !q || `${r.fullName} ${r.subject} ${r.destination} ${r.status}`.toLowerCase().includes(q)
    );
    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" class="text-center" style="padding:16px; color:var(--neutral-400);">ไม่พบข้อมูลการไปราชการในช่วงปีงบประมาณนี้</td></tr>';
      return;
    }
    const vLabel = (vt) => {
      const s = String(vt || '');
      if (s === 'gov+personal') return '🚌🚗 รถวิทยาลัย + ส่วนตัว';
      if (s === 'gov') return '🚌 รถวิทยาลัย';
      if (s === 'personal') return '🚗 รถส่วนตัว';
      return '🚆 รถโดยสาร/อื่นๆ';
    };
    tbody.innerHTML = rows.map(r => {
      const budget = parseFloat(r.budget) || 0;
      const cleared = parseFloat(r.clearedSpent) || 0;
      const hasClear = parseInt(r.clearanceCount, 10) > 0 && r.status !== 'ส่งกลับแก้ไข';
      const budgetHtml = budget > 0
        ? `<strong>${budget.toLocaleString('th-TH')}</strong><br><small style="color:${hasClear ? '#0d9488' : '#d97706'};">${hasClear ? `เคลียร์แล้ว ${cleared.toLocaleString('th-TH')}` : 'ยังไม่เคลียร์'}</small>`
        : '<span style="color:#94a3b8;">ไม่เบิก/ไม่ยืม</span>';
      const badgeCls = r.status === 'อนุมัติ' ? 'badge-approved' : (r.status === 'ไม่อนุมัติ' ? 'badge-rejected' : 'badge-pending');
      const clearBtn = (budget > 0 && !hasClear && r.status !== 'ไม่อนุมัติ')
        ? `<button type="button" class="btn btn-primary btn-xs" onclick="goToTravelClearance('${escapeHtml(r.travelId)}', ${budget})" style="background:#0d9488; border-color:#0d9488; padding:3px 8px; font-size:0.75rem; white-space:nowrap;">💰 เคลียร์เงินยืม</button>`
        : '';
      return `<tr>
        <td style="font-weight:600;">${escapeHtml(r.fullName || '-')}</td>
        <td><div style="font-weight:600;">${escapeHtml(r.subject || '-')}</div><small style="color:#64748b;">📍 ${escapeHtml(r.destination || '-')}</small></td>
        <td>${formatDate(r.startDate)} – ${formatDate(r.endDate)} <small style="color:#64748b;">(${parseFloat(r.totalDays) || 0} วัน)</small></td>
        <td>${vLabel(r.vehicleType)}</td>
        <td style="text-align:right;">${budgetHtml}</td>
        <td><span class="badge ${badgeCls}">${escapeHtml(r.status || '-')}</span></td>
        <td style="text-align:center;"><div style="display:flex; gap:4px; justify-content:center; flex-wrap:wrap;">${clearBtn}<button type="button" class="btn btn-outline btn-xs" onclick="printTravelRequest('${escapeHtml(r.travelId)}')" style="padding:3px 8px; font-size:0.75rem;">🖨️ พิมพ์</button></div></td>
      </tr>`;
    }).join('');
  } else if (tabName === 'activity') {
    const tbody = document.getElementById('dash-detail-activity-body');
    if (!tbody) return;
    const rows = (d.recentActivities || []).filter(r =>
      !q || `${r.activityName} ${r.location}`.toLowerCase().includes(q)
    );
    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="4" class="text-center" style="padding:16px; color:var(--neutral-400);">ไม่พบข้อมูลกิจกรรมในช่วงปีงบประมาณนี้</td></tr>';
      return;
    }
    tbody.innerHTML = rows.map(r => `<tr>
      <td>${formatDate(r.activityDate)}</td>
      <td style="font-weight:600;">${escapeHtml(r.activityName || '-')}</td>
      <td>${escapeHtml(r.location || '-')}</td>
      <td style="text-align:center;"><span class="badge badge-approved">${parseInt(r.participantCount, 10) || 0} คน</span></td>
    </tr>`).join('');
  } else if (tabName === 'attendance') {
    const tbody = document.getElementById('dash-detail-attendance-body');
    if (!tbody) return;
    const rows = (d.recentAttendance || []).filter(r =>
      !q || `${r.fullName} ${r.position} ${r.status}`.toLowerCase().includes(q)
    );
    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" class="text-center" style="padding:16px; color:var(--neutral-400);">ไม่พบข้อมูลการเข้าปฏิบัติงานในช่วงปีงบประมาณนี้</td></tr>';
      return;
    }
    tbody.innerHTML = rows.map(r => {
      const badgeCls = r.status === 'มาปฏิบัติงาน' ? 'badge-approved' : (r.status === 'มาสาย' ? 'badge-pending' : 'badge-rejected');
      return `<tr>
        <td>${formatDate(r.attendanceDate)}</td>
        <td style="font-weight:600;">${escapeHtml(r.fullName || '-')}</td>
        <td>${escapeHtml(r.position || '-')}</td>
        <td><span class="badge ${badgeCls}">${escapeHtml(r.status || '-')}</span></td>
        <td>${escapeHtml(r.memoNo || '-')}</td>
      </tr>`;
    }).join('');
  }
};

// 1. Render Leave Charts
function renderLeaveCharts(c) {
  const typeCanvas = document.getElementById('leaveTypeChart');
  if (typeCanvas) {
    const ctx1 = typeCanvas.getContext('2d');
    if (leaveTypeChartInstance) leaveTypeChartInstance.destroy();
    
    leaveTypeChartInstance = new Chart(ctx1, {
      type: 'doughnut',
      data: {
        labels: c.leaveTypeData.labels,
        datasets: [{
          data: c.leaveTypeData.data,
          backgroundColor: ['#6366f1', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#3b82f6', '#14b8a6', '#f43f5e'],
          borderWidth: 0
        }]
      },
      options: {
        cutout: '72%',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: 'right',
            labels: { usePointStyle: true, boxWidth: 8, font: { family: 'Kanit' } }
          }
        }
      }
    });
  }

  const monthlyCanvas = document.getElementById('monthlyLeaveChart');
  if (monthlyCanvas) {
    const ctx2 = monthlyCanvas.getContext('2d');
    if (monthlyLeaveChartInstance) monthlyLeaveChartInstance.destroy();
    
    monthlyLeaveChartInstance = new Chart(ctx2, {
      type: 'bar',
      data: {
        labels: c.monthlyLeaveData.labels,
        datasets: [{
          label: 'จำนวนการลา (วัน)',
          data: c.monthlyLeaveData.data,
          backgroundColor: '#6366f1',
          borderRadius: 8,
          maxBarThickness: 32
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          y: { beginAtZero: true, grid: { borderDash: [4, 4] }, ticks: { font: { family: 'Kanit' } } },
          x: { grid: { display: false }, ticks: { font: { family: 'Kanit' } } }
        },
        plugins: { legend: { display: false } }
      }
    });
  }
}

// 2. Render Travel Charts
function renderTravelCharts(c) {
  const canvas = document.getElementById('travelVehicleChart');
  if (canvas) {
    const ctx = canvas.getContext('2d');
    if (travelVehicleChartInstance) travelVehicleChartInstance.destroy();
    
    const labels = c.travelVehicleData ? c.travelVehicleData.labels : ['รถราชการ/วิทยาลัย', 'รถส่วนตัว', 'รถโดยสาร/อื่นๆ'];
    const data = c.travelVehicleData ? c.travelVehicleData.data : [0, 0, 0];
    
    travelVehicleChartInstance = new Chart(ctx, {
      type: 'doughnut',
      data: {
        labels: labels,
        datasets: [{
          data: data,
          backgroundColor: ['#8b5cf6', '#3b82f6', '#10b981'],
          borderWidth: 0
        }]
      },
      options: {
        cutout: '72%',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: 'right',
            labels: { usePointStyle: true, boxWidth: 8, font: { family: 'Kanit' } }
          }
        }
      }
    });
  }

  const monthlyCanvas = document.getElementById('monthlyTravelChart');
  if (monthlyCanvas) {
    const ctx = monthlyCanvas.getContext('2d');
    if (monthlyTravelChartInstance) monthlyTravelChartInstance.destroy();
    
    const labels = c.monthlyTravelData ? c.monthlyTravelData.labels : ['ต.ค.', 'พ.ย.', 'ธ.ค.', 'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.'];
    const data = c.monthlyTravelData ? c.monthlyTravelData.data : Array(12).fill(0);

    monthlyTravelChartInstance = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: labels,
        datasets: [{
          label: 'จำนวนการไปราชการ',
          data: data,
          backgroundColor: '#8b5cf6',
          borderRadius: 8,
          maxBarThickness: 32
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          y: { beginAtZero: true, grid: { borderDash: [4, 4] }, ticks: { font: { family: 'Kanit' } } },
          x: { grid: { display: false }, ticks: { font: { family: 'Kanit' } } }
        },
        plugins: { legend: { display: false } }
      }
    });
  }
}

// 3. Render Activity Charts
function renderActivityCharts(c) {
  const canvas = document.getElementById('monthlyActivityChart');
  if (canvas) {
    const ctx = canvas.getContext('2d');
    if (monthlyActivityChartInstance) monthlyActivityChartInstance.destroy();
    
    const labels = c.monthlyActivityData ? c.monthlyActivityData.labels : ['ต.ค.', 'พ.ย.', 'ธ.ค.', 'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.'];
    const actData = c.monthlyActivityData ? c.monthlyActivityData.activities : Array(12).fill(0);
    const regData = c.monthlyActivityData ? c.monthlyActivityData.registrations : Array(12).fill(0);

    monthlyActivityChartInstance = new Chart(ctx, {
      type: 'line',
      data: {
        labels: labels,
        datasets: [
          {
            label: 'กิจกรรมทั้งหมด',
            data: actData,
            borderColor: '#f43f5e',
            backgroundColor: 'rgba(244, 63, 94, 0.05)',
            fill: true,
            tension: 0.4
          },
          {
            label: 'การลงทะเบียนเข้าร่วม',
            data: regData,
            borderColor: '#3b82f6',
            backgroundColor: 'rgba(59, 130, 246, 0.05)',
            fill: true,
            tension: 0.4
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          y: { beginAtZero: true, grid: { borderDash: [4, 4] }, ticks: { font: { family: 'Kanit' } } },
          x: { grid: { display: false }, ticks: { font: { family: 'Kanit' } } }
        },
        plugins: {
          legend: {
            position: 'top',
            labels: { font: { family: 'Kanit' } }
          }
        }
      }
    });
  }
}

// 3b. Fetch and Render APR Dashboard
async function fetchAndRenderAprDashboard() {
  const loadingEl = document.getElementById('apr-loading');
  const staffEl = document.getElementById('apr-total-staff');
  const activitiesEl = document.getElementById('apr-total-activities');
  const attendanceEl = document.getElementById('apr-overall-attendance');
  const chartCanvas = document.getElementById('aprGroupChart');

  // Top stat card elements
  const actTotalEl = document.getElementById('stat-act-total');
  const actRegEl = document.getElementById('stat-act-registered');
  const actRegLabel = document.getElementById('stat-act-registered-label');
  const actThisMonthEl = document.getElementById('stat-act-this-month');

  if (loadingEl) loadingEl.style.display = 'flex';

  try {
    // Fetch dashboard + activities list in parallel
    const [dashRes, activitiesRes] = await Promise.all([
      fetch('https://service.npc.ac.th/APR/api/get_dashboard.php', { cache: 'no-cache' }),
      fetch('https://service.npc.ac.th/APR/api/get_activities.php', { cache: 'no-cache' })
    ]);

    if (!dashRes.ok) throw new Error('APR dashboard API returned ' + dashRes.status);
    const json = await dashRes.json();
    if (json.status !== 'success' || !json.data) throw new Error('APR API error');

    const data = json.data;

    // ----- APR KPI panel (hero cards inside the APR panel) -----
    if (staffEl) staffEl.textContent = data.totalStaff;
    if (activitiesEl) activitiesEl.textContent = data.totalActivities;
    if (attendanceEl) attendanceEl.textContent = data.overallAttendance + '%';
    if (loadingEl) loadingEl.style.display = 'none';

    // ----- Top stat cards (the 3 cards above the APR panel) -----
    // 1. กิจกรรมทั้งหมดในระบบ — from totalActivities
    if (actTotalEl) actTotalEl.textContent = data.totalActivities + ' กิจกรรม';

    // 2. จำนวนผู้ร่วมกิจกรรมสะสม — sum เข้าร่วม from chartData
    const totalParticipants = (data.chartData || []).reduce((sum, g) => sum + (parseInt(g['เข้าร่วม']) || 0), 0);
    if (actRegLabel) actRegLabel.textContent = 'จำนวนผู้ร่วมกิจกรรมสะสม';
    if (actRegEl) actRegEl.textContent = totalParticipants + ' คน-ครั้ง';

    // 3. กิจกรรมจัดขึ้นในเดือนนี้ — count from activities list
    try {
      if (activitiesRes.ok) {
        const actJson = await activitiesRes.json();
        const activitiesList = actJson.data || actJson.activities || actJson || [];
        if (Array.isArray(activitiesList)) {
          const now = new Date();
          const thisMonth = now.getMonth();
          const thisYear = now.getFullYear();
          const thisMonthCount = activitiesList.filter(a => {
            const d = new Date(a.date || a.activity_date || a.created_at || '');
            return !isNaN(d) && d.getMonth() === thisMonth && d.getFullYear() === thisYear;
          }).length;
          if (actThisMonthEl) actThisMonthEl.textContent = thisMonthCount + ' กิจกรรม';
        }
      }
    } catch (_) {
      // fallback: show total activities if monthly parse fails
      if (actThisMonthEl) actThisMonthEl.textContent = data.totalActivities + ' กิจกรรม';
    }

    // ----- Group Bar + Line Chart -----
    if (chartCanvas && data.chartData && data.chartData.length > 0) {
      const ctx = chartCanvas.getContext('2d');
      if (aprGroupChartInstance) aprGroupChartInstance.destroy();

      const labels = data.chartData.map(g => g.name);
      const attended = data.chartData.map(g => parseInt(g['เข้าร่วม']) || 0);
      const absent   = data.chartData.map(g => parseInt(g['ขาด']) || 0);
      const totalMembers = data.chartData.map(g => parseInt(g['จำนวนคนทั้งกลุ่ม']) || 0);

      aprGroupChartInstance = new Chart(ctx, {
        type: 'bar',
        data: {
          labels: labels,
          datasets: [
            {
              label: 'เข้าร่วม (คน-ครั้ง)',
              data: attended,
              backgroundColor: 'rgba(16,185,129,0.85)',
              borderRadius: 6,
              maxBarThickness: 40
            },
            {
              label: 'ขาด (คน-ครั้ง)',
              data: absent,
              backgroundColor: 'rgba(244,63,94,0.75)',
              borderRadius: 6,
              maxBarThickness: 40
            },
            {
              label: 'จำนวนบุคลากรในกลุ่ม (คน)',
              data: totalMembers,
              backgroundColor: 'rgba(99,102,241,0.6)',
              borderRadius: 6,
              maxBarThickness: 40,
              type: 'line',
              borderColor: '#6366f1',
              pointBackgroundColor: '#6366f1',
              fill: false,
              tension: 0.3,
              yAxisID: 'y2'
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            y: {
              beginAtZero: true,
              grid: { borderDash: [4,4] },
              ticks: { font: { family: 'Kanit' }, stepSize: 1 },
              title: { display: true, text: 'คน-ครั้ง', font: { family: 'Kanit', size: 11 } }
            },
            y2: {
              position: 'right',
              beginAtZero: true,
              grid: { display: false },
              ticks: { font: { family: 'Kanit' }, stepSize: 1 },
              title: { display: true, text: 'จำนวนคน', font: { family: 'Kanit', size: 11 } }
            },
            x: { grid: { display: false }, ticks: { font: { family: 'Kanit' } } }
          },
          plugins: {
            legend: {
              position: 'top',
              labels: { font: { family: 'Kanit' }, usePointStyle: true, boxWidth: 10 }
            },
            tooltip: {
              callbacks: {
                afterBody(context) {
                  const idx = context[0].dataIndex;
                  const acts = data.chartData[idx]['จำนวนกิจกรรม'] || 0;
                  return ['กิจกรรมที่ยึงเข้าร่วม: ' + acts + ' ครั้ง'];
                }
              }
            }
          }
        }
      });
    }
  } catch (err) {
    console.warn('APR Dashboard fetch error:', err);
    if (loadingEl) loadingEl.innerHTML = '⚠️ ไม่สามารถเชื่อมต่อระบบ APR ได้ในขณะนี้';
  }
}

// 4. Render Attendance Charts
function renderAttendanceCharts(c) {
  const canvas = document.getElementById('attendanceRatioChart');
  if (canvas) {
    const ctx = canvas.getContext('2d');
    if (attendanceRatioChartInstance) attendanceRatioChartInstance.destroy();
    
    const labels = c.attendanceRatioData ? c.attendanceRatioData.labels : ['มาปฏิบัติงาน', 'มาสาย', 'ขาด', 'ไม่ทราบสาเหตุ'];
    const data = c.attendanceRatioData ? c.attendanceRatioData.data : [0, 0, 0, 0];

    attendanceRatioChartInstance = new Chart(ctx, {
      type: 'doughnut',
      data: {
        labels: labels,
        datasets: [{
          data: data,
          backgroundColor: ['#10b981', '#f59e0b', '#ef4444', '#6b7280'],
          borderWidth: 0
        }]
      },
      options: {
        cutout: '72%',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: 'right',
            labels: { usePointStyle: true, boxWidth: 8, font: { family: 'Kanit' } }
          }
        }
      }
    });
  }

  const monthlyCanvas = document.getElementById('monthlyAttendanceChart');
  if (monthlyCanvas) {
    const ctx = monthlyCanvas.getContext('2d');
    if (monthlyAttendanceChartInstance) monthlyAttendanceChartInstance.destroy();
    
    const labels = c.monthlyAttendanceData ? c.monthlyAttendanceData.labels : ['ต.ค.', 'พ.ย.', 'ธ.ค.', 'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.'];
    const lateData = c.monthlyAttendanceData ? c.monthlyAttendanceData.late : Array(12).fill(0);
    const absentData = c.monthlyAttendanceData ? c.monthlyAttendanceData.absent : Array(12).fill(0);

    monthlyAttendanceChartInstance = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: labels,
        datasets: [
          {
            label: 'มาสาย',
            data: lateData,
            backgroundColor: '#f59e0b',
            borderRadius: 8,
            maxBarThickness: 16
          },
          {
            label: 'ขาด',
            data: absentData,
            backgroundColor: '#ef4444',
            borderRadius: 8,
            maxBarThickness: 16
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          y: { beginAtZero: true, grid: { borderDash: [4, 4] }, ticks: { font: { family: 'Kanit' } } },
          x: { grid: { display: false }, ticks: { font: { family: 'Kanit' } } }
        },
        plugins: {
          legend: {
            position: 'top',
            labels: { font: { family: 'Kanit' } }
          }
        }
      }
    });
  }
}

// ==========================================
// --- Attendance Check-in Controller ---
// ==========================================

let currentAttReportData = [];
let currentAttReportStats = null;
let currentAttReportMeta = null;
let currentAttReportFilter = 'all';

function initAttendancePage() {
  const dateInput = document.getElementById('attendance-date');
  if (!dateInput.value) {
    const today = new Date();
    const offset = today.getTimezoneOffset();
    const localToday = new Date(today.getTime() - (offset*60*1000));
    dateInput.value = localToday.toISOString().split('T')[0];
  }

  // Initialize report month & year dropdowns
  const now = new Date();
  const curMonth = now.getMonth() + 1;
  const curYearBE = (now.getFullYear() > 2400 ? now.getFullYear() : now.getFullYear() + 543);
  
  const mSelect = document.getElementById('att-report-month');
  if (mSelect) mSelect.value = String(curMonth);
  const ySelect = document.getElementById('att-report-year');
  if (ySelect) {
    if (![...ySelect.options].some(o => o.value == curYearBE)) {
      const opt = document.createElement('option');
      opt.value = curYearBE;
      opt.textContent = curYearBE;
      ySelect.appendChild(opt);
    }
    ySelect.value = String(curYearBE);
  }

  switchAttendanceView('daily');
  loadAttendanceData();
}

// Switch between Daily Check-in view and Monthly Report view
window.switchAttendanceView = function(viewName) {
  const dailyView = document.getElementById('attendance-view-daily');
  const reportView = document.getElementById('attendance-view-report');
  const btnDaily = document.getElementById('btn-view-att-daily');
  const btnReport = document.getElementById('btn-view-att-report');

  if (viewName === 'report') {
    if (dailyView) { dailyView.classList.add('hidden'); dailyView.style.display = 'none'; }
    if (reportView) { reportView.classList.remove('hidden'); reportView.style.display = 'block'; }
    if (btnDaily) {
      btnDaily.style.background = 'transparent';
      btnDaily.style.color = 'var(--neutral-700)';
      btnDaily.style.boxShadow = 'none';
      btnDaily.classList.remove('active');
    }
    if (btnReport) {
      btnReport.style.background = 'var(--primary)';
      btnReport.style.color = 'white';
      btnReport.style.boxShadow = '0 2px 6px rgba(0,0,0,0.1)';
      btnReport.classList.add('active');
    }
    loadAttendanceSummaryReport();
  } else {
    if (reportView) { reportView.classList.add('hidden'); reportView.style.display = 'none'; }
    if (dailyView) { dailyView.classList.remove('hidden'); dailyView.style.display = 'block'; }
    if (btnReport) {
      btnReport.style.background = 'transparent';
      btnReport.style.color = 'var(--neutral-700)';
      btnReport.style.boxShadow = 'none';
      btnReport.classList.remove('active');
    }
    if (btnDaily) {
      btnDaily.style.background = 'var(--primary)';
      btnDaily.style.color = 'white';
      btnDaily.style.boxShadow = '0 2px 6px rgba(0,0,0,0.1)';
      btnDaily.classList.add('active');
    }
  }
};

// Check and update real-time status badge for selected attendance date
async function checkAttendanceDateStatus(dateStr) {
  const container = document.getElementById('attendance-date-status-badge');
  if (!container) return;

  try {
    const fetchFunc = window.originalFetch || window.fetch;
    const res = await fetchFunc(`${API_BASE_URL}/api/attendance/status?date=${dateStr}`);
    if (res.ok) {
      const data = await res.json();
      if (data && data.success) {
        if (data.isHoliday) {
          const clearBtn = data.isRecorded ? `<button type="button" onclick="clearAttendanceForDate('${dateStr}')" class="btn btn-sm" style="margin-left:8px; background:#ef4444; color:white; border:none; padding:4px 10px; border-radius:12px; font-size:0.75rem; cursor:pointer; font-weight:600;">🗑️ นำข้อมูลเช็คชื่อออก</button>` : '';
          const recordedNote = data.isRecorded ? ` <span style="color:#b91c1c; font-weight:700;">(พบข้อมูล ${data.totalRecorded} คน)</span>` : '';
          container.innerHTML = `
            <div style="display:inline-flex; align-items:center; gap:8px; padding:7px 16px; background:#f1f5f9; color:#475569; border:1px solid #cbd5e1; border-radius:24px; font-size:0.88rem; font-weight:600;">
              <span style="font-size:1.15rem;">🏖️</span>
              <span>วันหยุด (${data.holidayDesc || 'วันหยุดราชการ/สถานศึกษา'})${recordedNote}</span>
              ${clearBtn}
            </div>
          `;
          return;
        } else if (data.isCompensatory) {
          const timeStr = data.lastUpdated ? new Date(data.lastUpdated).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) : '';
          const updaterText = data.updatedBy ? `โดย: ${data.updatedBy}` : '';
          if (data.isRecorded) {
            container.innerHTML = `
              <div style="display:inline-flex; align-items:center; gap:8px; padding:7px 16px; background:#fef3c7; color:#92400e; border:1px solid #fcd34d; border-radius:24px; font-size:0.88rem; font-weight:600; box-shadow:0 1px 2px rgba(0,0,0,0.04);">
                <span style="font-size:1.15rem;">🔨</span>
                <span>วันทำงานชดเชย (${data.holidayDesc || 'วันชดเชย'}) — บันทึกแล้ว (${data.totalRecorded} คน | ล่าสุด: ${timeStr} น. ${updaterText})</span>
              </div>
            `;
          } else {
            container.innerHTML = `
              <div style="display:inline-flex; align-items:center; gap:8px; padding:7px 16px; background:#fef3c7; color:#b45309; border:1px solid #fcd34d; border-radius:24px; font-size:0.88rem; font-weight:600;">
                <span style="font-size:1.15rem;">🔨</span>
                <span>วันทำงานชดเชย (${data.holidayDesc || 'วันชดเชย'}) — ต้องบันทึกการเข้าปฏิบัติงาน (ยังไม่บันทึก)</span>
              </div>
            `;
          }
          return;
        } else if (data.isRecorded) {
          const timeStr = data.lastUpdated ? new Date(data.lastUpdated).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) : '';
          const updaterText = data.updatedBy ? `โดย: ${data.updatedBy}` : '';
          container.innerHTML = `
            <div style="display:inline-flex; align-items:center; gap:8px; padding:7px 16px; background:#ecfdf5; color:#065f46; border:1px solid #6ee7b7; border-radius:24px; font-size:0.88rem; font-weight:600; box-shadow:0 1px 2px rgba(0,0,0,0.04);">
              <span style="font-size:1.15rem;">✅</span>
              <span>บันทึกข้อมูลแล้ว (${data.totalRecorded} คน | ล่าสุด: ${timeStr} น. ${updaterText})</span>
            </div>
          `;
          return;
        }
      }
    }
  } catch (e) {
    // Silent catch, fallback below
  }

  // Fallback: check from currentAttendanceData
  if (Array.isArray(currentAttendanceData) && currentAttendanceData.length > 0) {
    const savedCount = currentAttendanceData.filter(r => r.hasSavedRecord).length;
    if (savedCount > 0) {
      container.innerHTML = `
        <div style="display:inline-flex; align-items:center; gap:8px; padding:7px 16px; background:#ecfdf5; color:#065f46; border:1px solid #6ee7b7; border-radius:24px; font-size:0.88rem; font-weight:600; box-shadow:0 1px 2px rgba(0,0,0,0.04);">
          <span style="font-size:1.15rem;">✅</span>
          <span>บันทึกข้อมูลแล้ว (${savedCount} คน)</span>
        </div>
      `;
      return;
    }
  }

  // Check if weekend
  const dObj = new Date(dateStr + 'T00:00:00Z');
  const dayOfWeek = isNaN(dObj.getTime()) ? null : dObj.getUTCDay();
  const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
  if (isWeekend) {
    container.innerHTML = `
      <div style="display:inline-flex; align-items:center; gap:8px; padding:7px 16px; background:#f1f5f9; color:#475569; border:1px solid #cbd5e1; border-radius:24px; font-size:0.88rem; font-weight:600;">
        <span style="font-size:1.15rem;">🏖️</span>
        <span>วันหยุดสุดสัปดาห์ — ยังไม่มีการบันทึก</span>
      </div>
    `;
  } else {
    container.innerHTML = `
      <div style="display:inline-flex; align-items:center; gap:8px; padding:7px 16px; background:#fffbeb; color:#b45309; border:1px solid #fde68a; border-radius:24px; font-size:0.88rem; font-weight:600;">
        <span style="font-size:1.15rem;">⚠️</span>
        <span>ยังไม่มีการบันทึกข้อมูลของวันนี้ (เป็นข้อมูลเริ่มต้น กรุณากดปุ่มบันทึก)</span>
      </div>
    `;
  }
}

async function loadAttendanceData() {
  const date = document.getElementById('attendance-date').value;
  if (!date) {
    Swal.fire('ข้อผิดพลาด', 'กรุณาระบุวันที่ต้องการดึงข้อมูล', 'error');
    return;
  }

  showLoading('กำลังดึงข้อมูลการลงเวลา...');
  try {
    checkAttendanceDateStatus(date);
    const res = await fetch(`${API_BASE_URL}/api/attendance?date=${date}`);
    if (!res.ok) throw new Error('ดึงข้อมูลการเข้าปฏิบัติงานล้มเหลว');
    
    const data = await res.json();
    
    // Sort data:
    // 1. ผู้บริหาร
    // 2. ข้าราชการ
    // 3. พนักงานราชการ
    // 4. ครูพิเศษสอน
    // 5. เจ้าหน้าที่
    // 6. Others/Empty
    const staffTypeOrder = [
      'ผู้บริหาร',
      'ข้าราชการ',
      'พนักงานราชการ',
      'ครูพิเศษสอนรายเดือน',
      'ครูพิเศษสอนรายชั่วโมง',
      'ลูกจ้างชั่วคราว',
      'จ้างเหมาบริการ',
      'ครูพิเศษสอน',
      'เจ้าหน้าที่'
    ];
    const getStaffTypePriority = (type) => {
      const idx = staffTypeOrder.indexOf(type);
      return idx === -1 ? 999 : idx;
    };
    
    data.sort((a, b) => {
      const pA = getStaffTypePriority(a.staffType);
      const pB = getStaffTypePriority(b.staffType);
      if (pA !== pB) {
        return pA - pB;
      }
      return (a.fullName || '').localeCompare(b.fullName || '', 'th');
    });

    currentAttendanceData = data;
    
    window.switchAttendanceTab('ทั้งหมด');
    Swal.close();
  } catch (err) {
    console.error('Error loading attendance:', err);
    Swal.fire('ข้อผิดพลาด', err.message, 'error');
  }
}

window.switchAttendanceTab = (type) => {
  const select = document.getElementById('attendance-filter-type');
  if (select) {
    select.value = type;
  }
  
  document.querySelectorAll('.attendance-tabs .btn-tab').forEach(btn => {
    const onClickAttr = btn.getAttribute('onclick') || '';
    if (onClickAttr.includes(`'${type}'`) || btn.textContent.trim() === type) {
      btn.style.background = 'var(--primary)';
      btn.style.color = 'white';
      btn.style.borderColor = 'var(--primary)';
      btn.classList.add('active');
    } else {
      btn.style.background = 'white';
      btn.style.color = 'var(--neutral-700)';
      btn.style.borderColor = 'var(--neutral-300)';
      btn.classList.remove('active');
    }
  });
  
  filterAndRenderAttendance();
};

function filterAndRenderAttendance() {
  const filterSelect = document.getElementById('attendance-filter-type');
  const filterType = filterSelect ? filterSelect.value : 'ทั้งหมด';
  let filtered = [...currentAttendanceData];
  
  if (filterType !== 'ทั้งหมด') {
    if (filterType === 'อื่นๆ') {
      const knownTypes = [
        'ผู้บริหาร', 'ข้าราชการ', 'พนักงานราชการ', 
        'ครูพิเศษสอนรายเดือน', 'ครูพิเศษสอนรายชั่วโมง', 
        'ลูกจ้างชั่วคราว', 'จ้างเหมาบริการ', 
        'ครูพิเศษสอน', 'เจ้าหน้าที่'
      ];
      filtered = filtered.filter(u => !u.staffType || !knownTypes.includes(u.staffType));
    } else {
      filtered = filtered.filter(u => u.staffType === filterType);
    }
  }
  
  renderAttendanceTable(filtered);
}

function renderAttendanceTable(dataList) {
  const tbody = document.getElementById('attendance-table-body');
  tbody.innerHTML = '';

  // Calculate unsubmitted sick leave counts
  const unsubmittedList = (currentAttendanceData || []).filter(u => u.unsubmittedSickInfo && u.unsubmittedSickInfo.count > 0);
  const totalUnsubmitted = unsubmittedList.length;

  const alertBanner = document.getElementById('attendance-sick-unsubmitted-alert');
  const alertCountEl = document.getElementById('sick-unsubmitted-total-count');
  const tabSick = document.getElementById('tab-filter-unsubmitted-sick');
  const tabSickCount = document.getElementById('tab-sick-unsubmitted-count');

  if (totalUnsubmitted > 0) {
    if (alertBanner) alertBanner.style.display = 'flex';
    if (alertCountEl) alertCountEl.textContent = totalUnsubmitted;
    if (tabSick) tabSick.style.display = 'inline-block';
    if (tabSickCount) tabSickCount.textContent = totalUnsubmitted;
  } else {
    if (alertBanner) alertBanner.style.display = 'none';
    if (tabSick) tabSick.style.display = 'none';
  }

  if (dataList.length === 0) {
    tbody.innerHTML = `<tr><td colspan="4" class="text-center" style="padding:24px; color:var(--neutral-400);">ไม่พบรายชื่อบุคลากร</td></tr>`;
    return;
  }

  dataList.forEach(user => {
    let unsubmittedBadge = '';
    if (user.unsubmittedSickInfo && user.unsubmittedSickInfo.count > 0) {
      const info = user.unsubmittedSickInfo;
      const elapsedText = info.daysElapsed === 0 ? 'วันนี้' : `ผ่านมาแล้ว ${info.daysElapsed} วัน`;
      let badgeLabel = '';
      if (info.count === 1) {
        badgeLabel = `🚨 เคยแจ้งลาป่วยยังไม่ยื่นใบลา (${info.latestDateFormatted} • ${elapsedText})`;
      } else {
        badgeLabel = `🚨 เคยแจ้งลาป่วยยังไม่ยื่นใบลา ${info.count} วัน (ล่าสุด ${info.latestDateFormatted} • ${elapsedText})`;
      }

      unsubmittedBadge = `
        <span class="badge-sick-unsubmitted blink-alert" 
              onclick="showUnsubmittedSickModal('${(user.fullName || '').replace(/'/g, "\\'")}', '${(info.dates || []).join(', ')}', ${info.daysElapsed})" 
              title="คลิกเพื่อดูรายละเอียดวันลาป่วยที่ยังไม่ได้ยื่นใบลา">
          ${badgeLabel}
        </span>
      `;
    }
    let leaveBadge = '-';
    if (user.activeLeave) {
      let badgeColor = 'var(--warning)';
      let badgeBg = 'var(--warning-light)';
      if (user.activeLeave.leaveType === 'ลาป่วย') {
        badgeColor = '#ef4444';
        badgeBg = '#fef2f2';
      }
      leaveBadge = `<span style="background:${badgeBg}; color:${badgeColor}; padding:4px 8px; border-radius:6px; font-size:0.8rem; font-weight:600; display:inline-block;">⚠️ ลา: ${user.activeLeave.leaveType} (${user.activeLeave.status})</span>`;
    } else if (user.activeTravel) {
      leaveBadge = `<span style="background:#f5f3ff; color:#7c3aed; padding:4px 8px; border-radius:6px; font-size:0.8rem; font-weight:600; display:inline-block;">✈️ ไปราชการ (${user.activeTravel.status})</span>`;
    }

    const isRestricted = user.savedStatus === 'ขาด' || user.savedStatus === 'ไม่ทราบสาเหตุ';
    const memoInputHtml = isRestricted ? `
      <div style="margin-top: 6px;">
        <input type="text" 
               class="form-input attendance-memo-input" 
               data-user-id="${user.userId}" 
               placeholder="เลขที่บันทึกข้อความชี้แจง" 
               value="${user.memoNo || ''}" 
               style="padding: 4px 8px; font-size: 0.8rem; width: 100%; border-radius: 6px; box-sizing: border-box;"
        >
      </div>
    ` : '';

    tbody.innerHTML += `
      <tr>
        <td style="font-weight: 500; text-align: left; padding: 12px 16px 12px 20px;">
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            <span style="font-weight:600; color:var(--neutral-800);">${user.fullName}</span>
            ${unsubmittedBadge}
          </div>
          <div style="font-size:0.75rem; color:var(--neutral-500); margin-top:3px;">
            ${user.staffType || 'ไม่ระบุประเภท'}
          </div>
        </td>
        <td style="text-align: left; padding-left: 20px;">${user.position}</td>
        <td id="leave-badge-col-${user.userId}">
          ${leaveBadge}
          ${user.unsubmittedSickInfo ? `<div style="font-size:0.75rem; color:#dc2626; font-weight:600; margin-top:4px;">❗ รอเอกสารใบลาป่วย: ${user.unsubmittedSickInfo.latestDateFormatted}</div>` : ''}
        </td>
        <td style="text-align: center;">
          <select class="form-input attendance-select" data-user-id="${user.userId}" style="padding: 6px 12px; font-size: 0.9rem; font-weight: bold; width: 100%; border-radius: 8px;">
            <option value="มาปฏิบัติงาน" ${user.status === 'มาปฏิบัติงาน' ? 'selected' : ''}>มาปฏิบัติงาน</option>
            <option value="ลาป่วย" ${user.status === 'ลาป่วย' ? 'selected' : ''}>ลาป่วย</option>
            <option value="ลากิจ" ${user.status === 'ลากิจ' ? 'selected' : ''}>ลากิจ</option>
            <option value="ลาคลอด" ${user.status === 'ลาคลอด' ? 'selected' : ''}>ลาคลอด</option>
            <option value="ลาพักผ่อน" ${user.status === 'ลาพักผ่อน' ? 'selected' : ''}>ลาพักผ่อน</option>
            <option value="เดินทางไปราชการ" ${user.status === 'เดินทางไปราชการ' ? 'selected' : ''}>เดินทางไปราชการ</option>
            <option value="ขาด" ${user.status === 'ขาด' ? 'selected' : ''}>ขาด</option>
            <option value="มาสาย" ${user.status === 'มาสาย' ? 'selected' : ''}>มาสาย</option>
            <option value="ไม่ทราบสาเหตุ" ${user.status === 'ไม่ทราบสาเหตุ' ? 'selected' : ''}>ไม่ทราบสาเหตุ</option>
          </select>
          ${memoInputHtml}
        </td>
      </tr>
    `;
  });

  const selects = tbody.querySelectorAll('.attendance-select');
  selects.forEach(select => {
    styleAttendanceSelect(select);
    select.addEventListener('change', () => {
      const userId = select.getAttribute('data-user-id');
      const user = currentAttendanceData.find(u => u.userId == userId);
      if (user) {
        user.status = select.value;
      }
      styleAttendanceSelect(select);
    });
  });

  const inputs = tbody.querySelectorAll('.attendance-memo-input');
  inputs.forEach(input => {
    input.addEventListener('input', () => {
      const userId = input.getAttribute('data-user-id');
      const user = currentAttendanceData.find(u => u.userId == userId);
      if (user) {
        user.memoNo = input.value;
      }
    });
  });
}

function styleAttendanceSelect(selectEl) {
  const val = selectEl.value;
  if (val === 'มาปฏิบัติงาน') {
    selectEl.style.color = '#10B981';
    selectEl.style.borderColor = '#10B981';
    selectEl.style.backgroundColor = '#ECFDF5';
  } else if (val.startsWith('ลา')) {
    selectEl.style.color = '#D97706';
    selectEl.style.borderColor = '#F59E0B';
    selectEl.style.backgroundColor = '#FFFBEB';
  } else if (val === 'เดินทางไปราชการ') {
    selectEl.style.color = '#7C3AED';
    selectEl.style.borderColor = '#8B5CF6';
    selectEl.style.backgroundColor = '#F5F3FF';
  } else if (val === 'ขาด' || val === 'ไม่ทราบสาเหตุ') {
    selectEl.style.color = '#EF4444';
    selectEl.style.borderColor = '#EF4444';
    selectEl.style.backgroundColor = '#FEF2F2';
  } else if (val === 'มาสาย') {
    selectEl.style.color = '#3B82F6';
    selectEl.style.borderColor = '#3B82F6';
    selectEl.style.backgroundColor = '#EFF6FF';
  }
}


// --- ATTENDANCE RECORDING STATUS REPORT FUNCTIONS ---

// Client-side fallback report generator using /api/attendance?date=... and /api/holidays
async function generateClientSideAttendanceReport(monthNum, yearNum) {
  const m = parseInt(monthNum, 10);
  let targetYear = parseInt(yearNum, 10);
  if (targetYear > 2400) targetYear -= 543;

  const monthNames = [
    'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
    'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
  ];
  const thaiDays = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];

  const daysInMonth = new Date(Date.UTC(targetYear, m, 0)).getUTCDate();
  const todayStr = new Date().toISOString().split('T')[0];

  // Fetch holidays & special days
  const holidayMap = new Map();
  const specialMap = new Map();
  try {
    const fetchFunc = window.originalFetch || window.fetch;
    const [holRes, spRes] = await Promise.all([
      fetchFunc(`${API_BASE_URL}/api/holidays`).catch(() => null),
      fetchFunc(`${API_BASE_URL}/api/special-days`).catch(() => null)
    ]);
    if (holRes && holRes.ok) {
      const hols = await holRes.json();
      if (Array.isArray(hols)) {
        hols.forEach(h => {
          if (h.holidayDate) holidayMap.set(h.holidayDate.split('T')[0], h.description || 'วันหยุดราชการ');
        });
      }
    }
    if (spRes && spRes.ok) {
      const specials = await spRes.json();
      if (Array.isArray(specials)) {
        specials.forEach(s => {
          if (s.dateKey) specialMap.set(s.dateKey.split('T')[0], { dayType: s.dayType, description: s.description });
        });
      }
    }
  } catch (e) {
    console.warn('Could not load holidays/special days:', e);
  }

  // Pre-build days
  const days = [];
  let workDays = 0;
  let holidayDays = 0;

  for (let day = 1; day <= daysInMonth; day++) {
    const dStr = `${targetYear}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const dObj = new Date(Date.UTC(targetYear, m - 1, day));
    const dayOfWeek = dObj.getUTCDay();
    let isWeekend = (dayOfWeek === 0 || dayOfWeek === 6);
    let isHoliday = false;
    let holidayDesc = null;
    let isCompensatory = false;
    let isWorkDay = false;

    const special = specialMap.get(dStr);
    if (special) {
      if (special.dayType === 'workday') {
        isWorkDay = true;
        isWeekend = false;
        isCompensatory = true;
        holidayDesc = null;
      } else if (special.dayType === 'holiday') {
        isHoliday = true;
        holidayDesc = special.description || 'วันหยุดพิเศษ';
        isWorkDay = false;
      }
    } else if (holidayMap.has(dStr)) {
      isHoliday = true;
      holidayDesc = holidayMap.get(dStr);
      isWorkDay = false;
    } else if (isWeekend) {
      isWorkDay = false;
    } else {
      isWorkDay = true;
    }

    if (isHoliday || (isWeekend && !isCompensatory)) {
      holidayDays++;
    } else {
      workDays++;
    }

    let initialStatus = 'pending';
    let initialLabel = '⏳ รอการบันทึก';
    if (isHoliday || (isWeekend && !isCompensatory)) {
      initialStatus = 'holiday';
      initialLabel = holidayDesc ? `🏖️ วันหยุด (${holidayDesc})` : '🏖️ วันหยุดสุดสัปดาห์';
    } else if (dStr <= todayStr) {
      initialStatus = 'missing';
      initialLabel = isCompensatory ? '❌ ยังไม่ได้บันทึก (ชดเชย)' : '❌ ยังไม่ได้บันทึก';
    } else if (isCompensatory) {
      initialLabel = '⏳ รอการบันทึก (ชดเชย)';
    }

    days.push({
      date: dStr,
      dateFormattedThai: `${day} ${monthNames[m - 1]} ${targetYear + 543}`,
      dayName: thaiDays[dayOfWeek],
      dayOfWeek,
      isWeekend,
      isHoliday,
      isCompensatory,
      holidayDesc,
      isWorkDay,
      isRecorded: false,
      totalRecorded: 0,
      presentCount: 0,
      leaveCount: 0,
      travelCount: 0,
      absentCount: 0,
      lateCount: 0,
      updaterName: null,
      lastUpdated: null,
      status: initialStatus,
      statusLabel: initialLabel
    });
  }

  // Fetch dates that could have attendance records
  const datesToQuery = days.filter(d => d.date <= todayStr || !d.isWeekend);
  const chunkSize = 6;
  const fetchFunc = window.originalFetch || window.fetch;

  for (let i = 0; i < datesToQuery.length; i += chunkSize) {
    const chunk = datesToQuery.slice(i, i + chunkSize);
    await Promise.all(chunk.map(async (dayItem) => {
      try {
        const res = await fetchFunc(`${API_BASE_URL}/api/attendance?date=${dayItem.date}`);
        if (!res.ok) return;
        const list = await res.json();
        if (Array.isArray(list) && list.length > 0) {
          const hasSaved = list.some(r => r.hasSavedRecord);
          if (hasSaved) {
            dayItem.isRecorded = true;
            dayItem.status = 'recorded';
            dayItem.statusLabel = '✅ บันทึกแล้ว';
            dayItem.totalRecorded = list.length;
            dayItem.presentCount = list.filter(r => r.status === 'มาปฏิบัติงาน').length;
            dayItem.leaveCount = list.filter(r => r.status && r.status.startsWith('ลา')).length;
            dayItem.travelCount = list.filter(r => r.status === 'เดินทางไปราชการ').length;
            dayItem.absentCount = list.filter(r => r.status === 'ขาด' || r.status === 'ไม่ทราบสาเหตุ').length;
            dayItem.lateCount = list.filter(r => r.status === 'มาสาย').length;
          }
        }
      } catch (err) {
        // Continue silently
      }
    }));
  }

  const recordedDays = days.filter(d => d.isWorkDay && d.isRecorded).length;
  const missingDays = days.filter(d => d.isWorkDay && !d.isRecorded && d.date <= todayStr).length;
  const completionRate = workDays > 0 ? Math.round((recordedDays / workDays) * 1000) / 10 : 0;

  return {
    success: true,
    month: m,
    year: targetYear + 543,
    monthName: monthNames[m - 1],
    stats: {
      totalDays: daysInMonth,
      workDays,
      recordedDays,
      missingDays,
      holidayDays,
      completionRate
    },
    days
  };
}

async function loadAttendanceSummaryReport() {
  const mSelect = document.getElementById('att-report-month');
  const ySelect = document.getElementById('att-report-year');
  const m = mSelect ? parseInt(mSelect.value, 10) : (new Date().getMonth() + 1);
  const y = ySelect ? parseInt(ySelect.value, 10) : (new Date().getFullYear() + 543);

  showLoading('กำลังประมวลผลรายงานสถานะการบันทึกข้อมูล...');
  let data = null;

  // 1. Dedicated backend summary-report API
  try {
    const fetchFunc = window.originalFetch || window.fetch;
    const res = await fetchFunc(`${API_BASE_URL}/api/attendance/summary-report?month=${m}&year=${y}`);
    if (res.ok) {
      const json = await res.json();
      if (json && json.success) {
        data = json;
      }
    }
  } catch (backendErr) {
    console.warn('Backend summary-report not ready, using client fallback:', backendErr);
  }

  // 2. Fallback to client-side report generator
  if (!data) {
    try {
      data = await generateClientSideAttendanceReport(m, y);
    } catch (clientErr) {
      console.error('Client report generation error:', clientErr);
    }
  }

  Swal.close();

  if (!data || !data.success) {
    showError('ไม่สามารถดึงข้อมูลรายงานสถานะการบันทึกได้ กรุณาลองใหม่อีกครั้ง');
    return;
  }

  currentAttReportMeta = data;
  currentAttReportStats = data.stats;
  currentAttReportData = data.days || [];

  // Update KPI cards
  const elWork = document.getElementById('kpi-att-workdays');
  const elTotal = document.getElementById('kpi-att-totaldays');
  const elRec = document.getElementById('kpi-att-recorded');
  const elRate = document.getElementById('kpi-att-rate');
  const elMis = document.getElementById('kpi-att-missing');
  const elHol = document.getElementById('kpi-att-holidays');
  const elTitle = document.getElementById('att-report-table-title');

  if (elWork) elWork.textContent = `${data.stats.workDays} วัน`;
  if (elTotal) elTotal.textContent = `รวมปฏิทิน ${data.stats.totalDays} วัน`;
  if (elRec) elRec.textContent = `${data.stats.recordedDays} วัน`;
  if (elRate) elRate.textContent = `ความสมบูรณ์ ${data.stats.completionRate}%`;
  if (elMis) elMis.textContent = `${data.stats.missingDays} วัน`;
  if (elHol) elHol.textContent = `${data.stats.holidayDays} วัน`;
  if (elTitle) elTitle.textContent = `ตารางสถานะการบันทึกข้อมูลการเช็คชื่อ ประจำเดือน${data.monthName} ${data.year}`;

  // Render table
  window.filterAttReportStatus(currentAttReportFilter || 'all');
}
window.loadAttendanceSummaryReport = loadAttendanceSummaryReport;
window.exportAttendanceReportToExcel = exportAttendanceReportToExcel;

window.filterAttReportStatus = function(filter) {
  currentAttReportFilter = filter;
  ['all', 'recorded', 'missing', 'workday'].forEach(k => {
    const btn = document.getElementById(`btn-filter-att-${k}`);
    if (btn) {
      if (k === filter) {
        btn.style.background = k === 'missing' ? '#ef4444' : 'var(--primary)';
        btn.style.color = 'white';
        btn.style.borderColor = k === 'missing' ? '#ef4444' : 'var(--primary)';
      } else {
        btn.style.background = 'white';
        btn.style.color = k === 'missing' ? '#ef4444' : 'var(--neutral-700)';
        btn.style.borderColor = k === 'missing' ? '#ef4444' : 'var(--neutral-300)';
      }
    }
  });

  let filtered = [...currentAttReportData];
  if (filter === 'recorded') {
    filtered = filtered.filter(d => d.isRecorded);
  } else if (filter === 'missing') {
    filtered = filtered.filter(d => d.status === 'missing');
  } else if (filter === 'workday') {
    filtered = filtered.filter(d => d.isWorkDay);
  }

  renderAttendanceReportTable(filtered);
};

function renderAttendanceReportTable(list) {
  const tbody = document.getElementById('att-report-table-body');
  if (!tbody) return;
  tbody.innerHTML = '';

  if (!list || list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="text-center" style="padding:28px; color:var(--neutral-400);">ไม่พบรายการตามเงื่อนไขที่เลือก</td></tr>`;
    return;
  }

  list.forEach(row => {
    let badgeHtml = '';
    let rowBg = '';

    if (row.isRecorded) {
      badgeHtml = `<span style="background:#ecfdf5; color:#059669; border:1px solid #a7f3d0; padding:4px 10px; border-radius:12px; font-size:0.82rem; font-weight:700;">✅ บันทึกแล้ว</span>`;
    } else if (row.status === 'missing') {
      badgeHtml = `<span style="background:#fef2f2; color:#dc2626; border:1px solid #fecaca; padding:4px 10px; border-radius:12px; font-size:0.82rem; font-weight:700;">❌ ยังไม่ได้บันทึก</span>`;
      rowBg = 'background-color:#fff5f5;';
    } else if (row.status === 'holiday') {
      badgeHtml = `<span style="background:#f1f5f9; color:#64748b; border:1px solid #e2e8f0; padding:4px 10px; border-radius:12px; font-size:0.82rem; font-weight:600;">🏖️ วันหยุด</span>`;
    } else if (row.status === 'pending') {
      badgeHtml = `<span style="background:#fefce8; color:#ca8a04; border:1px solid #fef08a; padding:4px 10px; border-radius:12px; font-size:0.82rem; font-weight:600;">⏳ รอการบันทึก</span>`;
    }

    let summaryHtml = '-';
    if (row.isRecorded) {
      summaryHtml = `
        <div style="font-size:0.85rem; line-height:1.4;">
          <span style="font-weight:700; color:#0f172a;">${row.totalRecorded} คน</span>
          <div style="font-size:0.75rem; color:var(--neutral-500); display:flex; gap:6px; justify-content:center; flex-wrap:wrap; margin-top:2px;">
            <span style="color:#10b981;">มา: ${row.presentCount}</span>
            <span style="color:#f59e0b;">ลา: ${row.leaveCount}</span>
            <span style="color:#8b5cf6;">ราชการ: ${row.travelCount}</span>
            ${row.absentCount > 0 ? `<span style="color:#ef4444; font-weight:700;">ขาด: ${row.absentCount}</span>` : ''}
            ${row.lateCount > 0 ? `<span style="color:#3b82f6;">สาย: ${row.lateCount}</span>` : ''}
          </div>
        </div>
      `;
    } else if (row.holidayDesc) {
      summaryHtml = `<span style="font-size:0.82rem; color:#64748b;">${row.holidayDesc}</span>`;
    } else if (row.isWeekend) {
      summaryHtml = `<span style="font-size:0.82rem; color:#94a3b8;">วันหยุดสุดสัปดาห์</span>`;
    }

    let updaterHtml = '-';
    if (row.isRecorded) {
      const timeStr = row.lastUpdated ? new Date(row.lastUpdated).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) : '';
      updaterHtml = `
        <div style="font-size:0.85rem;">
          <div style="font-weight:600; color:var(--neutral-800);">${row.updaterName || 'ผู้ดูแลระบบ'}</div>
          <div style="font-size:0.75rem; color:var(--neutral-400);">${timeStr ? `เวลา ${timeStr} น.` : ''}</div>
        </div>
      `;
    }

    const actionBtn = `
      <button type="button" class="btn btn-outline btn-sm" onclick="goToAttendanceDate('${row.date}')" style="padding:4px 10px; font-size:0.8rem; border-color:${row.isRecorded ? 'var(--primary)' : '#ef4444'}; color:${row.isRecorded ? 'var(--primary)' : '#ef4444'};">
        ${row.isRecorded ? '🔍 ตรวจสอบ' : '✍️ ไปเช็คชื่อ'}
      </button>
    `;

    tbody.innerHTML += `
      <tr style="${rowBg}">
        <td style="font-weight:600;">${row.dateFormattedThai}</td>
        <td>
          <span style="${row.isWeekend ? 'color:#94a3b8;' : 'color:var(--neutral-700); font-weight:500;'}">
            ${row.dayName}
          </span>
        </td>
        <td style="text-align:center;">${badgeHtml}</td>
        <td style="text-align:center;">${summaryHtml}</td>
        <td>${updaterHtml}</td>
        <td style="text-align:center;">${actionBtn}</td>
      </tr>
    `;
  });
}

window.goToAttendanceDate = function(dateStr) {
  const input = document.getElementById('attendance-date');
  if (input) input.value = dateStr;
  switchAttendanceView('daily');
  loadAttendanceData();
};

function exportAttendanceReportToExcel() {
  if (!currentAttReportData || currentAttReportData.length === 0) {
    Swal.fire('ข้อผิดพลาด', 'ไม่มีข้อมูลสำหรับส่งออก Excel', 'error');
    return;
  }

  const meta = currentAttReportMeta || {};
  const formatted = currentAttReportData.map((row, idx) => ({
    "ลำดับ": idx + 1,
    "วันที่": row.date,
    "วันที่ (แบบไทย)": row.dateFormattedThai,
    "วันในสัปดาห์": row.dayName,
    "ประเภทวัน": row.holidayDesc ? `วันหยุด (${row.holidayDesc})` : (row.isWeekend ? 'วันหยุดสุดสัปดาห์' : 'วันทำการ'),
    "สถานะการบันทึก": row.statusLabel,
    "จำนวนคนที่บันทึก (คน)": row.isRecorded ? row.totalRecorded : 0,
    "มาปฏิบัติงาน": row.isRecorded ? row.presentCount : 0,
    "ลา": row.isRecorded ? row.leaveCount : 0,
    "ไปราชการ": row.isRecorded ? row.travelCount : 0,
    "ขาด": row.isRecorded ? row.absentCount : 0,
    "มาสาย": row.isRecorded ? row.lateCount : 0,
    "ผู้บันทึก": row.updaterName || '-',
    "วันเวลาที่บันทึก": row.lastUpdated ? new Date(row.lastUpdated).toLocaleString('th-TH') : '-'
  }));

  const ws = XLSX.utils.json_to_sheet(formatted);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "สถานะการบันทึกเช็คชื่อ");

  const max_len = formatted.reduce((acc, row) => {
    Object.keys(row).forEach((k, i) => {
      const w = String(row[k] || '').length;
      acc[i] = Math.max(acc[i] || 0, w);
    });
    return acc;
  }, []);
  ws['!cols'] = max_len.map(w => ({ w: Math.min(w + 3, 30) }));

  const fileName = `รายงานสถานะการบันทึกข้อมูลการเช็คชื่อ_${meta.monthName || ''}_${meta.year || ''}.xlsx`;
  XLSX.writeFile(wb, fileName);
}

async function saveAttendanceData() {
  const date = document.getElementById('attendance-date').value;
  if (!date) {
    Swal.fire('ข้อผิดพลาด', 'กรุณาระบุวันที่บันทึก', 'error');
    return;
  }

  // VALIDATION: Check if changing from "ขาด" or "ไม่ทราบสาเหตุ" and require memoNo
  for (const u of currentAttendanceData) {
    const isRestricted = u.savedStatus === 'ขาด' || u.savedStatus === 'ไม่ทราบสาเหตุ';
    if (isRestricted && u.status !== u.savedStatus) {
      if (!u.memoNo || !u.memoNo.trim()) {
        Swal.fire(
          'ระบุเลขที่บันทึกข้อความ',
          `กรุณาระบุเลขที่บันทึกข้อความชี้แจงสำหรับคุณ <strong>${u.fullName}</strong> เนื่องจากต้องการเปลี่ยนสถานะจาก "${u.savedStatus}"`,
          'warning'
        );
        return;
      }
    }
  }

  const records = currentAttendanceData.map(u => ({
    userId: u.userId,
    status: u.status,
    memoNo: u.memoNo || ''
  }));

  if (records.length === 0) {
    Swal.fire('ข้อผิดพลาด', 'ไม่มีข้อมูลสำหรับบันทึก', 'error');
    return;
  }

  showLoading('กำลังบันทึกข้อมูลและส่งแจ้งเตือน LINE...');
  try {
    const res = await fetch(`${API_BASE_URL}/api/attendance`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        date,
        records,
        adminUserId: currentUser.userId
      })
    });

    if (!res.ok) {
      const errData = await res.json();
      throw new Error(errData.message || 'บันทึกข้อมูลล้มเหลว');
    }
    const result = await res.json();
    
    if (result.success) {
      Swal.fire('สำเร็จ', 'บันทึกข้อมูลและส่งแจ้งเตือนทางไลน์เรียบร้อยแล้ว', 'success');
      loadAttendanceData();
    } else {
      throw new Error(result.message);
    }
  } catch (err) {
    console.error('Error saving attendance:', err);
    Swal.fire('ข้อผิดพลาด', err.message, 'error');
  }
}

// ==========================================
// --- Travel Request & Report Controllers ---
// ==========================================


function syncAllowanceDaysToRange() {
  const startInput = document.getElementById('travel-start-date');
  const endInput = document.getElementById('travel-end-date');
  if (!startInput || !endInput || !startInput.value || !endInput.value) return;

  const s = new Date(startInput.value + 'T00:00:00Z');
  const e = new Date(endInput.value + 'T00:00:00Z');
  if (isNaN(s.getTime()) || isNaN(e.getTime()) || e < s) return;

  const container = document.getElementById('allowance-days-container');
  if (!container) return;

  const rows = container.querySelectorAll('.aday-date');
  
  // If we have only one blank row, clear it to start clean
  const hasOnlyBlankRows = rows.length === 1 && !rows[0].value;
  if (hasOnlyBlankRows) {
    container.innerHTML = '';
    _allowanceDayCounter = 0;
  }

  // Generate rows for each date in the range
  let curr = new Date(s);
  while (curr <= e) {
    const dateStr = curr.toISOString().split('T')[0];
    
    // Check if a row with this date already exists
    let exists = false;
    const currentRows = container.querySelectorAll('.aday-date');
    currentRows.forEach(r => {
      if (r.value === dateStr) exists = true;
    });

    if (!exists) {
      // Find the first blank row if any, and set its date
      let blankRow = null;
      const updatedRows = container.querySelectorAll('.aday-date');
      updatedRows.forEach(r => {
        if (!r.value) blankRow = r;
      });

      if (blankRow) {
        blankRow.value = dateStr;
      } else {
        if (typeof addAllowanceDay === 'function') {
          addAllowanceDay('1', dateStr);
        }
      }
    }
    curr.setUTCDate(curr.getUTCDate() + 1);
  }

  if (typeof calcAllAllowanceDays === 'function') {
    calcAllAllowanceDays();
  }
}

function calculateTravelDays() {
  const startInput = document.getElementById('travel-start-date');
  const endInput = document.getElementById('travel-end-date');
  const daysInput = document.getElementById('travel-total-days');
  const allowanceDays = document.getElementById('travel-days-allowance');
  const rentDays = document.getElementById('travel-days-rent');
  
  if (startInput && endInput && startInput.value && endInput.value) {
    const sDate = new Date(startInput.value);
    const eDate = new Date(endInput.value);
    if (eDate >= sDate) {
      const diffTime = Math.abs(eDate - sDate);
      const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;
      
      const nightsCount = Math.max(0, diffDays - 1);
      if (daysInput) daysInput.value = diffDays;
      if (allowanceDays) allowanceDays.value = diffDays;
      if (rentDays) rentDays.value = nightsCount;
      if (typeof onGlobalRentNightsChange === 'function') {
        onGlobalRentNightsChange(nightsCount);
      }
      
      // Auto sync daily allowance rows
      syncAllowanceDaysToRange();
      
      calculateExpenses();
      return;
    }
  }
  
  if (daysInput) daysInput.value = '';
  if (allowanceDays) allowanceDays.value = 0;
  if (rentDays) rentDays.value = 0;
  calculateExpenses();
}

// Tab switching for travel request form
window.switchTravelTab = (tabId) => {
  const tabs = document.querySelectorAll('.travel-tab-content');
  const buttons = document.querySelectorAll('.travel-tab-btn');
  const navBars = document.querySelectorAll('.travel-tab-nav');

  // Tab nav mapping
  const navMap = {
    'travel-tab-memo':       'travel-nav-tab1',
    'travel-tab-estimation': 'travel-nav-tab2',
    'travel-tab-loan':       'travel-nav-tab3'
  };

  tabs.forEach(tab => {
    if (tab.id === tabId) {
      tab.classList.add('active');
    } else {
      tab.classList.remove('active');
    }
  });

  buttons.forEach(btn => {
    if (btn.getAttribute('onclick') && btn.getAttribute('onclick').includes(tabId)) {
      btn.classList.add('active');
    } else {
      btn.classList.remove('active');
    }
  });

  // Show matching nav bar, hide others
  navBars.forEach(nav => nav.classList.remove('active'));
  const activeNavId = navMap[tabId];
  if (activeNavId) {
    const activeNav = document.getElementById(activeNavId);
    if (activeNav) activeNav.classList.add('active');
  }

  if (tabId === 'travel-tab-estimation') {
    calculateTravelDays();

    // 1. Sync daily allowance rows to range
    syncAllowanceDaysToRange();

    // 2. Auto-sync vehicle legs & personal car owner/plate from Tab 1
    if (typeof syncVehicleLegsFromTab1 === 'function') {
      syncVehicleLegsFromTab1(false);
    }
  }

  if (tabId === 'travel-tab-loan') {
    if (typeof toggleLoanForm === 'function') {
      toggleLoanForm();
    }
  }
};

// Alias used by Next / Back buttons inside the tabs
window.travelGoToTab = window.switchTravelTab;


// ============================================================
// Traveler dynamic rows management & Staff selection
// ============================================================
let _allStaffCache = [];

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function loadStaffCache() {
  if (_allStaffCache && _allStaffCache.length > 0) return _allStaffCache;
  try {
    const res = await fetch(`${API_BASE_URL}/api/users`);
    if (res.ok) {
      const data = await res.json();
      _allStaffCache = (data || [])
        .filter(u => u && u.fullName && u.status !== 'pending' && u.status !== 'rejected')
        .sort((a, b) => (a.fullName || '').localeCompare(b.fullName || '', 'th'));
    }
  } catch (err) {
    console.error('Error fetching staff cache:', err);
  }
  return _allStaffCache;
}

function populateTravelStaffDatalist() {
  const datalist = document.getElementById('travel-staff-datalist');
  if (!datalist) return;
  datalist.innerHTML = '';
  if (_allStaffCache && _allStaffCache.length > 0) {
    _allStaffCache.forEach(u => {
      const opt = document.createElement('option');
      opt.value = u.fullName;
      if (u.position) opt.label = u.position;
      datalist.appendChild(opt);
    });
  }
}

function populateTravelQuickSelect() {
  const sel = document.getElementById('travel-quick-add-staff');
  if (!sel) return;
  sel.innerHTML = '<option value="">➕ เลือกบุคลากรในระบบเพื่อเพิ่ม...</option>';
  if (_allStaffCache && _allStaffCache.length > 0) {
    _allStaffCache.forEach(u => {
      const posStr = u.position ? ` (${u.position})` : '';
      const opt = document.createElement('option');
      opt.value = u.userId;
      opt.setAttribute('data-name', u.fullName);
      opt.setAttribute('data-position', u.position || '');
      opt.setAttribute('data-staff-type', u.staffType || '');
      opt.textContent = `${u.fullName}${posStr}`;
      sel.appendChild(opt);
    });
  }
  populateTravelDriverQuickSelect();
}

function populateTravelDriverQuickSelect() {
  const dSel = document.getElementById('travel-driver-quick-select');
  if (!dSel) return;
  const prev = dSel.value;
  dSel.innerHTML = '<option value="">-- เลือกจากรายชื่อ --</option>';
  if (!_allStaffCache || _allStaffCache.length === 0) return;
  const drivers = [];
  const others = [];
  _allStaffCache.forEach(u => {
    if (!u || !u.fullName) return;
    if (inferTravelerCategory(u.position || '', u.staffType || '') === 'driver') {
      drivers.push(u);
    } else {
      others.push(u);
    }
  });
  if (drivers.length > 0) {
    const og = document.createElement('optgroup');
    og.label = '🚐 พนักงานขับรถ';
    drivers.forEach(u => {
      const opt = document.createElement('option');
      opt.value = u.fullName;
      opt.textContent = u.position ? `${u.fullName} (${u.position})` : u.fullName;
      og.appendChild(opt);
    });
    dSel.appendChild(og);
  }
  if (others.length > 0) {
    const og2 = document.createElement('optgroup');
    og2.label = '👥 บุคลากรอื่นๆ';
    others.forEach(u => {
      const opt = document.createElement('option');
      opt.value = u.fullName;
      opt.textContent = u.position ? `${u.fullName} (${u.position})` : u.fullName;
      og2.appendChild(opt);
    });
    dSel.appendChild(og2);
  }
  if (prev) dSel.value = prev;
}

window.onQuickSelectStaff = (selectElem) => {
  const userId = selectElem.value;
  if (!userId) return;
  const opt = selectElem.options[selectElem.selectedIndex];
  const name = opt.getAttribute('data-name') || '';
  const pos = opt.getAttribute('data-position') || '';
  const staffType = opt.getAttribute('data-staff-type') || '';

  // Check if currentUser themselves
  if (currentUser && (String(currentUser.userId) === String(userId) || (currentUser.fullName && currentUser.fullName.trim() === name.trim()))) {
    Swal.fire({
      icon: 'info',
      title: 'แจ้งเตือน',
      text: 'ท่านเป็นผู้ยื่นคำขอหลักอยู่แล้ว ไม่จำเป็นต้องเพิ่มตนเองเป็นผู้ร่วมเดินทาง',
      timer: 2500,
      showConfirmButton: false
    });
    selectElem.value = '';
    return;
  }

  // Check if already added
  let alreadyAdded = false;
  document.querySelectorAll('.travel-traveler-row .traveler-name').forEach(inp => {
    if (inp.value.trim() === name.trim()) alreadyAdded = true;
  });

  if (alreadyAdded) {
    Swal.fire({
      icon: 'warning',
      title: 'แจ้งเตือน',
      text: `${name} อยู่ในรายชื่อผู้ร่วมเดินทางแล้ว`,
      timer: 2000,
      showConfirmButton: false
    });
    selectElem.value = '';
    return;
  }

  const cat = inferTravelerCategory(pos, staffType);
  window.addTravelerRow(name, pos, cat);
  selectElem.value = '';
};

window.onTravelerNameInput = (inputElem) => {
  const row = inputElem.closest('.travel-traveler-row');
  if (!row) return;
  const posInput = row.querySelector('.traveler-position');
  const catSelect = row.querySelector('.traveler-category');
  const val = (inputElem.value || '').trim();
  if (!val || !_allStaffCache) return;
  
  const matched = _allStaffCache.find(u => u && u.fullName && u.fullName.trim() === val);
  if (matched) {
    if (posInput) posInput.value = matched.position || '';
    if (catSelect) {
      catSelect.value = inferTravelerCategory(matched.position || '', matched.staffType || '');
      syncTravelExpenseGroups();
    }
  }
  if (typeof refreshPersonalCarOwnerDropdowns === 'function') {
    refreshPersonalCarOwnerDropdowns();
  }
};

window.onTravelerPositionInput = (inputElem) => {
  const row = inputElem.closest('.travel-traveler-row');
  if (!row) return;
  const catSelect = row.querySelector('.traveler-category');
  if (!catSelect || catSelect.dataset.manualCat === '1') return;
  const posVal = (inputElem.value || '').trim();
  if (!posVal) return;
  const inferred = inferTravelerCategory(posVal, '');
  if (catSelect.value !== inferred) {
    catSelect.value = inferred;
    syncTravelExpenseGroups();
  }
};

window.onTravelerCategoryChange = (selectElem) => {
  selectElem.dataset.manualCat = '1';
  const row = selectElem.closest('.travel-traveler-row');
  if (row) {
    const posInput = row.querySelector('.traveler-position');
    const catInfo = TRAVEL_POSITION_CATEGORIES.find(x => x.key === selectElem.value);
    const defaultPositions = TRAVEL_POSITION_CATEGORIES.map(x => x.defaultPosition).concat(TRAVEL_POSITION_CATEGORIES.map(x => x.label));
    if (posInput && catInfo && (!posInput.value.trim() || defaultPositions.includes(posInput.value.trim()))) {
      posInput.value = catInfo.defaultPosition;
    }
  }
  syncTravelExpenseGroups();
};

window.onTravelerCategoryChanged = () => {
  syncTravelExpenseGroups();
};

window.addTravelerRow = (name = '', position = '', category = '', focusName = false) => {
  const container = document.getElementById('travel-accompanied-list');
  if (!container) return;
  
  const resolvedCat = category || (position ? inferTravelerCategory(position, '') : 'teacher');
  const catOptionsHtml = TRAVEL_POSITION_CATEGORIES.map(cat =>
    `<option value="${cat.key}" ${cat.key === resolvedCat ? 'selected' : ''}>${escapeHtml(cat.label)}</option>`
  ).join('');

  const div = document.createElement('div');
  div.className = 'travel-traveler-row';
  div.style.cssText = 'display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin-top:6px; background:#fff; padding:8px; border:1px solid #e2e8f0; border-radius:7px;';
  
  div.innerHTML = `
    <input type="text" list="travel-staff-datalist" class="form-input traveler-name" placeholder="ชื่อ-นามสกุล (พิมพ์เอง หรือเลือกจากรายชื่อ)..." value="${escapeHtml(name)}" oninput="onTravelerNameInput(this)" autocomplete="off" style="flex: 2 1 200px; font-size:0.88rem; padding:7px 10px;">
    <input type="text" class="form-input traveler-position" placeholder="ระบุตำแหน่ง (เช่น ครู, นักเรียน ปวช.2, พนักงานขับรถ)..." value="${escapeHtml(position)}" oninput="onTravelerPositionInput(this)" style="flex: 1.3 1 170px; font-size:0.88rem; padding:7px 10px;">
    <select class="form-input traveler-category" onchange="onTravelerCategoryChange(this)" ${category ? 'data-manual-cat="1"' : ''} title="ประเภทตำแหน่งสำหรับคำนวณเบี้ยเลี้ยงและค่าที่พัก" style="flex: 1.4 1 190px; font-size:0.84rem; padding:7px 8px; background:#f8fafc; border-color:#cbd5e1;">
      ${catOptionsHtml}
    </select>
    <button type="button" class="btn btn-outline btn-sm" onclick="removeTravelerRow(this)" style="padding: 7px 10px; border-color:var(--danger); color:var(--danger); border-radius:6px; min-width:38px;" title="ลบผู้ร่วมเดินทาง">❌</button>
  `;
  container.appendChild(div);
  updateTravelersCount();
  if (focusName) {
    const nameEl = div.querySelector('.traveler-name');
    if (nameEl) nameEl.focus();
  }
};

window.removeTravelerRow = (button) => {
  const row = button.closest('.travel-traveler-row');
  if (row) row.remove();
  updateTravelersCount();
};

window.openStaffSelectionModal = async () => {
  await loadStaffCache();
  if (!_allStaffCache || _allStaffCache.length === 0) {
    Swal.fire('ข้อผิดพลาด', 'ไม่สามารถโหลดรายชื่อบุคลากรได้ในขณะนี้', 'error');
    return;
  }

  // Get currently selected names
  const currentNames = new Set();
  document.querySelectorAll('.travel-traveler-row .traveler-name').forEach(inp => {
    if (inp.value.trim()) currentNames.add(inp.value.trim());
  });

  const staffItemsHtml = _allStaffCache.map(u => {
    const isMe = currentUser && (String(currentUser.userId) === String(u.userId) || (currentUser.fullName && currentUser.fullName.trim() === u.fullName.trim()));
    const isChecked = currentNames.has(u.fullName.trim());
    const disabledAttr = isMe ? 'disabled' : '';
    const badgeText = isMe ? '<span style="color:#ef4444; font-size:0.75rem; margin-left:6px; font-weight:bold;">(ผู้ยื่นคำขอหลัก)</span>' : '';
    
    return `
      <label class="staff-modal-item" style="display:flex; align-items:center; gap:10px; padding:10px 14px; border-bottom:1px solid #f1f5f9; cursor:${isMe ? 'not-allowed' : 'pointer'}; background:${isChecked ? '#f0fdf4' : '#ffffff'}; transition: background 0.15s ease;">
        <input type="checkbox" class="staff-modal-checkbox" value="${u.userId}" data-name="${escapeHtml(u.fullName)}" data-position="${escapeHtml(u.position || '')}" data-staff-type="${escapeHtml(u.staffType || '')}" ${isChecked ? 'checked' : ''} ${disabledAttr} style="width:18px; height:18px; accent-color:#0284c7; cursor:pointer;" onchange="this.closest('.staff-modal-item').style.background = this.checked ? '#f0fdf4' : '#ffffff';">
        <div style="text-align:left; flex:1;">
          <div style="font-weight:600; color:#1e293b; font-size:0.9rem;">${escapeHtml(u.fullName)} ${badgeText}</div>
          <div style="font-size:0.8rem; color:#64748b; margin-top:2px;">${escapeHtml(u.position || 'บุคลากร')} ${u.staffType ? `• ${escapeHtml(u.staffType)}` : ''}</div>
        </div>
      </label>
    `;
  }).join('');

  const modalHtml = `
    <div style="text-align:left; margin-bottom:12px;">
      <input type="text" id="staff-modal-search" class="form-input" placeholder="🔍 พิมพ์ค้นหาชื่อ หรือตำแหน่ง..." style="width:100%; box-sizing:border-box; padding:9px 12px; font-size:0.9rem; border-radius:8px; border:1px solid #cbd5e1;" oninput="filterStaffModalList(this.value)">
    </div>
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; font-size:0.85rem; color:#64748b;">
      <span id="staff-modal-count">บุคลากรทั้งหมด ${_allStaffCache.length} ท่าน</span>
      <div style="display:flex; gap:6px;">
        <button type="button" class="btn btn-outline btn-xs" onclick="toggleAllStaffModal(true)" style="padding:4px 8px; font-size:0.75rem;">เลือกทั้งหมด</button>
        <button type="button" class="btn btn-outline btn-xs" onclick="toggleAllStaffModal(false)" style="padding:4px 8px; font-size:0.75rem;">ล้างการเลือก</button>
      </div>
    </div>
    <div id="staff-modal-list" style="max-height:360px; overflow-y:auto; border:1px solid #e2e8f0; border-radius:8px; background:#fff; text-align:left;">
      ${staffItemsHtml}
    </div>
  `;

  const result = await Swal.fire({
    title: '👥 เลือกบุคลากรผู้ร่วมเดินทาง',
    html: modalHtml,
    width: '620px',
    showCancelButton: true,
    confirmButtonText: '✅ บันทึกผู้ร่วมเดินทางที่เลือก',
    cancelButtonText: 'ยกเลิก',
    confirmButtonColor: '#0284c7',
    focusConfirm: false,
    preConfirm: () => {
      const selectedStaff = [];
      document.querySelectorAll('.staff-modal-checkbox:checked').forEach(cb => {
        if (!cb.disabled) {
          selectedStaff.push({
            userId: cb.value,
            name: cb.getAttribute('data-name'),
            position: cb.getAttribute('data-position'),
            staffType: cb.getAttribute('data-staff-type') || ''
          });
        }
      });
      return selectedStaff;
    }
  });

  if (result.isConfirmed && result.value) {
    const selectedList = result.value;
    
    // Preserve any existing manually typed rows (students, drivers, etc.) that don't match any staff
    const manualRows = [];
    document.querySelectorAll('.travel-traveler-row').forEach(row => {
      const name = row.querySelector('.traveler-name')?.value?.trim();
      const pos = row.querySelector('.traveler-position')?.value?.trim();
      const cat = row.querySelector('.traveler-category')?.value || '';
      if ((name || pos) && !_allStaffCache.some(u => u.fullName === name)) {
        manualRows.push({ name: name || '', position: pos || '', category: cat });
      }
    });

    const container = document.getElementById('travel-accompanied-list');
    if (container) {
      container.innerHTML = '';
      selectedList.forEach(s => {
        const cat = inferTravelerCategory(s.position, s.staffType);
        window.addTravelerRow(s.name, s.position, cat);
      });
      manualRows.forEach(m => {
        window.addTravelerRow(m.name, m.position, m.category);
      });
      updateTravelersCount();
    }
  }
};

window.filterStaffModalList = (term) => {
  const filter = (term || '').trim().toLowerCase();
  let visibleCount = 0;
  document.querySelectorAll('#staff-modal-list .staff-modal-item').forEach(item => {
    const text = item.textContent.toLowerCase();
    if (text.includes(filter)) {
      item.style.display = 'flex';
      visibleCount++;
    } else {
      item.style.display = 'none';
    }
  });
  const countEl = document.getElementById('staff-modal-count');
  if (countEl) countEl.textContent = `แสดง ${visibleCount} ท่าน`;
};

window.toggleAllStaffModal = (select) => {
  document.querySelectorAll('#staff-modal-list .staff-modal-item').forEach(item => {
    if (item.style.display !== 'none') {
      const cb = item.querySelector('.staff-modal-checkbox');
      if (cb && !cb.disabled) {
        cb.checked = select;
        item.style.background = select ? '#f0fdf4' : '#ffffff';
      }
    }
  });
};

function updateTravelersCount() {
  const rows = document.querySelectorAll('.travel-traveler-row').length;
  const totalPeople = rows + 1;
  const peopAllow = document.getElementById('travel-people-allowance');
  const peopRent = document.getElementById('travel-people-rent');
  if (peopAllow) peopAllow.value = totalPeople;
  if (peopRent) peopRent.value = totalPeople;
  syncTravelExpenseGroups();
  if (typeof refreshPersonalCarOwnerDropdowns === 'function') {
    refreshPersonalCarOwnerDropdowns();
  }
}

// ============================================================
// MULTI-LEG TRAVEL VEHICLE SYSTEM
// Each leg has its own vehicle type and input fields
// ============================================================
let _travelLegCounter = 0;
let _editingTravelId = null;

const VEHICLE_OPTIONS = `
  <option value="">-- เลือกพาหนะ --</option>
  <optgroup label="✈ ยานพาหนะที่ใช้ตั๋ว">
    <option value="plane">✈️ เครื่องบิน</option>
    <option value="train">🚂 รถไฟ</option>
    <option value="bus">🚌 รถโดยสารประจำทาง</option>
  </optgroup>
  <optgroup label="🚕 ค่าโดยสาร/จ้าง">
    <option value="taxi">🚕 แท็กซี่ / รถรับจ้าง</option>
    <option value="van">🚐 รถตู้โดยสาร</option>
    <option value="boat">⛵ เรือ</option>
    <option value="other_transport">🚗 พาหนะอื่นๆ</option>
  </optgroup>
  <optgroup label="🚗 รถราชการ / ส่วนตัว">
    <option value="gov_car">🚌 รถวิทยาลัย</option>
    <option value="personal_car">🚗 รถส่วนตัว</option>
  </optgroup>
`;

window.addTravelLeg = (legData = null) => {
  const container = document.getElementById('travel-legs-container');
  if (!container) return;
  const id = ++_travelLegCounter;

  const card = document.createElement('div');
  card.id = `tleg-${id}`;
  card.style.cssText = 'border:1px solid #e2e8f0; border-radius:10px; padding:14px; background:#f8fafc; position:relative;';
  card.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; flex-wrap:wrap; gap:8px;">
      <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
        <span style="font-size:0.82rem; font-weight:700; color:#334155; background:#dbeafe; padding:3px 10px; border-radius:20px;">เส้นทางที่ ${id}</span>
        <select class="form-input leg-vehicle-select" style="padding:5px 12px; font-size:0.83rem; width:auto;"
          onchange="onLegVehicleChange(${id})">
          ${VEHICLE_OPTIONS}
        </select>
      </div>
      <button type="button" class="btn btn-outline btn-xs" onclick="removeTravelLeg(${id})"
        style="border-color:var(--danger); color:var(--danger); white-space:nowrap;">❌ ลบเส้นทางนี้</button>
    </div>
    <div id="tleg-fields-${id}" style="min-height:40px; color:#94a3b8; font-size:0.85rem;">
      ← กรุณาเลือกพาหนะก่อน
    </div>
    <div style="text-align:right; margin-top:10px; font-weight:700; color:#0f766e; font-size:0.95rem;">
      ยอดย่อย: <span id="tleg-sub-${id}">0.00</span> บาท
      <input type="hidden" id="tleg-val-${id}" value="0">
    </div>
  `;
  container.appendChild(card);

  if (legData && legData.type) {
    const sel = card.querySelector('.leg-vehicle-select');
    if (sel) {
      sel.value = legData.type;
      onLegVehicleChange(id);
      setTimeout(() => {
        const cardEl = document.getElementById(`tleg-${id}`);
        if (cardEl) {
          if (legData.from && cardEl.querySelector('.leg-from')) cardEl.querySelector('.leg-from').value = legData.from;
          if (legData.to && cardEl.querySelector('.leg-to')) cardEl.querySelector('.leg-to').value = legData.to;
          if (legData.departDatetime && cardEl.querySelector('.leg-depart')) cardEl.querySelector('.leg-depart').value = legData.departDatetime;
          if (legData.returnDatetime && cardEl.querySelector('.leg-return')) cardEl.querySelector('.leg-return').value = legData.returnDatetime;
          if (legData.priceGo !== undefined && cardEl.querySelector('.leg-price-go')) cardEl.querySelector('.leg-price-go').value = legData.priceGo;
          if (legData.priceBack !== undefined && cardEl.querySelector('.leg-price-back')) cardEl.querySelector('.leg-price-back').value = legData.priceBack;
          if (legData.note && cardEl.querySelector('.leg-note')) cardEl.querySelector('.leg-note').value = legData.note;
          if (legData.owner && cardEl.querySelector('.leg-owner')) {
            const ownerSel = cardEl.querySelector('.leg-owner');
            if (![...ownerSel.options].some(o => o.value === legData.owner)) {
              const opt = document.createElement('option');
              opt.value = legData.owner;
              opt.textContent = legData.owner;
              ownerSel.appendChild(opt);
            }
            ownerSel.value = legData.owner;
          }
          if (legData.plate && cardEl.querySelector('.leg-plate')) cardEl.querySelector('.leg-plate').value = legData.plate;
          if (legData.km !== undefined && cardEl.querySelector('.leg-km')) cardEl.querySelector('.leg-km').value = legData.km;
          if (legData.roundtrip !== undefined && cardEl.querySelector('.leg-roundtrip')) cardEl.querySelector('.leg-roundtrip').checked = !!legData.roundtrip;
          if (legData.mode) setLegMode(id, legData.mode);
          if (legData.loanAmount !== undefined && cardEl.querySelector('.leg-loan-amount')) cardEl.querySelector('.leg-loan-amount').value = legData.loanAmount;
          calcLegCost(id);
        }
      }, 0);
    }
  }

  calcAllLegsTotal();
};

window.removeTravelLeg = (id) => {
  const el = document.getElementById(`tleg-${id}`);
  if (el) el.remove();
  calcAllLegsTotal();
};

window.onLegVehicleChange = (id) => {
  const select = document.querySelector(`#tleg-${id} .leg-vehicle-select`);
  if (!select) return;
  const type = select.value;
  const fieldsEl = document.getElementById(`tleg-fields-${id}`);
  if (!fieldsEl) return;

  // Group A: ticket-based (plane, train, bus)
  if (['plane','train','bus'].includes(type)) {
    const label = type === 'plane' ? 'ราคาตั๋วเครื่องบิน' : type === 'train' ? 'ราคาตั๋วรถไฟ' : 'ราคาตั๋วรถโดยสาร';
    fieldsEl.innerHTML = `
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px; margin-bottom:10px;">
        <div><label style="font-size:0.78rem;font-weight:600;color:#64748b;">ต้นทาง</label>
          <input type="text" class="form-input form-input-sm leg-from" placeholder="เช่น น่าน"></div>
        <div><label style="font-size:0.78rem;font-weight:600;color:#64748b;">ปลายทาง</label>
          <input type="text" class="form-input form-input-sm leg-to" placeholder="เช่น กรุงเทพฯ"></div>
      </div>
      <div style="display:grid; grid-template-columns:1fr 1fr 1fr 1fr; gap:12px;">
        <div><label style="font-size:0.78rem;font-weight:600;color:#64748b;">วัน-เวลาออก (ไป)</label>
          <input type="datetime-local" class="form-input form-input-sm leg-depart"></div>
        <div><label style="font-size:0.78rem;font-weight:600;color:#64748b;">${label} ขาไป (บาท)</label>
          <input type="number" class="form-input form-input-sm leg-price-go" placeholder="0" min="0" oninput="calcLegCost(${id})"></div>
        <div><label style="font-size:0.78rem;font-weight:600;color:#64748b;">วัน-เวลากลับ</label>
          <input type="datetime-local" class="form-input form-input-sm leg-return"></div>
        <div><label style="font-size:0.78rem;font-weight:600;color:#64748b;">${label} ขากลับ (บาท)</label>
          <input type="number" class="form-input form-input-sm leg-price-back" placeholder="0" min="0" oninput="calcLegCost(${id})"></div>
      </div>`;

  // Group B: fare/hire (taxi, van, boat, other)
  } else if (['taxi','van','boat','other_transport'].includes(type)) {
    const typeName = {taxi:'แท็กซี่/รถรับจ้าง', van:'รถตู้โดยสาร', boat:'เรือ', other_transport:'พาหนะอื่นๆ'}[type];
    const isTaxi   = type === 'taxi';
    // Taxi gets 200 default; others start at 0
    const defaultAmt = isTaxi ? 200 : 0;
    fieldsEl.innerHTML = `
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px; margin-bottom:10px;">
        <div><label style="font-size:0.78rem;font-weight:600;color:#64748b;">ต้นทาง</label>
          <input type="text" class="form-input form-input-sm leg-from" placeholder="เช่น สนามบินสุวรรณภูมิ"></div>
        <div><label style="font-size:0.78rem;font-weight:600;color:#64748b;">ปลายทาง</label>
          <input type="text" class="form-input form-input-sm leg-to" placeholder="เช่น โรงแรม / ที่พัก"></div>
      </div>
      <div style="display:grid; grid-template-columns:1fr auto; gap:12px; align-items:end; margin-bottom:${isTaxi ? '8' : '0'}px;">
        <div><label style="font-size:0.78rem;font-weight:600;color:#64748b;">หมายเหตุ</label>
          <input type="text" class="form-input form-input-sm leg-note" id="tleg-note-${id}"
            placeholder="ระบุรายละเอียด..."></div>
        <div><label style="font-size:0.78rem;font-weight:600;color:#64748b;">ค่าโดยสาร${typeName} (บาท)</label>
          <input type="number" class="form-input form-input-sm leg-amount" value="${defaultAmt}"
            min="0" oninput="calcLegCost(${id})">
          ${isTaxi ? `<div style="font-size:0.73rem;color:#64748b;margin-top:3px;">อัตราเหมาเที่ยวละ 200 บาท</div>` : ''}
        </div>
      </div>
      ${isTaxi ? `
      <div style="display:flex; align-items:center; gap:8px; background:#fefce8; border:1px solid #fde68a; border-radius:6px; padding:8px 12px;">
        <input type="checkbox" id="tleg-luggage-${id}" onchange="onLuggageChange(${id})"
          style="width:16px;height:16px;cursor:pointer;accent-color:#f59e0b;">
        <label for="tleg-luggage-${id}" style="font-size:0.82rem;font-weight:600;color:#92400e;cursor:pointer;margin:0;">
          🧳 มีสัมภาระในการเดินทาง
        </label>
        <span style="font-size:0.75rem;color:#b45309;">(จะบันทึกหมายเหตุให้อัตโนมัติ)</span>
      </div>` : ''}`;
    // Auto-calculate immediately for taxi
    if (isTaxi) calcLegCost(id);



  // Group C: gov_car — km calc OR advance loan
  } else if (type === 'gov_car') {
    fieldsEl.innerHTML = `
      <div style="display:flex; gap:0; margin-bottom:12px; border:1px solid #cbd5e1; border-radius:8px; overflow:hidden; width:fit-content;">
        <button type="button" id="tleg-mbtn-calc-${id}" onclick="setLegMode(${id},'calc')"
          style="padding:6px 16px;font-size:0.8rem;font-weight:600;background:#3b82f6;color:#fff;border:none;cursor:pointer;">
          📏 คำนวณจากระยะทาง
        </button>
        <button type="button" id="tleg-mbtn-loan-${id}" onclick="setLegMode(${id},'loan')"
          style="padding:6px 16px;font-size:0.8rem;font-weight:600;background:#f1f5f9;color:#475569;border:none;cursor:pointer;border-left:1px solid #cbd5e1;">
          💵 ระบุยอดยืมล่วงหน้า
        </button>
      </div>
      <!-- calc sub-panel -->
      <div id="tleg-calc-${id}">
        <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:12px; margin-bottom:10px;">
          <div><label style="font-size:0.78rem;font-weight:600;color:#64748b;">ต้นทาง</label>
            <input type="text" class="form-input form-input-sm leg-from" placeholder="เช่น น่าน"></div>
          <div><label style="font-size:0.78rem;font-weight:600;color:#64748b;">ปลายทาง</label>
            <input type="text" class="form-input form-input-sm leg-to" placeholder="เช่น เชียงใหม่"></div>
          <div><label style="font-size:0.78rem;font-weight:600;color:#64748b;">ระยะทางรวม (กม.)</label>
            <input type="number" class="form-input form-input-sm leg-km" placeholder="0" min="0" oninput="calcLegCost(${id})"></div>
        </div>
        <div style="font-size:0.8rem;color:#64748b;">
          อัตรา 4 บาท/กม. &nbsp;
          <label><input type="checkbox" class="leg-roundtrip" checked onchange="calcLegCost(${id})"> คิดไป-กลับ (×2)</label>
        </div>
      </div>
      <!-- loan sub-panel -->
      <div id="tleg-loan-${id}" style="display:none;">
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px; margin-bottom:10px;">
          <div><label style="font-size:0.78rem;font-weight:600;color:#64748b;">ต้นทาง</label>
            <input type="text" class="form-input form-input-sm leg-from-loan" placeholder="เช่น น่าน"></div>
          <div><label style="font-size:0.78rem;font-weight:600;color:#64748b;">ปลายทาง</label>
            <input type="text" class="form-input form-input-sm leg-to-loan" placeholder="เช่น เชียงใหม่"></div>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px;">
          <div><label style="font-size:0.78rem;font-weight:600;color:#64748b;">หมายเหตุ / วัตถุประสงค์</label>
            <input type="text" class="form-input form-input-sm leg-note-loan" placeholder="เช่น ค่าน้ำมันเชื้อเพลิงรถวิทยาลัย"></div>
          <div><label style="font-size:0.78rem;font-weight:600;color:#64748b;">ยอดยืมล่วงหน้า (บาท)</label>
            <input type="number" class="form-input form-input-sm leg-loan-amount" placeholder="0" min="0" oninput="calcLegCost(${id})"></div>
        </div>
      </div>`;

  // Group D: personal_car — owner, plate & km calc (configurable rate)
  } else if (type === 'personal_car') {
    const kmRate = getPersonalCarRatePerKm();
    const ownerOptions = buildTravelerOwnerOptionsHtml('');
    const tab1Cars = collectTab1PersonalCars();
    const defaultCar = tab1Cars.length > 0 ? tab1Cars[0] : null;
    fieldsEl.innerHTML = `
      <div style="display:grid; grid-template-columns:1.3fr 1fr; gap:12px; margin-bottom:10px; background:#fffbeb; border:1px solid #fde68a; padding:10px; border-radius:7px;">
        <div><label style="font-size:0.78rem;font-weight:600;color:#92400e;">👤 เจ้าของรถส่วนตัว / ผู้ขอเบิกค่าชดเชย</label>
          <select class="form-input form-input-sm leg-owner" style="background:#fff;" onchange="onLegPersonalOwnerChange(${id})">${ownerOptions}</select></div>
        <div><label style="font-size:0.78rem;font-weight:600;color:#92400e;">🚘 เลขทะเบียนรถส่วนตัว</label>
          <input type="text" class="form-input form-input-sm leg-plate" placeholder="เช่น กข 1234 น่าน" value="${escapeHtml(defaultCar ? defaultCar.plate : '')}"></div>
      </div>
      <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:12px; margin-bottom:10px;">
        <div><label style="font-size:0.78rem;font-weight:600;color:#64748b;">ต้นทาง</label>
          <input type="text" class="form-input form-input-sm leg-from" placeholder="เช่น น่าน"></div>
        <div><label style="font-size:0.78rem;font-weight:600;color:#64748b;">ปลายทาง</label>
          <input type="text" class="form-input form-input-sm leg-to" placeholder="เช่น เชียงใหม่"></div>
        <div><label style="font-size:0.78rem;font-weight:600;color:#64748b;display:flex;justify-content:space-between;align-items:center;gap:4px;"><span>ระยะทางเที่ยวเดียว (กม.)</span><a href="https://dohgis.doh.go.th/dohtotravel/" target="_blank" rel="noopener noreferrer" style="color:#0284c7;font-size:0.72rem;text-decoration:underline;font-weight:700;">🗺️ DOHGIS</a></label>
          <input type="number" class="form-input form-input-sm leg-km" placeholder="0" min="0" oninput="calcLegCost(${id})"></div>
      </div>
      <div style="font-size:0.8rem;color:#64748b;">
        อัตรา <strong style="color:#0f766e;">${kmRate} บาท/กม.</strong> &nbsp;
        <label><input type="checkbox" class="leg-roundtrip" checked onchange="calcLegCost(${id})"> คิดไป-กลับ (×2)</label>
      </div>`;
    if (defaultCar && defaultCar.owner) {
      const oSel = fieldsEl.querySelector('.leg-owner');
      if (oSel) oSel.value = defaultCar.owner;
    }

  } else {
    fieldsEl.innerHTML = '<span style="color:#94a3b8;font-size:0.85rem;">← กรุณาเลือกพาหนะก่อน</span>';
  }

  calcLegCost(id);
  if (typeof syncDohTab2Visibility === 'function') syncDohTab2Visibility();
};

// Toggle mode for gov_car leg: 'calc' or 'loan'
window.setLegMode = (id, mode) => {
  const calcEl  = document.getElementById(`tleg-calc-${id}`);
  const loanEl  = document.getElementById(`tleg-loan-${id}`);
  const btnCalc = document.getElementById(`tleg-mbtn-calc-${id}`);
  const btnLoan = document.getElementById(`tleg-mbtn-loan-${id}`);
  if (!calcEl || !loanEl) return;
  if (mode === 'calc') {
    calcEl.style.display = 'block'; loanEl.style.display = 'none';
    if (btnCalc) { btnCalc.style.background='#3b82f6'; btnCalc.style.color='#fff'; }
    if (btnLoan) { btnLoan.style.background='#f1f5f9'; btnLoan.style.color='#475569'; }
  } else {
    calcEl.style.display = 'none'; loanEl.style.display = 'block';
    if (btnLoan) { btnLoan.style.background='#3b82f6'; btnLoan.style.color='#fff'; }
    if (btnCalc) { btnCalc.style.background='#f1f5f9'; btnCalc.style.color='#475569'; }
  }
  calcLegCost(id);
};

window.calcLegCost = (id) => {
  const card   = document.getElementById(`tleg-${id}`);
  const valEl  = document.getElementById(`tleg-val-${id}`);
  const subTxt = document.getElementById(`tleg-sub-${id}`);
  if (!card || !valEl) return;

  const select = card.querySelector('.leg-vehicle-select');
  const type   = select ? select.value : '';
  let total    = 0;

  if (['plane','train','bus'].includes(type)) {
    const go   = parseFloat(card.querySelector('.leg-price-go')?.value)   || 0;
    const back = parseFloat(card.querySelector('.leg-price-back')?.value)  || 0;
    total = go + back;
  } else if (['taxi','van','boat','other_transport'].includes(type)) {
    total = parseFloat(card.querySelector('.leg-amount')?.value) || 0;
  } else if (type === 'gov_car') {
    const calcPanel = document.getElementById(`tleg-calc-${id}`);
    if (calcPanel && calcPanel.style.display !== 'none') {
      const km       = parseFloat(card.querySelector('.leg-km')?.value) || 0;
      const rt       = card.querySelector('.leg-roundtrip')?.checked;
      total          = km * 4 * (rt ? 2 : 1);
    } else {
      total = parseFloat(card.querySelector('.leg-loan-amount')?.value) || 0;
    }
  } else if (type === 'personal_car') {
    const km  = parseFloat(card.querySelector('.leg-km')?.value) || 0;
    const rt  = card.querySelector('.leg-roundtrip')?.checked;
    const kmRate = getPersonalCarRatePerKm();
    total     = round2(km * kmRate * (rt ? 2 : 1));
  }

  valEl.value = total;
  if (subTxt) subTxt.textContent = total.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  calcAllLegsTotal();
};

// Handle luggage checkbox for taxi: auto-append/remove note
window.onLuggageChange = (id) => {
  const checkbox = document.getElementById(`tleg-luggage-${id}`);
  const noteInput = document.getElementById(`tleg-note-${id}`);
  if (!checkbox || !noteInput) return;
  const LUGGAGE_TAG = 'มีสัมภาระในการเดินทาง';
  if (checkbox.checked) {
    // Append tag if not already present
    const current = noteInput.value.trim();
    if (!current.includes(LUGGAGE_TAG)) {
      noteInput.value = current ? `${current}, ${LUGGAGE_TAG}` : LUGGAGE_TAG;
    }
  } else {
    // Remove tag
    noteInput.value = noteInput.value.replace(`, ${LUGGAGE_TAG}`, '').replace(LUGGAGE_TAG, '').trim().replace(/^,\s*/, '');
  }
};

window.calcAllLegsTotal = () => {

  let grand = 0;
  document.querySelectorAll('[id^="tleg-val-"]').forEach(el => {
    grand += parseFloat(el.value) || 0;
  });
  const grandTxt = document.getElementById('travel-legs-grand-txt');
  const grandHid = document.getElementById('travel-legs-grand');
  if (grandTxt) grandTxt.textContent = grand.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (grandHid) grandHid.value = grand;
  calculateExpenses();
};

// Legacy stubs (kept for any old references)
window.addRouteRow = () => {};
window.removeRouteRow = () => {};
window.addTicketLeg = () => {};
window.removeTicketLeg = () => {};
window.calcTicketTotal = () => {};
window.onVehicleTypeChange = () => {};
window.calcDistanceCost = () => {};
window.setVehicleMode = () => {};
let _vehicleMode = 'calc';
let ticketLegCounter = 0;


// ============================================================
// MIXED VEHICLE SELECTION & PERSONAL CARS OWNER/PLATE SYSTEM
// ============================================================
function getPersonalCarRatePerKm() {
  const raw = settings && settings.personal_car_rate_per_km;
  const val = parseFloat(raw);
  return (!isNaN(val) && val >= 0) ? val : 4;
}
window.getPersonalCarRatePerKm = getPersonalCarRatePerKm;

function getAllTravelerNamesList() {
  const list = [];
  const reqName = (document.getElementById('travel-requester-name')?.value || (currentUser && currentUser.fullName) || '').trim();
  if (reqName) {
    list.push({ name: reqName, label: `${reqName} (ผู้ยื่นคำขอ)` });
  }
  document.querySelectorAll('.travel-traveler-row').forEach(row => {
    const name = (row.querySelector('.traveler-name')?.value || '').trim();
    const pos = (row.querySelector('.traveler-position')?.value || '').trim();
    if (name && !list.some(x => x.name === name)) {
      list.push({ name, label: pos ? `${name} (${pos})` : name });
    }
  });
  return list;
}

function buildTravelerOwnerOptionsHtml(selectedName = '') {
  const list = getAllTravelerNamesList();
  let html = '<option value="">-- เลือกเจ้าของรถจากผู้เดินทาง --</option>';
  let hasSelected = false;
  list.forEach(item => {
    const sel = item.name === selectedName ? 'selected' : '';
    if (sel) hasSelected = true;
    html += `<option value="${escapeHtml(item.name)}" ${sel}>${escapeHtml(item.label)}</option>`;
  });
  if (selectedName && !hasSelected) {
    html += `<option value="${escapeHtml(selectedName)}" selected>${escapeHtml(selectedName)}</option>`;
  }
  return html;
}

window.getSelectedVehicleTypes = () => {
  const usePublic = !!document.getElementById('travel-vtype-public')?.checked;
  const useGov = !!document.getElementById('travel-vtype-gov')?.checked;
  const usePersonal = !!document.getElementById('travel-vtype-personal')?.checked;
  const vehicleTypes = [];
  if (useGov) vehicleTypes.push('gov');
  if (usePersonal) vehicleTypes.push('personal');
  if (vehicleTypes.length === 0) vehicleTypes.push('public');
  let vehicleType = 'public';
  if (useGov && usePersonal) vehicleType = 'gov+personal';
  else if (useGov) vehicleType = 'gov';
  else if (usePersonal) vehicleType = 'personal';
  return { usePublic, useGov, usePersonal, vehicleType, vehicleTypes };
};

window.onVehicleCheckboxChange = (changedVal) => {
  const cbPublic = document.getElementById('travel-vtype-public');
  const cbGov = document.getElementById('travel-vtype-gov');
  const cbPersonal = document.getElementById('travel-vtype-personal');
  if (!cbPublic || !cbGov || !cbPersonal) return;

  if (changedVal === 'public' && cbPublic.checked) {
    cbGov.checked = false;
    cbPersonal.checked = false;
  } else if ((changedVal === 'gov' && cbGov.checked) || (changedVal === 'personal' && cbPersonal.checked)) {
    cbPublic.checked = false;
  }

  if (!cbPublic.checked && !cbGov.checked && !cbPersonal.checked) {
    cbPublic.checked = true;
  }
  toggleVehicleFields();
};

let _dohDistanceReport = null;

function renderDohReportStatusUI() {
  syncDohTab2Visibility();
  const statusEls = [document.getElementById('travel-doh-report-status'), document.getElementById('travel-doh-tab2-status')].filter(Boolean);
  const guideEls = [document.getElementById('travel-doh-guidance-msg'), document.getElementById('travel-doh-tab2-guidance')].filter(Boolean);
  const removeBtns = [document.getElementById('travel-doh-report-remove'), document.getElementById('travel-doh-tab2-remove')].filter(Boolean);

  if (_dohDistanceReport && _dohDistanceReport.dataUrl) {
    removeBtns.forEach(b => { b.style.display = 'inline-block'; });
    guideEls.forEach(g => {
      g.style.background = '#dcfce7';
      g.style.borderColor = '#86efac';
      g.style.color = '#166534';
      g.innerHTML = '✅ <strong>แนบรายงานระยะทางเรียบร้อยแล้ว</strong> — ระบบจะพิมพ์รายงานนี้แนบท้ายเอกสารขออนุญาตและสัญญายืมให้อัตโนมัติ';
    });
    const isPdf = (_dohDistanceReport.mimeType || '').includes('pdf');
    const html = `
      <div style="display:flex; align-items:center; gap:10px; background:#f8fafc; border:1px solid #cbd5e1; border-radius:6px; padding:8px 10px;">
        <span style="font-size:1.1rem;">${isPdf ? '📄' : '🖼️'}</span>
        <span style="font-weight:600; color:#0f172a; flex:1; word-break:break-all;">${escapeHtml(_dohDistanceReport.fileName || 'doh-distance-report')}</span>
        ${!isPdf ? `<img src="${_dohDistanceReport.dataUrl}" alt="preview" style="height:42px; border-radius:4px; border:1px solid #cbd5e1;">` : '<span style="font-size:0.75rem; color:#0284c7; font-weight:600;">PDF พร้อมพิมพ์</span>'}
      </div>
    `;
    statusEls.forEach(s => { s.innerHTML = html; });
  } else {
    removeBtns.forEach(b => { b.style.display = 'none'; });
    guideEls.forEach(g => {
      g.style.background = '#ffedd5';
      g.style.borderColor = '#fed7aa';
      g.style.color = '#9a3412';
      g.innerHTML = '📌 <strong>คำแนะนำ:</strong> คลิกเปิดลิงก์ <a href="https://dohgis.doh.go.th/dohtotravel/" target="_blank" rel="noopener noreferrer" style="color:#0369a1; font-weight:700; text-decoration:underline;">dohgis.doh.go.th/dohtotravel</a> เพื่อเช็คระยะทางมากรอกในช่องด้านบน และ <strong>แนบไฟล์รายงานระยะทาง (PDF หรือรูปภาพ)</strong> ที่นี่ก่อนยื่นคำขอ (รายงานจะถูกพิมพ์แนบท้ายเอกสารขออนุญาตและสัญญายืมโดยอัตโนมัติ)';
    });
    statusEls.forEach(s => { s.innerHTML = '<span style="color:#b45309; font-size:0.78rem;">⚠️ ยังไม่ได้แนบไฟล์รายงานระยะทางจากระบบกรมทางหลวง</span>'; });
  }
}

function syncDohTab2Visibility() {
  const tab2Box = document.getElementById('travel-doh-tab2-box');
  if (!tab2Box) return;
  const { usePersonal } = getSelectedVehicleTypes();
  const hasPersonalLeg = Array.from(document.querySelectorAll('#travel-legs-container .leg-vehicle-select')).some(s => s.value === 'personal_car');
  tab2Box.style.display = (usePersonal || hasPersonalLeg) ? 'block' : 'none';
}

window.handleDohReportFileChange = (input) => {
  const file = input && input.files && input.files[0];
  if (!file) return;
  const maxBytes = 5 * 1024 * 1024;
  if (file.size > maxBytes) {
    Swal.fire('ไฟล์มีขนาดใหญ่เกินไป', 'กรุณาแนบไฟล์ขนาดไม่เกิน 5 MB', 'warning');
    input.value = '';
    return;
  }
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  const isImg = file.type.startsWith('image/');
  if (!isPdf && !isImg) {
    Swal.fire('รูปแบบไฟล์ไม่รองรับ', 'กรุณาแนบไฟล์ PDF หรือรูปภาพ (JPG/PNG) เท่านั้น', 'warning');
    input.value = '';
    return;
  }

  const reader = new FileReader();
  reader.onload = (ev) => {
    const rawDataUrl = ev.target.result;
    if (isPdf) {
      _dohDistanceReport = { fileName: file.name, mimeType: 'application/pdf', dataUrl: rawDataUrl };
      renderDohReportStatusUI();
    } else {
      const img = new Image();
      img.onload = () => {
        const maxW = 1600;
        let w = img.width, h = img.height;
        if (w > maxW) { h = Math.round(h * (maxW / w)); w = maxW; }
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        const compressed = canvas.toDataURL('image/jpeg', 0.85);
        _dohDistanceReport = { fileName: file.name, mimeType: 'image/jpeg', dataUrl: compressed };
        renderDohReportStatusUI();
      };
      img.src = rawDataUrl;
    }
  };
  reader.readAsDataURL(file);
};

window.removeDohReportFile = () => {
  _dohDistanceReport = null;
  const inp1 = document.getElementById('travel-doh-report-file');
  const inp2 = document.getElementById('travel-doh-tab2-file');
  if (inp1) inp1.value = '';
  if (inp2) inp2.value = '';
  renderDohReportStatusUI();
};

window.toggleVehicleFields = () => {
  const { useGov, usePersonal } = getSelectedVehicleTypes();
  const extra = document.getElementById('travel-vehicle-extra-fields');
  const govPanel = document.getElementById('travel-gov-car-panel');
  const personalPanel = document.getElementById('travel-personal-cars-panel');

  if (extra) extra.style.display = (useGov || usePersonal) ? 'flex' : 'none';
  if (govPanel) govPanel.style.display = useGov ? 'block' : 'none';
  if (personalPanel) personalPanel.style.display = usePersonal ? 'block' : 'none';

  if (usePersonal) {
    const listEl = document.getElementById('travel-personal-cars-list');
    if (listEl && listEl.querySelectorAll('.personal-car-row').length === 0) {
      const reqName = (document.getElementById('travel-requester-name')?.value || (currentUser && currentUser.fullName) || '').trim();
      addPersonalCarRow(reqName, '');
    }
  }
  if (typeof syncTravelExpenseGroups === 'function') {
    syncTravelExpenseGroups();
  }
  updateVehicleAssignmentSummary();
  syncDohTab2Visibility();
};

function getGovCarDriverInfo() {
  const useGov = !!document.getElementById('travel-vtype-gov')?.checked;
  const driverName = (document.getElementById('travel-vehicle-driver')?.value || '').trim();
  const claimEl = document.getElementById('travel-driver-claim-expenses');
  const claimChecked = claimEl ? claimEl.checked : true;
  return {
    useGov,
    driverName,
    includeDriverExpenses: useGov && !!driverName && claimChecked
  };
}

window.onSelectGovDriverQuick = (sel) => {
  if (!sel || !sel.value) return;
  const inp = document.getElementById('travel-vehicle-driver');
  if (inp) inp.value = sel.value;
  onGovDriverChanged();
};

window.onGovDriverChanged = () => {
  if (typeof syncTravelExpenseGroups === 'function') {
    syncTravelExpenseGroups();
  }
  updateVehicleAssignmentSummary();
};

window.addPersonalCarRow = (owner = '', plate = '') => {
  const listEl = document.getElementById('travel-personal-cars-list');
  if (!listEl) return;
  const row = document.createElement('div');
  row.className = 'personal-car-row';
  row.style.cssText = 'display:flex; flex-wrap:wrap; gap:8px; align-items:center; background:#fff; padding:8px; border:1px solid #fde68a; border-radius:7px;';
  row.innerHTML = `
    <select class="form-input form-input-sm personal-car-owner" style="flex: 1.5 1 210px; font-size:0.85rem; padding:6px 8px; background:#fff;" onchange="onPersonalCarChange()">
      ${buildTravelerOwnerOptionsHtml(owner)}
    </select>
    <input type="text" class="form-input form-input-sm personal-car-plate" placeholder="เลขทะเบียนรถส่วนตัว เช่น กข 1234 น่าน" value="${escapeHtml(plate)}" style="flex: 1 1 170px; font-size:0.85rem; padding:6px 10px;" oninput="onPersonalCarChange()">
    <button type="button" class="btn btn-outline btn-xs" onclick="removePersonalCarRow(this)" style="padding:6px 9px; border-color:var(--danger); color:var(--danger); border-radius:6px;" title="ลบรถส่วนตัวคันนี้">❌</button>
  `;
  listEl.appendChild(row);
  updateVehicleAssignmentSummary();
};

window.removePersonalCarRow = (btn) => {
  const row = btn.closest('.personal-car-row');
  if (row) row.remove();
  updateVehicleAssignmentSummary();
};

window.onPersonalCarChange = () => {
  updateVehicleAssignmentSummary();
};

function collectTab1PersonalCars() {
  const cars = [];
  document.querySelectorAll('#travel-personal-cars-list .personal-car-row').forEach(row => {
    const owner = (row.querySelector('.personal-car-owner')?.value || '').trim();
    const plate = (row.querySelector('.personal-car-plate')?.value || '').trim();
    if (owner || plate) {
      cars.push({ owner, plate });
    }
  });
  return cars;
}

window.refreshPersonalCarOwnerDropdowns = () => {
  document.querySelectorAll('.personal-car-owner, .leg-owner').forEach(sel => {
    const prev = sel.value;
    sel.innerHTML = buildTravelerOwnerOptionsHtml(prev);
    if (prev) sel.value = prev;
  });
  updateVehicleAssignmentSummary();
};

window.updateVehicleAssignmentSummary = () => {
  const box = document.getElementById('travel-vehicle-assignment-summary');
  const compatPlate = document.getElementById('travel-vehicle-plate');
  const { useGov, usePersonal } = getSelectedVehicleTypes();
  const govPlate = (document.getElementById('travel-gov-vehicle-plate')?.value || '').trim();
  const personalCars = usePersonal ? collectTab1PersonalCars() : [];

  // Keep hidden backward-compat plate field synced
  if (compatPlate) {
    if (usePersonal && personalCars.length > 0) {
      compatPlate.value = personalCars.map(c => c.plate).filter(Boolean).join(', ');
    } else if (useGov) {
      compatPlate.value = govPlate;
    } else {
      compatPlate.value = '';
    }
  }

  if (!box) return;
  if (!useGov && !usePersonal) {
    box.style.display = 'none';
    return;
  }

  const allTravelers = getAllTravelerNamesList();
  const personalOwners = new Set(personalCars.map(c => c.owner).filter(Boolean));
  const remainingTravelers = allTravelers.filter(t => !personalOwners.has(t.name));

  const lines = [];
  if (usePersonal) {
    if (personalCars.length > 0) {
      const carDesc = personalCars.map(c => `${c.owner || '(ยังไม่เลือกชื่อ)'}${c.plate ? ` [${c.plate}]` : ''}`).join(', ');
      lines.push(`<div>🚗 <strong>เดินทางด้วยรถส่วนตัว (${personalCars.length} คัน):</strong> ${escapeHtml(carDesc)}</div>`);
    } else {
      lines.push(`<div>🚗 <strong>รถส่วนตัว:</strong> กรุณาระบุชื่อเจ้าของรถและเลขทะเบียนด้านบน</div>`);
    }
  }
  if (useGov) {
    const drvInfo = getGovCarDriverInfo();
    if (drvInfo.driverName) {
      const claimBadge = drvInfo.includeDriverExpenses ? 'รวมเบิกเบี้ยเลี้ยง/ค่าที่พัก' : 'ไม่รวมเบิกเบี้ยเลี้ยง/ค่าที่พัก';
      lines.push(`<div>🚐 <strong>พนักงานขับรถยนต์ราชการ:</strong> ${escapeHtml(drvInfo.driverName)} <span style="color:#1d4ed8; font-size:0.78rem;">(${claimBadge})</span></div>`);
    }
    if (remainingTravelers.length > 0) {
      const remNames = remainingTravelers.map(t => t.name).join(', ');
      lines.push(`<div>🚌 <strong>เดินทางด้วยรถของทางราชการ (${remainingTravelers.length} คน):</strong> ${escapeHtml(remNames)}</div>`);
    } else {
      lines.push(`<div>🚌 <strong>รถยนต์ราชการ (รถวิทยาลัย):</strong> ใช้ร่วมในการเดินทาง${govPlate ? ` [${escapeHtml(govPlate)}]` : ''}</div>`);
    }
  } else if (usePersonal && remainingTravelers.length > 0) {
    lines.push(`<div style="color:#64748b;">ℹ️ ผู้เดินทางที่เหลืออีก ${remainingTravelers.length} คน หากนั่งรถวิทยาลัย กรุณาติ๊ก "ขออนุญาตใช้รถยนต์ราชการ" ร่วมด้วย</div>`);
  }

  box.innerHTML = lines.join('');
  box.style.display = 'block';
};

window.onLegPersonalOwnerChange = (id) => {
  const card = document.getElementById(`tleg-${id}`);
  if (!card) return;
  const owner = card.querySelector('.leg-owner')?.value || '';
  const plateInp = card.querySelector('.leg-plate');
  if (!owner || !plateInp) return;
  const matchedCar = collectTab1PersonalCars().find(c => c.owner === owner);
  if (matchedCar && matchedCar.plate) {
    plateInp.value = matchedCar.plate;
  }
};

window.syncVehicleLegsFromTab1 = (forceAddMissing = false) => {
  refreshPersonalCarOwnerDropdowns();
  const { useGov, usePersonal } = getSelectedVehicleTypes();
  const personalCars = usePersonal ? collectTab1PersonalCars() : [];
  const dest = (document.getElementById('travel-destination')?.value || '').trim();
  const legCards = document.querySelectorAll('#travel-legs-container > div[id^="tleg-"]');

  // Case A: Only 1 blank unselected leg — initialize automatically from Tab 1
  if (legCards.length === 1) {
    const firstId = legCards[0].id.replace('tleg-', '');
    const firstSelect = legCards[0].querySelector('.leg-vehicle-select');
    if (firstSelect && !firstSelect.value) {
      if (useGov && usePersonal) {
        firstSelect.value = 'gov_car';
        onLegVehicleChange(firstId);
        const fromEl = legCards[0].querySelector('.leg-from');
        const toEl = legCards[0].querySelector('.leg-to');
        if (fromEl && !fromEl.value) fromEl.value = 'น่าน';
        if (toEl && !toEl.value && dest) toEl.value = dest;
        if (personalCars.length > 0) {
          personalCars.forEach(car => {
            addTravelLeg({ type: 'personal_car', owner: car.owner, plate: car.plate, from: 'น่าน', to: dest, roundtrip: true });
          });
        } else {
          addTravelLeg({ type: 'personal_car', from: 'น่าน', to: dest, roundtrip: true });
        }
      } else if (useGov) {
        firstSelect.value = 'gov_car';
        onLegVehicleChange(firstId);
      } else if (usePersonal) {
        firstSelect.value = 'personal_car';
        onLegVehicleChange(firstId);
        if (personalCars.length > 0) {
          const c0 = personalCars[0];
          const oSel = legCards[0].querySelector('.leg-owner');
          const pInp = legCards[0].querySelector('.leg-plate');
          if (oSel && c0.owner) oSel.value = c0.owner;
          if (pInp && c0.plate) pInp.value = c0.plate;
          personalCars.slice(1).forEach(car => {
            addTravelLeg({ type: 'personal_car', owner: car.owner, plate: car.plate, from: 'น่าน', to: dest, roundtrip: true });
          });
        }
      } else {
        firstSelect.value = 'bus';
        onLegVehicleChange(firstId);
      }
      return;
    }
  }

  // Case B: Existing legs — optionally add missing gov/personal legs when user clicks sync
  if (forceAddMissing) {
    let hasGovLeg = false;
    const existingPersonalKeys = new Set();
    legCards.forEach(card => {
      const type = card.querySelector('.leg-vehicle-select')?.value;
      if (type === 'gov_car') hasGovLeg = true;
      if (type === 'personal_car') {
        const o = (card.querySelector('.leg-owner')?.value || '').trim();
        const pl = (card.querySelector('.leg-plate')?.value || '').trim();
        existingPersonalKeys.add(`${o}|${pl}`);
        // Sync plate if owner matches Tab 1 car
        const matched = personalCars.find(c => c.owner && c.owner === o);
        if (matched && matched.plate && !pl) {
          const pEl = card.querySelector('.leg-plate');
          if (pEl) pEl.value = matched.plate;
        }
      }
    });
    if (useGov && !hasGovLeg) {
      addTravelLeg({ type: 'gov_car', from: 'น่าน', to: dest, roundtrip: true });
    }
    if (usePersonal) {
      personalCars.forEach(car => {
        if (!existingPersonalKeys.has(`${car.owner}|${car.plate}`)) {
          addTravelLeg({ type: 'personal_car', owner: car.owner, plate: car.plate, from: 'น่าน', to: dest, roundtrip: true });
        }
      });
    }
  }
};

window.toggleExpenseFields = () => {
  const type = document.querySelector('input[name="travel-expense-type"]:checked').value;
  const estTab = document.querySelectorAll('.travel-tab-btn')[1];
  const loanTab = document.querySelectorAll('.travel-tab-btn')[2];
  
  const nextBtn = document.getElementById('travel-nav-tab1-next');
  const submitBtn = document.getElementById('travel-nav-tab1-submit');
  
  if (type === 'claim') {
    if (estTab) estTab.removeAttribute('disabled');
    if (loanTab) loanTab.removeAttribute('disabled');
    if (nextBtn) nextBtn.style.display = 'inline-block';
    if (submitBtn) submitBtn.style.display = 'none';
  } else {
    if (estTab) estTab.setAttribute('disabled', 'true');
    if (loanTab) {
      loanTab.setAttribute('disabled', 'true');
      document.getElementById('travel-has-loan').checked = false;
      toggleLoanForm();
    }
    if (nextBtn) nextBtn.style.display = 'none';
    if (submitBtn) submitBtn.style.display = 'inline-block';
  }
};
window.handleExpenseTypeChange = window.toggleExpenseFields;

// Toggle loan form fields
window.toggleLoanForm = () => {
  const checked = document.getElementById('travel-has-loan').checked;
  const container = document.getElementById('travel-loan-form-container');
  if (container) {
    if (checked) {
      container.style.display = 'block';
      // Pull figures from Estimation section
      document.getElementById('travel-loan-allowance').value = parseFloat(document.getElementById('travel-total-allowance-txt').textContent.replace(/,/g, '')) || 0;
      document.getElementById('travel-loan-rent').value = parseFloat(document.getElementById('travel-total-rent-txt').textContent.replace(/,/g, '')) || 0;
      
      // Calculate total transportation cost from routes
      const routeTotal = parseFloat(document.getElementById('travel-legs-grand')?.value) || 0;
      document.getElementById('travel-loan-fuel').value = routeTotal;

      // Sync other costs
      const otherCost = parseFloat(document.getElementById('travel-other-cost')?.value) || 0;
      const loanOtherEl = document.getElementById('travel-loan-other');
      if (loanOtherEl) loanOtherEl.value = otherCost;
      
      // Sync purpose and location
      document.getElementById('travel-loan-purpose').value = document.getElementById('travel-subject').value;
      document.getElementById('travel-loan-location').value = document.getElementById('travel-destination').value;
      
      calculateLoanTotal();
    } else {
      container.style.display = 'none';
    }
  }
};

// ============================================================
// TRAVEL EXPENSE RATES & POSITION-AWARE GROUP CALCULATOR
// ============================================================
const TRAVEL_POSITION_CATEGORIES = [
  { key: 'executive', label: 'ผู้บริหาร', defaultPosition: 'ผู้บริหาร', hint: 'ผู้อำนวยการ, รองผู้อำนวยการ' },
  { key: 'teacher',   label: 'ข้าราชการครู/พนักงานราชการครู/ครูพิเศษสอน', defaultPosition: 'ครู', hint: 'ข้าราชการครู, พนักงานราชการครู, ครูพิเศษสอน, ครูอัตราจ้าง' },
  { key: 'student',   label: 'นักเรียน/นักศึกษา', defaultPosition: 'นักเรียน/นักศึกษา', hint: 'นักเรียน ปวช., นักศึกษา ปวส.' },
  { key: 'driver',    label: 'พนักงานขับรถ', defaultPosition: 'พนักงานขับรถ', hint: 'พนักงานขับรถยนต์ราชการ / พขร.' },
  { key: 'staff',     label: 'เจ้าหน้าที่', defaultPosition: 'เจ้าหน้าที่', hint: 'เจ้าหน้าที่ธุรการ, นักวิชาการ, พนักงานราชการ(สายสนับสนุน), ลูกจ้าง' }
];

const DEFAULT_TRAVEL_EXPENSE_RATES = {
  executive: { label: 'ผู้บริหาร', allowanceRate: 270, lodgingLumpSum: 1200, lodgingActualMax: 2200 },
  teacher:   { label: 'ข้าราชการครู/พนักงานราชการครู/ครูพิเศษสอน', allowanceRate: 240, lodgingLumpSum: 800, lodgingActualMax: 1500 },
  student:   { label: 'นักเรียน/นักศึกษา', allowanceRate: 150, lodgingLumpSum: 500, lodgingActualMax: 600 },
  driver:    { label: 'พนักงานขับรถ', allowanceRate: 240, lodgingLumpSum: 800, lodgingActualMax: 1500 },
  staff:     { label: 'เจ้าหน้าที่', allowanceRate: 240, lodgingLumpSum: 800, lodgingActualMax: 1500 }
};

function getTravelExpenseRates() {
  let parsed = {};
  if (settings && settings.travel_expense_rates) {
    try {
      parsed = typeof settings.travel_expense_rates === 'string'
        ? JSON.parse(settings.travel_expense_rates)
        : settings.travel_expense_rates;
    } catch (e) { parsed = {}; }
  }
  const result = {};
  TRAVEL_POSITION_CATEGORIES.forEach(cat => {
    const def = DEFAULT_TRAVEL_EXPENSE_RATES[cat.key];
    const src = (parsed && parsed[cat.key]) || {};
    result[cat.key] = {
      label: cat.label,
      allowanceRate: Number.isFinite(parseFloat(src.allowanceRate)) ? parseFloat(src.allowanceRate) : def.allowanceRate,
      lodgingLumpSum: Number.isFinite(parseFloat(src.lodgingLumpSum)) ? parseFloat(src.lodgingLumpSum) : def.lodgingLumpSum,
      lodgingActualMax: Number.isFinite(parseFloat(src.lodgingActualMax)) ? parseFloat(src.lodgingActualMax) : def.lodgingActualMax
    };
  });
  return result;
}

function getTravelCategoryLabel(catKey) {
  const found = TRAVEL_POSITION_CATEGORIES.find(c => c.key === catKey);
  return found ? found.label : 'ข้าราชการครู/พนักงานราชการครู/ครูพิเศษสอน';
}

function inferTravelerCategory(position = '', staffType = '') {
  const pos = String(position || '').trim();
  const st = String(staffType || '').trim();
  const combined = (pos + ' ' + st).toLowerCase();

  if (pos.includes('ผู้อำนวยการ') || pos.includes('ผู้บริหาร') || pos.includes('ผอ.')) return 'executive';
  if (pos.includes('นักเรียน') || pos.includes('นักศึกษา') || pos.includes('นศ.') || pos.includes('นร.') || pos.includes('ปวช') || pos.includes('ปวส')) return 'student';
  if (pos.includes('ขับรถ') || pos.includes('พขร') || combined.includes('driver')) return 'driver';
  if (pos.includes('ครู') || pos.includes('อาจารย์') || pos.includes('ผู้สอน') || st.includes('ครู')) return 'teacher';
  if (pos.includes('เจ้าหน้าที่') || pos.includes('ธุรการ') || pos.includes('นักวิชาการ') || pos.includes('นักจัดการ') || pos.includes('ลูกจ้าง') || pos.includes('จ้างเหมา') || pos.includes('พนักงานราชการ')) return 'staff';
  if (st.includes('ข้าราชการ')) return 'teacher';
  return 'teacher';
}

function round2(n) {
  return Math.round((parseFloat(n) || 0) * 100) / 100;
}

function fmtBahtShort(n) {
  const v = round2(n);
  return Number.isInteger(v) ? v.toLocaleString('th-TH') : v.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function calcAllowanceRateForRatio(fullRate, ratio, customRate = 0) {
  const r = parseFloat(fullRate) || 0;
  if (ratio === '1') return round2(r);
  if (ratio === '2/3') return round2((r * 2) / 3);
  if (ratio === '1/3') return round2(r / 3);
  if (ratio === '0') return 0;
  if (ratio === 'custom') return round2(parseFloat(customRate) || 0);
  return round2(r);
}

function getTab1CategoryCounts() {
  const counts = {};
  const existingNames = new Set();
  const reqName = (document.getElementById('travel-requester-name')?.value || '').trim();
  if (reqName) existingNames.add(reqName);
  const reqCat = document.getElementById('travel-requester-category')?.value || 'teacher';
  counts[reqCat] = (counts[reqCat] || 0) + 1;
  document.querySelectorAll('.travel-traveler-row').forEach(row => {
    const name = (row.querySelector('.traveler-name')?.value || '').trim();
    if (name) existingNames.add(name);
    const cat = row.querySelector('.traveler-category')?.value || 'teacher';
    counts[cat] = (counts[cat] || 0) + 1;
  });
  if (typeof getGovCarDriverInfo === 'function') {
    const drv = getGovCarDriverInfo();
    if (drv.includeDriverExpenses && !existingNames.has(drv.driverName)) {
      counts['driver'] = (counts['driver'] || 0) + 1;
    }
  }
  return counts;
}

// Sync both Allowance Groups and Lodging Groups from Tab 1 travelers
window.syncTravelExpenseGroups = (resetOverrides = false) => {
  syncAllowanceGroups(resetOverrides);
  syncRentGroups(resetOverrides);
  calcAllAllowanceDays();
};

function syncAllowanceGroups(resetOverrides = false) {
  const tbody = document.getElementById('allowance-groups-container');
  if (!tbody) return;

  // Snapshot existing rate overrides
  const prevState = {};
  if (!resetOverrides) {
    tbody.querySelectorAll('.allow-group-row').forEach(tr => {
      const cat = tr.dataset.category;
      prevState[cat] = {
        rate: parseFloat(tr.querySelector('.allow-group-rate')?.value)
      };
    });
  }

  const counts = getTab1CategoryCounts();
  const rates = getTravelExpenseRates();
  tbody.innerHTML = '';

  TRAVEL_POSITION_CATEGORIES.forEach(cat => {
    const count = counts[cat.key] || 0;
    if (count <= 0) return;
    const cfgRate = rates[cat.key].allowanceRate;
    const rateVal = (!resetOverrides && prevState[cat.key] && Number.isFinite(prevState[cat.key].rate)) ? prevState[cat.key].rate : cfgRate;
    const r23 = round2((rateVal * 2) / 3);
    const r13 = round2(rateVal / 3);

    const tr = document.createElement('tr');
    tr.className = 'allow-group-row';
    tr.dataset.category = cat.key;
    tr.style.borderTop = '1px solid #e2e8f0';
    tr.innerHTML = `
      <td style="padding:7px 10px; font-weight:600; color:#1e293b;">${escapeHtml(cat.label)}</td>
      <td style="padding:6px 8px; text-align:center;">
        <input type="number" class="form-input form-input-sm allow-group-count" value="${count}" min="0" style="width:68px; text-align:center; padding:4px 6px; font-size:0.82rem;" oninput="calcAllAllowanceDays()">
      </td>
      <td style="padding:6px 8px; text-align:center;">
        <input type="number" class="form-input form-input-sm allow-group-rate" value="${rateVal}" min="0" step="1" style="width:88px; text-align:center; padding:4px 6px; font-size:0.82rem;" oninput="calcAllAllowanceDays()">
      </td>
      <td style="padding:6px 8px; text-align:center; font-size:0.75rem; color:#64748b;">
        <span class="allow-group-frac-hint">${fmtBahtShort(r23)} | ${fmtBahtShort(r13)}</span>
      </td>
      <td style="padding:6px 10px; text-align:right; font-weight:700; color:#0f766e;">
        <span class="allow-group-sub">0.00</span>
      </td>
    `;
    tbody.appendChild(tr);
  });
}

function syncRentGroups(resetOverrides = false) {
  const tbody = document.getElementById('rent-groups-container');
  if (!tbody) return;

  const prevState = {};
  if (!resetOverrides) {
    tbody.querySelectorAll('.rent-group-row').forEach(tr => {
      const cat = tr.dataset.category;
      prevState[cat] = {
        mode: tr.querySelector('.rent-group-mode')?.value,
        nights: parseFloat(tr.querySelector('.rent-group-nights')?.value),
        rate: parseFloat(tr.querySelector('.rent-group-rate')?.value)
      };
    });
  }

  const counts = getTab1CategoryCounts();
  const rates = getTravelExpenseRates();
  const globalMode = document.querySelector('input[name="travel-rent-mode"]:checked')?.value || 'lump_sum';
  const globalNights = parseFloat(document.getElementById('travel-days-rent')?.value) || 0;

  tbody.innerHTML = '';
  TRAVEL_POSITION_CATEGORIES.forEach(cat => {
    const count = counts[cat.key] || 0;
    if (count <= 0) return;
    const cfg = rates[cat.key];
    const prev = (!resetOverrides && prevState[cat.key]) ? prevState[cat.key] : null;
    const mode = (prev && prev.mode) ? prev.mode : globalMode;
    const nights = (prev && Number.isFinite(prev.nights)) ? prev.nights : globalNights;
    const rateVal = (prev && Number.isFinite(prev.rate))
      ? (mode === 'lump_sum' ? cfg.lodgingLumpSum : prev.rate)
      : (mode === 'lump_sum' ? cfg.lodgingLumpSum : cfg.lodgingActualMax);

    const tr = document.createElement('tr');
    tr.className = 'rent-group-row';
    tr.dataset.category = cat.key;
    tr.style.borderTop = '1px solid #e2e8f0';
    tr.innerHTML = `
      <td style="padding:8px 10px; font-weight:600; color:#1e293b;">${escapeHtml(cat.label)}</td>
      <td style="padding:6px 8px;">
        <select class="form-input form-input-sm rent-group-mode" style="font-size:0.8rem; padding:5px 6px; background:#fff;" onchange="onRentGroupModeChange(this)">
          <option value="lump_sum" ${mode === 'lump_sum' ? 'selected' : ''}>🏷️ เหมาจ่าย</option>
          <option value="actual" ${mode === 'actual' ? 'selected' : ''}>🧾 จ่ายตามจริง</option>
        </select>
      </td>
      <td style="padding:6px 8px; text-align:center;">
        <input type="number" class="form-input form-input-sm rent-group-people" value="${count}" min="0" style="width:68px; text-align:center; padding:4px 6px; font-size:0.82rem;" oninput="calculateExpenses()">
      </td>
      <td style="padding:6px 8px; text-align:center;">
        <input type="number" class="form-input form-input-sm rent-group-nights" value="${nights}" min="0" style="width:68px; text-align:center; padding:4px 6px; font-size:0.82rem;" oninput="calculateExpenses()">
      </td>
      <td style="padding:6px 8px; text-align:center;">
        <input type="number" class="form-input form-input-sm rent-group-rate" value="${rateVal}" min="0" ${mode === 'lump_sum' ? 'readonly' : ''} style="width:100px; text-align:center; padding:4px 6px; font-size:0.82rem; ${mode === 'lump_sum' ? 'background:#f1f5f9; color:#334155;' : ''}" oninput="calculateExpenses()">
        <div class="rent-group-rate-hint" style="font-size:0.7rem; color:#64748b; margin-top:2px;"></div>
      </td>
      <td style="padding:6px 10px; text-align:right; font-weight:700; color:#0f766e;">
        <span class="rent-group-sub">0.00</span>
      </td>
    `;
    tbody.appendChild(tr);
  });
}

window.onGlobalRentModeChange = (mode) => {
  const rates = getTravelExpenseRates();
  document.querySelectorAll('#rent-groups-container .rent-group-row').forEach(tr => {
    const cat = tr.dataset.category;
    const cfg = rates[cat] || DEFAULT_TRAVEL_EXPENSE_RATES.teacher;
    const modeSel = tr.querySelector('.rent-group-mode');
    const rateInp = tr.querySelector('.rent-group-rate');
    if (modeSel) modeSel.value = mode;
    if (rateInp) {
      if (mode === 'lump_sum') {
        rateInp.value = cfg.lodgingLumpSum;
        rateInp.setAttribute('readonly', true);
        rateInp.style.background = '#f1f5f9';
      } else {
        rateInp.value = cfg.lodgingActualMax;
        rateInp.removeAttribute('readonly');
        rateInp.style.background = '#ffffff';
      }
    }
  });
  calculateExpenses();
};

window.onGlobalRentNightsChange = (nightsVal) => {
  const n = Math.max(0, parseFloat(nightsVal) || 0);
  document.querySelectorAll('#rent-groups-container .rent-group-row .rent-group-nights').forEach(inp => {
    inp.value = n;
  });
  calculateExpenses();
};

window.onRentGroupModeChange = (selectElem) => {
  const tr = selectElem.closest('.rent-group-row');
  if (!tr) return;
  const cat = tr.dataset.category;
  const cfg = getTravelExpenseRates()[cat] || DEFAULT_TRAVEL_EXPENSE_RATES.teacher;
  const mode = selectElem.value;
  const rateInp = tr.querySelector('.rent-group-rate');
  if (rateInp) {
    if (mode === 'lump_sum') {
      rateInp.value = cfg.lodgingLumpSum;
      rateInp.setAttribute('readonly', true);
      rateInp.style.background = '#f1f5f9';
    } else {
      rateInp.value = cfg.lodgingActualMax;
      rateInp.removeAttribute('readonly');
      rateInp.style.background = '#ffffff';
    }
  }
  calculateExpenses();
};

// ============================================================
// PER-DAY ALLOWANCE SYSTEM (MULTI-GROUP)
// ============================================================
let _allowanceDayCounter = 0;

const ALLOW_RATIO_OPTIONS = `
  <option value="1">เต็มวัน (100% ตามอัตราตำแหน่ง)</option>
  <option value="2/3">2/3 วัน (หักอาหาร 1 มื้อ)</option>
  <option value="1/3">1/3 วัน (หักอาหาร 2 มื้อ)</option>
  <option value="0">ไม่เบิกเบี้ยเลี้ยงวันนี้ (0%)</option>
  <option value="custom">กำหนดเอง (บาท/คน เท่ากันทุกตำแหน่ง)</option>
`;

function normalizeAllowanceRatioArg(defaultRatioOrRate, customRateVal = null) {
  if (['1', '2/3', '1/3', '0', 'custom'].includes(String(defaultRatioOrRate))) {
    return { ratio: String(defaultRatioOrRate), customRate: customRateVal !== null ? customRateVal : 0 };
  }
  const num = parseFloat(defaultRatioOrRate);
  if (isNaN(num) || num === 240) return { ratio: '1', customRate: 0 };
  if (num === 160) return { ratio: '2/3', customRate: 0 };
  if (num === 80) return { ratio: '1/3', customRate: 0 };
  if (num === 0) return { ratio: '0', customRate: 0 };
  return { ratio: 'custom', customRate: num };
}

window.addAllowanceDay = (defaultRatioOrRate = '1', defaultDate = '', customRateVal = null) => {
  const container = document.getElementById('allowance-days-container');
  if (!container) return;
  const id = ++_allowanceDayCounter;
  const { ratio, customRate } = normalizeAllowanceRatioArg(defaultRatioOrRate, customRateVal);
  const isCustom = ratio === 'custom';

  const row = document.createElement('div');
  row.id = `aday-${id}`;
  row.style.cssText = 'display:grid; grid-template-columns:145px 1fr 110px 105px 32px; gap:8px; align-items:center; background:#fff; border:1px solid #e2e8f0; border-radius:7px; padding:6px 8px;';
  row.innerHTML = `
    <input type="date" class="form-input form-input-sm aday-date" value="${defaultDate}"
      style="font-size:0.78rem; padding:4px 6px;">
    <select class="form-input form-input-sm aday-ratio-select" style="font-size:0.78rem; padding:4px 6px;"
      onchange="onAllowanceRateChange(${id})">
      ${ALLOW_RATIO_OPTIONS}
    </select>
    <div style="text-align:center;">
      <span class="aday-rate-display" style="display:${isCustom ? 'none' : 'inline-block'}; font-size:0.76rem; color:#475569; font-weight:600;">-</span>
      <input type="number" class="form-input form-input-sm aday-rate-val" value="${isCustom ? customRate : ''}"
        min="0" placeholder="บาท/คน" style="display:${isCustom ? 'block' : 'none'}; font-size:0.78rem; padding:4px 6px; text-align:center; width:100%;"
        oninput="calcAllAllowanceDays()">
    </div>
    <span id="aday-sub-${id}" style="text-align:right; font-weight:600; color:#0f766e; font-size:0.82rem;">0.00</span>
    <button type="button" onclick="removeAllowanceDay(${id})"
      style="background:none; border:none; color:#ef4444; font-size:1rem; cursor:pointer; padding:0; line-height:1;">✕</button>
  `;
  container.appendChild(row);

  const sel = row.querySelector('.aday-ratio-select');
  if (sel) sel.value = ratio;

  calcAllAllowanceDays();
};

window.removeAllowanceDay = (id) => {
  const el = document.getElementById(`aday-${id}`);
  if (el) el.remove();
  calcAllAllowanceDays();
};

window.onAllowanceRateChange = (id) => {
  const row = document.getElementById(`aday-${id}`);
  if (!row) return;
  const sel = row.querySelector('.aday-ratio-select');
  const input = row.querySelector('.aday-rate-val');
  const disp = row.querySelector('.aday-rate-display');
  if (sel.value === 'custom') {
    if (disp) disp.style.display = 'none';
    if (input) {
      input.style.display = 'block';
      input.focus();
    }
  } else {
    if (disp) disp.style.display = 'inline-block';
    if (input) input.style.display = 'none';
  }
  calcAllAllowanceDays();
};

function collectAllowanceCalculation() {
  const groupRows = document.querySelectorAll('#allowance-groups-container .allow-group-row');
  const groups = [];
  groupRows.forEach(tr => {
    const cat = tr.dataset.category;
    const people = Math.max(0, parseFloat(tr.querySelector('.allow-group-count')?.value) || 0);
    const fullRate = Math.max(0, parseFloat(tr.querySelector('.allow-group-rate')?.value) || 0);
    groups.push({
      tr,
      category: cat,
      label: getTravelCategoryLabel(cat),
      people,
      fullRate,
      rateBuckets: {}, // rate -> count of days
      total: 0
    });
  });

  const dayRows = [];
  document.querySelectorAll('#allowance-days-container > div[id^="aday-"]').forEach(row => {
    if (!row.id.startsWith('aday-') || row.id.includes('sub')) return;
    const ratio = row.querySelector('.aday-ratio-select')?.value || '1';
    const customRate = parseFloat(row.querySelector('.aday-rate-val')?.value) || 0;
    const dateVal = row.querySelector('.aday-date')?.value || '';
    dayRows.push({ row, ratio, customRate, date: dateVal, subtotal: 0 });
  });

  let grandAllowance = 0;
  let activeDayCount = 0;

  dayRows.forEach(d => {
    if (d.ratio !== '0') activeDayCount++;
    let daySub = 0;
    const activeRates = [];
    groups.forEach(g => {
      const r = calcAllowanceRateForRatio(g.fullRate, d.ratio, d.customRate);
      if (g.people > 0 && r > 0) {
        const sub = round2(g.people * r);
        daySub = round2(daySub + sub);
        g.total = round2(g.total + sub);
        const rKey = String(r);
        g.rateBuckets[rKey] = (g.rateBuckets[rKey] || 0) + 1;
        activeRates.push(r);
      } else if (g.people > 0) {
        activeRates.push(0);
      }
    });
    d.subtotal = daySub;
    d.activeRates = activeRates;
    grandAllowance = round2(grandAllowance + daySub);
  });

  const totalPeople = groups.reduce((s, g) => s + g.people, 0);
  const breakdown = groups.map(g => {
    const parts = Object.keys(g.rateBuckets)
      .sort((a, b) => parseFloat(b) - parseFloat(a))
      .map(r => `${fmtBahtShort(r)} บ. × ${g.rateBuckets[r]} วัน`);
    return {
      category: g.category,
      label: g.label,
      people: g.people,
      fullRate: g.fullRate,
      daySummary: parts.join(' + '),
      total: g.total,
      perPerson: g.people > 0 ? round2(g.total / g.people) : 0
    };
  });

  return { groups, dayRows, grandAllowance, activeDayCount, totalPeople, breakdown };
}

window.calcAllAllowanceDays = () => {
  const calc = collectAllowanceCalculation();

  // Update group row UI
  calc.groups.forEach(g => {
    const fracEl = g.tr.querySelector('.allow-group-frac-hint');
    if (fracEl) {
      fracEl.textContent = `${fmtBahtShort((g.fullRate * 2) / 3)} | ${fmtBahtShort(g.fullRate / 3)}`;
    }
    const subEl = g.tr.querySelector('.allow-group-sub');
    if (subEl) subEl.textContent = g.total.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  });

  // Update day rows UI
  calc.dayRows.forEach(d => {
    const dispEl = d.row.querySelector('.aday-rate-display');
    if (dispEl && d.ratio !== 'custom') {
      const uniq = [...new Set(d.activeRates)];
      if (uniq.length === 0) {
        dispEl.textContent = '0 บ.';
      } else if (uniq.length === 1) {
        dispEl.textContent = `${fmtBahtShort(uniq[0])} บ./คน`;
      } else {
        const minR = Math.min(...uniq);
        const maxR = Math.max(...uniq);
        dispEl.textContent = `${fmtBahtShort(minR)}–${fmtBahtShort(maxR)} บ.`;
      }
    }
    const subEl = d.row.querySelector('[id^="aday-sub-"]');
    if (subEl) subEl.textContent = d.subtotal.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  });

  const peopInp = document.getElementById('travel-people-allowance');
  const peopLbl = document.getElementById('travel-people-allowance-label');
  if (peopInp) peopInp.value = calc.totalPeople;
  if (peopLbl) peopLbl.textContent = calc.totalPeople;

  const daysHid = document.getElementById('travel-days-allowance');
  const rateHid = document.getElementById('travel-rate-allowance');
  if (daysHid) daysHid.value = calc.activeDayCount;
  if (rateHid) rateHid.value = calc.groups.length > 0 ? calc.groups[0].fullRate : 0;

  const txt = document.getElementById('travel-total-allowance-txt');
  if (txt) txt.textContent = calc.grandAllowance.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  calculateExpenses();
};

window.fillAllowanceRatio = (ratio) => {
  document.querySelectorAll('#allowance-days-container > div[id^="aday-"]').forEach(row => {
    if (!row.id.startsWith('aday-') || row.id.includes('sub')) return;
    const sel = row.querySelector('.aday-ratio-select');
    const input = row.querySelector('.aday-rate-val');
    const disp = row.querySelector('.aday-rate-display');
    if (sel) sel.value = String(ratio);
    if (ratio === 'custom') {
      if (disp) disp.style.display = 'none';
      if (input) input.style.display = 'block';
    } else {
      if (disp) disp.style.display = 'inline-block';
      if (input) input.style.display = 'none';
    }
  });
  calcAllAllowanceDays();
};

// Backward-compatible alias
window.fillAllowanceRate = (rate) => {
  const { ratio } = normalizeAllowanceRatioArg(rate);
  window.fillAllowanceRatio(ratio);
};

function collectRentCalculation() {
  const rates = getTravelExpenseRates();
  const breakdown = [];
  let totalRent = 0;
  let totalPeople = 0;
  const modesSet = new Set();

  document.querySelectorAll('#rent-groups-container .rent-group-row').forEach(tr => {
    const cat = tr.dataset.category;
    const cfg = rates[cat] || DEFAULT_TRAVEL_EXPENSE_RATES.teacher;
    const mode = tr.querySelector('.rent-group-mode')?.value || 'lump_sum';
    const people = Math.max(0, parseFloat(tr.querySelector('.rent-group-people')?.value) || 0);
    const nights = Math.max(0, parseFloat(tr.querySelector('.rent-group-nights')?.value) || 0);
    const rate = Math.max(0, parseFloat(tr.querySelector('.rent-group-rate')?.value) || 0);
    const sub = round2(people * nights * rate);

    const subEl = tr.querySelector('.rent-group-sub');
    if (subEl) subEl.textContent = sub.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

    const hintEl = tr.querySelector('.rent-group-rate-hint');
    if (hintEl) {
      if (mode === 'lump_sum') {
        hintEl.style.color = '#0f766e';
        hintEl.textContent = `เหมาจ่ายตามตั้งค่า (${fmtBahtShort(cfg.lodgingLumpSum)} บ./คืน)`;
      } else if (rate > cfg.lodgingActualMax) {
        hintEl.style.color = '#dc2626';
        hintEl.textContent = `⚠️ เกินเพดานสูงสุด (${fmtBahtShort(cfg.lodgingActualMax)} บ./คืน)`;
      } else {
        hintEl.style.color = '#0369a1';
        hintEl.textContent = `จ่ายตามจริง สูงสุดไม่เกิน ${fmtBahtShort(cfg.lodgingActualMax)} บ./คืน`;
      }
    }

    if (people > 0 && nights > 0) modesSet.add(mode);
    totalRent = round2(totalRent + sub);
    totalPeople += people;
    breakdown.push({
      category: cat,
      label: getTravelCategoryLabel(cat),
      mode,
      modeLabel: mode === 'actual' ? 'จ่ายตามจริง' : 'เหมาจ่าย',
      people,
      nights,
      rate,
      maxRate: mode === 'actual' ? cfg.lodgingActualMax : cfg.lodgingLumpSum,
      total: sub,
      perPerson: people > 0 ? round2(sub / people) : 0
    });
  });

  let overallMode = document.querySelector('input[name="travel-rent-mode"]:checked')?.value || 'lump_sum';
  if (modesSet.size > 1) overallMode = 'mixed';
  else if (modesSet.size === 1) overallMode = [...modesSet][0];

  return { totalRent, totalPeople, overallMode, breakdown };
}

// Calculate expenses
window.calculateExpenses = () => {
  // 1. Vehicle costs from multi-leg system
  const routeTotal = parseFloat(document.getElementById('travel-legs-grand')?.value) || 0;

  // 2. Allowance — read from per-day table total
  const totalAllow = parseFloat(
    document.getElementById('travel-total-allowance-txt')?.textContent?.replace(/,/g, '')
  ) || 0;

  // 3. Rent — calculate across all position groups
  const rentCalc = collectRentCalculation();
  const totalRent = rentCalc.totalRent;
  const rentTxt = document.getElementById('travel-total-rent-txt');
  if (rentTxt) rentTxt.textContent = totalRent.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const peopRentHid = document.getElementById('travel-people-rent');
  const rateRentHid = document.getElementById('travel-rate-rent');
  if (peopRentHid) peopRentHid.value = rentCalc.totalPeople;
  if (rateRentHid) rateRentHid.value = rentCalc.breakdown.length > 0 ? rentCalc.breakdown[0].rate : 0;
  
  // 4. Other costs
  const otherCost = parseFloat(document.getElementById('travel-other-cost')?.value) || 0;
  
  // 5. Grand total
  const grandTotal = round2(routeTotal + totalAllow + totalRent + otherCost);
  const grandTxt = document.getElementById('travel-grand-total-txt');
  if (grandTxt) grandTxt.textContent = grandTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  
  // Sync loan form if active
  const loanCheck = document.getElementById('travel-has-loan');
  if (loanCheck && loanCheck.checked) {
    document.getElementById('travel-loan-allowance').value = totalAllow;
    document.getElementById('travel-loan-rent').value = totalRent;
    document.getElementById('travel-loan-fuel').value = routeTotal;
    const loanOtherEl = document.getElementById('travel-loan-other');
    if (loanOtherEl) loanOtherEl.value = otherCost;
    calculateLoanTotal();
  }
};

// Calculate loan total
window.calculateLoanTotal = () => {
  const allow = parseFloat(document.getElementById('travel-loan-allowance')?.value) || 0;
  const rent = parseFloat(document.getElementById('travel-loan-rent')?.value) || 0;
  const fuel = parseFloat(document.getElementById('travel-loan-fuel')?.value) || 0;
  const other = parseFloat(document.getElementById('travel-loan-other')?.value) || 0;
  const total = allow + rent + fuel + other;
  
  const totalTxt = document.getElementById('travel-loan-total-txt');
  const totalThaiTxt = document.getElementById('travel-loan-total-thai-txt');
  if (totalTxt) totalTxt.textContent = total.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (totalThaiTxt) totalThaiTxt.textContent = numToThaiBath(total);
};

// Helper: Convert number to Thai Baht text format
function numToThaiBath(num) {
  if (num === 0) return 'ศูนย์บาทถ้วน';
  const textNum = ['ศูนย์', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า', 'สิบ'];
  const textPosition = ['', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน', 'ล้าน'];
  
  let str = num.toFixed(2).split('.');
  let integerPart = str[0];
  let decimalPart = str[1];
  
  let resText = '';
  
  // Process integer part
  let len = integerPart.length;
  for (let i = 0; i < len; i++) {
    let digit = parseInt(integerPart.charAt(i));
    let pos = len - 1 - i;
    
    if (digit !== 0) {
      if (pos === 0 && digit === 1 && len > 1) {
        resText += 'เอ็ด';
      } else if (pos === 1 && digit === 1) {
        resText += 'สิบ';
      } else if (pos === 1 && digit === 2) {
        resText += 'ยี่สิบ';
      } else {
        resText += textNum[digit] + textPosition[pos];
      }
    }
  }
  
  if (resText !== '') resText += 'บาท';
  
  // Process decimal part
  if (parseInt(decimalPart) === 0) {
    resText += 'ถ้วน';
  } else {
    let decLen = decimalPart.length;
    for (let i = 0; i < decLen; i++) {
      let digit = parseInt(decimalPart.charAt(i));
      let pos = decLen - 1 - i;
      if (digit !== 0) {
        if (pos === 0 && digit === 1 && decLen > 1) {
          resText += 'เอ็ด';
        } else if (pos === 1 && digit === 1) {
          resText += 'สิบ';
        } else if (pos === 1 && digit === 2) {
          resText += 'ยี่สิบ';
        } else {
          resText += textNum[digit] + textPosition[pos];
        }
      }
    }
    resText += 'สตางค์';
  }
  return resText;
}

async function initTravelPage() {
  if (!currentUser) return;
  _editingTravelId = null;
  const editBanner = document.getElementById('travel-edit-mode-banner');
  if (editBanner) editBanner.style.display = 'none';

  const btn1 = document.getElementById('travel-nav-tab1-submit');
  if (btn1) btn1.innerHTML = '🚀 ยื่นขออนุญาตเดินทางไปราชการ';
  const btn3 = document.getElementById('travel-nav-tab3-submit');
  if (btn3) btn3.innerHTML = '🚀 ยื่นขออนุญาตเดินทางไปราชการ';

  const form = document.getElementById('travel-request-form');
  if (form) form.reset();
  
  // Set default values
  const docDate = document.getElementById('travel-doc-date');
  if (docDate) docDate.value = new Date().toISOString().substring(0, 10);
  
  const reqName = document.getElementById('travel-requester-name');
  if (reqName) reqName.value = currentUser.fullName;

  const reqCatSelect = document.getElementById('travel-requester-category');
  if (reqCatSelect) {
    reqCatSelect.value = inferTravelerCategory(currentUser.position || '', currentUser.staffType || '');
  }

  // Ensure latest travel expense rates are loaded from settings
  if (!settings || !settings.travel_expense_rates) {
    try {
      const sRes = await fetch(`${API_BASE_URL}/api/settings`);
      if (sRes.ok) settings = await sRes.json();
    } catch (e) {}
  }
  
  const accList = document.getElementById('travel-accompanied-list');
  if (accList) accList.innerHTML = '';

  // Reset vehicle checkboxes & personal cars list
  const cbPub = document.getElementById('travel-vtype-public');
  const cbGov = document.getElementById('travel-vtype-gov');
  const cbPer = document.getElementById('travel-vtype-personal');
  if (cbPub) cbPub.checked = true;
  if (cbGov) cbGov.checked = false;
  if (cbPer) cbPer.checked = false;
  const pCarsList = document.getElementById('travel-personal-cars-list');
  if (pCarsList) pCarsList.innerHTML = '';
  _dohDistanceReport = null;
  const dohFileInp = document.getElementById('travel-doh-report-file');
  if (dohFileInp) dohFileInp.value = '';
  renderDohReportStatusUI();
  const govPlateInp = document.getElementById('travel-gov-vehicle-plate');
  if (govPlateInp) govPlateInp.value = '';
  const drvInp = document.getElementById('travel-vehicle-driver');
  if (drvInp) drvInp.value = '';
  const drvSel = document.getElementById('travel-driver-quick-select');
  if (drvSel) drvSel.value = '';
  const drvClaim = document.getElementById('travel-driver-claim-expenses');
  if (drvClaim) drvClaim.checked = true;
  toggleVehicleFields();

  // Load staff cache, populate quick select and datalist
  loadStaffCache().then(() => {
    populateTravelQuickSelect();
    populateTravelStaffDatalist();
  });

  // Reset multi-leg vehicle container
  const legsContainer = document.getElementById('travel-legs-container');
  if (legsContainer) legsContainer.innerHTML = '';
  _travelLegCounter = 0;
  const grandHid = document.getElementById('travel-legs-grand');
  const grandTxt = document.getElementById('travel-legs-grand-txt');
  if (grandHid) grandHid.value = '0';
  if (grandTxt) grandTxt.textContent = '0.00';

  // Add first leg by default
  addTravelLeg();

  // Reset rent mode to lump_sum and nights to 0
  const lumpRadio = document.querySelector('input[name="travel-rent-mode"][value="lump_sum"]');
  if (lumpRadio) lumpRadio.checked = true;
  const rentDaysInp = document.getElementById('travel-days-rent');
  if (rentDaysInp) rentDaysInp.value = 0;

  // Reset allowance days container
  const adaysContainer = document.getElementById('allowance-days-container');
  if (adaysContainer) adaysContainer.innerHTML = '';
  _allowanceDayCounter = 0;
  const allowTxt = document.getElementById('travel-total-allowance-txt');
  if (allowTxt) allowTxt.textContent = '0.00';

  // Sync position groups before adding default allowance day
  syncTravelExpenseGroups(true);
  addAllowanceDay('1', '');

  // Reset expense type tabs & buttons, then switch to Tab 1
  if (typeof toggleExpenseFields === 'function') toggleExpenseFields();
  switchTravelTab('travel-tab-memo');
  
  await loadTravelHistory();
}

async function loadTravelHistory() {
  const listTitle = document.getElementById('travel-list-title');
  if (!listTitle) return;
  
  if (currentUser.role === 'admin') {
    listTitle.textContent = '📋 รายการคำขอไปราชการทั้งหมด (แอดมิน)';
  } else {
    listTitle.textContent = '📋 ประวัติการยื่นคำขอไปราชการของคุณ';
  }
  
  try {
    const url = currentUser.role === 'admin' 
      ? `${API_BASE_URL}/api/travel`
      : `${API_BASE_URL}/api/travel?userId=${currentUser.userId}`;
      
    const res = await fetch(url);
    const travels = await res.json();
    
    const tbody = document.getElementById('travel-table-body');
    if (!tbody) return;
    tbody.innerHTML = '';
    
    if (travels.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" class="text-center" style="padding:16px; color:var(--neutral-400);">ไม่มีรายการคำขอไปราชการ</td></tr>`;
      return;
    }
    
    travels.forEach(t => {
      let details = {};
      try {
        details = typeof t.details === 'string' ? JSON.parse(t.details) : (t.details || {});
      } catch (e) {
        details = {};
      }

      let actionHtml = '';
      const printBtn = `<button class="btn btn-outline btn-xs" onclick="printTravelRequest('${t.travelId}')" style="padding:3px 6px; font-size:10px; display:inline-flex; align-items:center; gap:2px;">🖨️ พิมพ์ใบขออนุมัติ</button>`;
      const hasLoanAmt = (parseFloat(t.budget) > 0) || (details && details.hasLoan);
      const loanAmtVal = parseFloat(t.budget) || (details && details.loan ? parseFloat(details.loan.loanAmount) : 0) || 0;
      const clCount = parseInt(t.clearanceCount, 10) || 0;
      let clearanceBtn = '';
      if (hasLoanAmt && t.status !== 'ไม่อนุมัติ') {
        if (clCount === 0 || t.status === 'ส่งกลับแก้ไข' || t.clearanceStatus === 'ส่งกลับแก้ไข' || t.clearanceStatus === 'ปฏิเสธ') {
          clearanceBtn = `<button class="btn btn-primary btn-xs" onclick="goToTravelClearance('${t.travelId}', ${loanAmtVal})" style="padding:3px 8px; font-size:10px; background:#0d9488; border-color:#0d9488; display:inline-flex; align-items:center; gap:2px; font-weight:600;">💰 เคลียร์เงินยืม</button>`;
        } else if (t.clearanceStatus === 'อนุมัติแล้ว') {
          clearanceBtn = `<span class="badge" style="font-size:10px; padding:2px 6px; background:#d1fae5; color:#065f46; border-radius:4px;">✅ เคลียร์เงินแล้ว</span>`;
        } else {
          clearanceBtn = `<span class="badge" style="font-size:10px; padding:2px 6px; background:#fef3c7; color:#92400e; border-radius:4px;">⏳ รอตรวจเคลียร์เงิน</span>`;
        }
      }
      
      if (currentUser.role === 'admin') {
        let approveBlock = '';
        if (t.status === 'รอการอนุมัติ' || t.status === 'รับทราบ') {
          approveBlock = `
            <div style="display:flex; gap:4px; margin-bottom:4px; flex-wrap:wrap; justify-content:center;">
              <button class="btn btn-primary btn-sm" onclick="approveTravel('${t.travelId}', 'อนุมัติ')" style="padding:4px 8px; font-size:11px; background:#10b981; border-color:#10b981;">อนุมัติ</button>
              <button class="btn btn-danger btn-sm" onclick="approveTravel('${t.travelId}', 'ไม่อนุมัติ')" style="padding:4px 8px; font-size:11px; background:#ef4444; border-color:#ef4444; color:white;">ปฏิเสธ</button>
              <button class="btn btn-warning btn-sm" onclick="returnTravelForEdit('${t.travelId}')" style="padding:4px 8px; font-size:11px; background:#f59e0b; border-color:#d97706; color:white;">↩️ ส่งกลับแก้ไข</button>
            </div>
          `;
        } else if (t.status === 'อนุมัติ') {
          approveBlock = `
            <div style="display:flex; gap:4px; margin-bottom:4px; flex-wrap:wrap; justify-content:center;">
              <button class="btn btn-warning btn-xs" onclick="returnTravelForEdit('${t.travelId}')" style="padding:3px 6px; font-size:10px; background:#fef3c7; color:#d97706; border-color:#fde68a;">↩️ ส่งกลับแก้ไข</button>
            </div>
          `;
        }
        
        actionHtml = `
          <div style="display:flex; flex-direction:column; gap:4px; align-items:center;">
            ${approveBlock}
            <div style="display:flex; gap:4px; flex-wrap:wrap; justify-content:center; align-items:center;">
              ${clearanceBtn}
              <button class="btn btn-outline btn-xs" onclick="goToIssueTravelOrder('${t.travelId}')" style="padding:3px 6px; font-size:10px; color:#0f766e; border-color:#5eead4; display:inline-flex; align-items:center; gap:2px;">📜 ออกคำสั่ง</button>
              ${printBtn}
              <button class="btn btn-outline btn-xs" onclick="openEditTravelForm('${t.travelId}')" style="padding:3px 6px; font-size:10px; color:#4f46e5; border-color:#818cf8; display:inline-flex; align-items:center; gap:2px;">✏️ แก้ไข</button>
              <button class="btn btn-outline btn-xs" onclick="deleteTravelRecord('${t.travelId}')" style="padding:3px 6px; font-size:10px; color:#ef4444; border-color:#fca5a5; display:inline-flex; align-items:center; gap:2px;">🗑️ ลบ</button>
            </div>
          </div>
        `;
      } else {
        let editBtn = '';
        if (t.status === 'ส่งกลับแก้ไข') {
          editBtn = `<button class="btn btn-warning btn-xs" onclick="openEditTravelForm('${t.travelId}')" style="padding:3px 6px; font-size:10px; background:#fef3c7; color:#d97706; border-color:#fde68a; display:inline-flex; align-items:center; gap:2px; font-weight:600;">✏️ แก้ไขคำขอ</button>`;
        }
        actionHtml = `
          <div style="display:flex; gap:4px; flex-wrap:wrap; justify-content:center; align-items:center;">
            ${clearanceBtn}
            ${printBtn}
            ${editBtn}
          </div>
        `;
      }
      
      const budgetText = parseFloat(t.budget) > 0 ? ` (งบ ${parseFloat(t.budget).toLocaleString()} บ.)` : '';
      const hasLoanFlag = (parseFloat(t.budget) > 0) || (details && details.hasLoan);
      const sfBadge = hasLoanFlag 
        ? `<div style="margin-top:4px;"><span class="badge" style="font-size:10px; padding:2px 6px; background:#eff6ff; color:#2563eb; border:1px solid #bfdbfe; cursor:pointer;" onclick="manualSyncTravelLoan('${t.travelId}')" title="คลิกเพื่อส่งสัญญายืมเงินไปยัง SmartFlow อีกครั้ง">⚡ SmartFlow Link</span></div>` 
        : '';
      
      let returnCommentBadge = '';
      if (details.returnComment && t.status === 'ส่งกลับแก้ไข') {
        returnCommentBadge = `
          <div style="font-size:11px; color:#d97706; margin-top:4px; max-width:200px; background:#fffbeb; padding:3px 6px; border-radius:4px; border:1px solid #fde68a; text-align:left; line-height:1.3;">
            💬 <strong>หมายเหตุแอดมิน:</strong> ${escapeHtml(details.returnComment)}
          </div>
        `;
      }

      tbody.innerHTML += `
        <tr>
          <td>
            <div style="font-weight:600; color:var(--neutral-800);">${t.subject}</div>
            <div style="font-size:11px; color:var(--neutral-500);">📍 ${t.destination}${budgetText}</div>
            ${currentUser.role === 'admin' ? `<div style="font-size:11px; color:#0369a1; font-weight:500;">ผู้ขอ: ${t.fullName}</div>` : ''}
            ${sfBadge}
          </td>
          <td>
            <div style="font-weight:500;">${formatDate(t.startDate)}</div>
            <div style="font-size:11px; color:var(--neutral-500);">ถึง ${formatDate(t.endDate)}</div>
          </td>
          <td style="text-align:center; font-weight:bold;">${parseFloat(t.totalDays)}</td>
          <td style="text-align:right; font-weight:600; color:#0f766e;">
            ${parseFloat(t.budget) > 0 ? parseFloat(t.budget).toLocaleString('en-US', { minimumFractionDigits: 2 }) : '-'}
          </td>
          <td>
            ${renderBadge(t.status)}
            ${returnCommentBadge}
          </td>
          <td>${actionHtml}</td>
        </tr>
      `;
    });
  } catch (err) {
    console.error('Error loading travel history:', err);
  }
}

// ==========================================
// --- SmartFlow Live Status & Sync System ---
// ==========================================
let _smartflowLastStatus = null;

window.checkSmartFlowStatus = async (interactive = false) => {
  const footerDot = document.getElementById('sf-footer-dot');
  const footerText = document.getElementById('sf-footer-text');
  const footerIcon = document.getElementById('sf-footer-icon');
  const floatDot = document.getElementById('sf-float-dot');
  const floatText = document.getElementById('sf-float-text');

  if (footerIcon) footerIcon.classList.add('fa-spin');
  if (footerDot) footerDot.className = 'sf-pulse-dot checking';
  if (floatDot) floatDot.className = 'sf-pulse-dot checking';
  if (footerText) footerText.textContent = 'กำลังเชื่อมต่อ...';
  if (floatText) floatText.textContent = 'เชื่อมต่อ...';

  const startTime = Date.now();
  try {
    const res = await fetch(`${API_BASE_URL}/api/smartflow/status`);
    const data = await res.json();
    const duration = Date.now() - startTime;
    _smartflowLastStatus = { ...data, latency: duration, checkedAt: new Date().toLocaleTimeString('th-TH') };

    if (data.online) {
      if (footerDot) footerDot.className = 'sf-pulse-dot online';
      if (floatDot) floatDot.className = 'sf-pulse-dot online';
      if (footerText) footerText.innerHTML = `<span style="color:#16a34a; font-weight:600;">🟢 ออนไลน์</span> (${duration}ms)`;
      if (floatText) floatText.innerHTML = `<span style="color:#16a34a; font-weight:600;">พร้อมใช้งาน</span>`;
    } else {
      if (footerDot) footerDot.className = 'sf-pulse-dot offline';
      if (floatDot) floatDot.className = 'sf-pulse-dot offline';
      if (footerText) footerText.innerHTML = `<span style="color:#dc2626; font-weight:600;">🔴 ออฟไลน์</span>`;
      if (floatText) floatText.innerHTML = `<span style="color:#dc2626; font-weight:600;">ออฟไลน์</span>`;
    }

    if (interactive) {
      const isOnline = data.online;
      Swal.fire({
        title: isOnline ? '🟢 SmartFlow เชื่อมต่อสำเร็จ' : '🔴 SmartFlow ออฟไลน์',
        html: `
          <div style="text-align:left; font-size:13px; line-height:1.6; background:#f8fafc; padding:12px; border-radius:8px; border:1px solid #e2e8f0;">
            <div><b>สถานะระบบ:</b> ${isOnline ? '<span style="color:#16a34a; font-weight:bold;">ออนไลน์ (พร้อมรับส่งสัญญายืมเงิน & LINE Sync)</span>' : '<span style="color:#dc2626; font-weight:bold;">ไม่สามารถติดต่อได้</span>'}</div>
            <div><b>Endpoint:</b> <code style="font-size:11px; word-break:break-all;">${data.smartflowUrl || '-'}</code></div>
            <div><b>ความเร็วตอบสนอง:</b> ${duration} ms</div>
            <div><b>ตรวจสอบล่าสุด:</b> ${_smartflowLastStatus.checkedAt}</div>
            ${data.error ? `<div style="color:#dc2626; margin-top:6px;"><b>Error:</b> ${data.error}</div>` : ''}
            ${isOnline ? `
              <hr style="margin:10px 0; border:0; border-top:1px solid #e2e8f0;">
              <div style="text-align:center;">
                <button type="button" class="btn btn-sm" onclick="syncAllLineUsersToSmartFlow()" style="font-size:11px; padding:6px 14px; border-radius:20px; background:#06c755; color:white; border:none; cursor:pointer; font-weight:600;">
                  <i class="fa-brands fa-line"></i> ซิงค์ Line ID บุคลากรทั้งหมดไปยัง SmartFlow
                </button>
              </div>
            ` : ''}
          </div>
        `,
        icon: isOnline ? 'success' : 'warning',
        showCancelButton: true,
        confirmButtonText: '🔄 ทดสอบใหม่อีกครั้ง',
        cancelButtonText: 'ปิด',
        confirmButtonColor: '#4f46e5'
      }).then((r) => {
        if (r.isConfirmed) checkSmartFlowStatus(true);
      });
    }
  } catch (err) {
    if (footerDot) footerDot.className = 'sf-pulse-dot offline';
    if (floatDot) floatDot.className = 'sf-pulse-dot offline';
    if (footerText) footerText.innerHTML = `<span style="color:#dc2626; font-weight:600;">🔴 ไม่สามารถเชื่อมต่อ</span>`;
    if (floatText) floatText.innerHTML = `<span style="color:#dc2626; font-weight:600;">ออฟไลน์</span>`;
    if (interactive) {
      Swal.fire('ข้อผิดพลาด', `ไม่สามารถติดต่อหลังบ้านเพื่อเช็ค SmartFlow: ${err.message}`, 'error');
    }
  } finally {
    if (footerIcon) footerIcon.classList.remove('fa-spin');
  }
};

window.syncAllLineUsersToSmartFlow = async () => {
  Swal.fire({
    title: 'กำลังซิงค์ Line User ID ทั้งหมด...',
    text: 'กรุณารอสักครู่ ระบบกำลังเทียบชื่อและส่งข้อมูลไปยัง SmartFlow',
    allowOutsideClick: false,
    didOpen: () => Swal.showLoading()
  });

  try {
    const res = await fetch(`${API_BASE_URL}/api/smartflow/sync-all-line-users`, { method: 'POST' });
    const json = await res.json();
    if (json.success) {
      const data = json.data || {};
      Swal.fire(
        'ซิงค์สำเร็จ!',
        `ระบบได้เทียบชื่อและส่ง Line User ID ไปยัง SmartFlow สำเร็จจำนวน ${data.matchedCount || 0} คน (ไม่พบใน SmartFlow ${data.unmatchedCount || 0} คน)`,
        'success'
      );
    } else {
      Swal.fire('แจ้งเตือน', json.message || 'ไม่สามารถซิงค์ข้อมูลได้', 'warning');
    }
  } catch (err) {
    Swal.fire('เกิดข้อผิดพลาด', err.message, 'error');
  }
};

window.manualSyncTravelLoan = async (travelId) => {
  Swal.fire({
    title: 'กำลังส่งข้อมูลสัญญายืมเงิน...',
    text: 'กรุณารอสักครู่ ระบบกำลังส่งข้อมูล JSON ไปยัง SmartFlow',
    allowOutsideClick: false,
    didOpen: () => Swal.showLoading()
  });

  try {
    const res = await fetch(`${API_BASE_URL}/api/travel/${travelId}/smartflow-sync`, { method: 'POST' });
    const json = await res.json();
    if (json.success) {
      Swal.fire('สำเร็จ', 'ส่งข้อมูลสัญญายืมเงินไปยังระบบ SmartFlow เรียบร้อยแล้ว!', 'success');
    } else {
      Swal.fire('แจ้งเตือน', json.message || json.error || 'ไม่สามารถส่งข้อมูลได้', 'warning');
    }
  } catch (err) {
    Swal.fire('เกิดข้อผิดพลาด', err.message, 'error');
  }
};

async function approveTravel(travelId, status) {
  const confirmText = status === 'อนุมัติ' ? 'อนุมัติคำขอไปราชการนี้?' : 'ปฏิเสธคำขอไปราชการนี้?';
  const result = await Swal.fire({
    title: 'ยืนยันการดำเนินการ',
    text: confirmText,
    icon: 'question',
    showCancelButton: true,
    confirmButtonText: 'ยืนยัน',
    cancelButtonText: 'ยกเลิก'
  });
  
  if (result.isConfirmed) {
    showLoading('กำลังบันทึกข้อมูล...');
    try {
      const res = await fetch(`${API_BASE_URL}/api/travel/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ travelId, status })
      });
      const data = await res.json();
      if (data.success) {
        Swal.fire('สำเร็จ', data.message, 'success');
        loadTravelHistory();
      } else {
        showError(data.message);
      }
    } catch (err) {
      showError('เกิดข้อผิดพลาด: ' + err.message);
    }
  }
}

window.returnTravelForEdit = async (travelId) => {
  const { value: comment } = await Swal.fire({
    title: '↩️ ส่งกลับเพื่อแก้ไขคำขอ',
    text: 'ระบุเหตุผลหรือจุดที่ต้องการให้ผู้เสนอขอแก้ไข:',
    input: 'textarea',
    inputPlaceholder: 'กรอกเหตุผลหรือรายละเอียดที่ต้องแก้ไข เช่น กรุณาแนบเอกสารอ้างอิง หรือปรับยอดเงิน...',
    inputAttributes: {
      'aria-label': 'เหตุผลการส่งกลับแก้ไข'
    },
    showCancelButton: true,
    confirmButtonText: 'ยืนยันส่งกลับแก้ไข',
    cancelButtonText: 'ยกเลิก',
    confirmButtonColor: '#d97706',
    inputValidator: (value) => {
      if (!value || !value.trim()) {
        return 'กรุณาระบุเหตุผลการส่งกลับแก้ไข!';
      }
    }
  });

  if (comment !== undefined && comment !== null) {
    showLoading('กำลังส่งกลับเพื่อแก้ไข...');
    try {
      const res = await fetch(`${API_BASE_URL}/api/travel/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ travelId, status: 'ส่งกลับแก้ไข', comment: comment.trim() })
      });
      const data = await res.json();
      if (data.success) {
        Swal.fire('สำเร็จ', 'ส่งกลับคำขอเพื่อแก้ไขเรียบร้อยแล้ว และระบบได้ส่งการแจ้งเตือนไปยังผู้ขอแล้ว', 'success');
        loadTravelHistory();
      } else {
        showError(data.message);
      }
    } catch (err) {
      showError('เกิดข้อผิดพลาด: ' + err.message);
    }
  }
};

window.deleteTravelRecord = (travelId) => {
  Swal.fire({
    title: 'ต้องการลบประวัติการขอไปราชการ?',
    text: "ประวัติการเดินทางนี้ รวมถึงรายงานผลการเดินทางและรายละเอียดการเคลียร์เงินยืมที่เกี่ยวข้องจะถูกลบออกอย่างถาวร",
    icon: 'warning',
    showCancelButton: true,
    confirmButtonColor: '#ef4444',
    confirmButtonText: 'ยืนยันลบข้อมูล',
    cancelButtonText: 'ยกเลิก'
  }).then(async (result) => {
    if (result.isConfirmed) {
      showLoading('กำลังลบข้อมูล...');
      try {
        const res = await fetch(`${API_BASE_URL}/api/travel/${travelId}`, {
          method: 'DELETE'
        });
        const r = await res.json();
        if (r.success) {
          Swal.fire('สำเร็จ', 'ลบคำขอไปราชการเรียบร้อยแล้ว', 'success');
          loadTravelHistory();
        } else {
          showError(r.message);
        }
      } catch (err) {
        showError(err.message);
      }
    }
  });
};

window.openEditTravelForm = async (travelId) => {
  showLoading('กำลังโหลดข้อมูลคำขอเดินทาง...');
  try {
    const res = await fetch(`${API_BASE_URL}/api/travel?travelId=${travelId}`);
    const travels = await res.json();
    if (!travels || travels.length === 0) {
      Swal.close();
      showError('ไม่พบข้อมูลคำขอเดินทาง');
      return;
    }
    const t = travels[0];
    let details = {};
    try {
      details = typeof t.details === 'string' ? JSON.parse(t.details) : (t.details || {});
    } catch (e) {
      details = {};
    }
    Swal.close();

    _editingTravelId = travelId;

    // Show Edit Mode Banner
    const banner = document.getElementById('travel-edit-mode-banner');
    const bSubject = document.getElementById('travel-edit-banner-subject');
    const bCommentWrap = document.getElementById('travel-edit-banner-comment-wrapper');
    const bComment = document.getElementById('travel-edit-banner-comment');
    if (banner) {
      banner.style.display = 'flex';
      if (bSubject) bSubject.textContent = `"${t.subject}" (ID: ${travelId})`;
      if (details.returnComment) {
        if (bCommentWrap) bCommentWrap.style.display = 'block';
        if (bComment) bComment.textContent = details.returnComment;
      } else {
        if (bCommentWrap) bCommentWrap.style.display = 'none';
      }
    }

    // Update submit button texts
    const btn1 = document.getElementById('travel-nav-tab1-submit');
    if (btn1) btn1.innerHTML = '💾 บันทึกการแก้ไขและยื่นคำขอ';
    const btn3 = document.getElementById('travel-nav-tab3-submit');
    if (btn3) btn3.innerHTML = '💾 บันทึกการแก้ไขและยื่นคำขอ';

    // Populate Tab 1: Memo fields
    if (document.getElementById('travel-subject')) document.getElementById('travel-subject').value = t.subject || '';
    if (document.getElementById('travel-destination')) document.getElementById('travel-destination').value = t.destination || '';
    if (document.getElementById('travel-start-date')) document.getElementById('travel-start-date').value = t.startDate ? t.startDate.substring(0, 10) : '';
    if (document.getElementById('travel-end-date')) document.getElementById('travel-end-date').value = t.endDate ? t.endDate.substring(0, 10) : '';
    if (document.getElementById('travel-total-days')) document.getElementById('travel-total-days').value = t.totalDays || 1;
    if (document.getElementById('travel-doc-date')) document.getElementById('travel-doc-date').value = details.docDate || (t.startDate ? t.startDate.substring(0, 10) : '');
    if (document.getElementById('travel-requester-name')) document.getElementById('travel-requester-name').value = details.requesterName || t.fullName || '';
    if (document.getElementById('travel-department')) document.getElementById('travel-department').value = details.department || '';
    if (document.getElementById('travel-purpose-detail')) document.getElementById('travel-purpose-detail').value = details.purposeDetail || '';
    if (document.getElementById('travel-ref-doc')) document.getElementById('travel-ref-doc').value = details.refDoc || '';
    if (document.getElementById('travel-ref-date')) document.getElementById('travel-ref-date').value = details.refDate || '';
    if (document.getElementById('travel-delegate-name')) document.getElementById('travel-delegate-name').value = details.delegateName || '';
    if (document.getElementById('travel-delegate-pos')) document.getElementById('travel-delegate-pos').value = details.delegatePos || '';
    if (document.getElementById('travel-vehicle-driver')) document.getElementById('travel-vehicle-driver').value = details.vehicleDriver || '';
    if (document.getElementById('travel-vehicle-supervisor')) document.getElementById('travel-vehicle-supervisor').value = details.vehicleSupervisor || '';

    // Expense type radio
    const expType = details.expenseType || 'claim';
    const eRadio = document.querySelector(`input[name="travel-expense-type"][value="${expType}"]`);
    if (eRadio) {
      eRadio.checked = true;
      if (typeof toggleExpenseFields === 'function') toggleExpenseFields();
    }

    // Restore requester category
    const reqCatEl = document.getElementById('travel-requester-category');
    if (reqCatEl) {
      reqCatEl.value = details.requesterCategory || inferTravelerCategory(t.requesterPosition || (currentUser && currentUser.position) || '', (currentUser && currentUser.staffType) || '');
    }

    // Populate Travelers list FIRST so personal car owner dropdowns include all travelers
    const accContainer = document.getElementById('travel-accompanied-list');
    if (accContainer) {
      accContainer.innerHTML = '';
      if (details.travelers && Array.isArray(details.travelers) && details.travelers.length > 0) {
        details.travelers.forEach(tr => {
          const trCat = tr.category || inferTravelerCategory(tr.position || '', '');
          window.addTravelerRow(tr.name || '', tr.position || '', trCat);
        });
      }
    }

    // Restore mixed vehicle checkboxes, driver & personal cars list BEFORE syncing expense groups
    const vTypeStr = String(t.vehicleType || 'public');
    const vTypesArr = Array.isArray(details.vehicleTypes) ? details.vehicleTypes : [];
    const isGovEdit = vTypesArr.includes('gov') || vTypeStr.includes('gov');
    const isPersEdit = vTypesArr.includes('personal') || vTypeStr.includes('personal');
    const cbPubEdit = document.getElementById('travel-vtype-public');
    const cbGovEdit = document.getElementById('travel-vtype-gov');
    const cbPerEdit = document.getElementById('travel-vtype-personal');
    if (cbPubEdit) cbPubEdit.checked = !isGovEdit && !isPersEdit;
    if (cbGovEdit) cbGovEdit.checked = isGovEdit;
    if (cbPerEdit) cbPerEdit.checked = isPersEdit;
    if (document.getElementById('travel-gov-vehicle-plate')) {
      document.getElementById('travel-gov-vehicle-plate').value = details.govVehiclePlate || (isGovEdit && !isPersEdit ? (details.vehiclePlate || '') : '');
    }
    const drvClaimEdit = document.getElementById('travel-driver-claim-expenses');
    if (drvClaimEdit) drvClaimEdit.checked = details.includeDriverExpenses !== false;
    const drvQuickEdit = document.getElementById('travel-driver-quick-select');
    if (drvQuickEdit) drvQuickEdit.value = details.vehicleDriver || '';
    const pCarsEditEl = document.getElementById('travel-personal-cars-list');
    if (pCarsEditEl) {
      pCarsEditEl.innerHTML = '';
      if (isPersEdit) {
        if (Array.isArray(details.personalCars) && details.personalCars.length > 0) {
          details.personalCars.forEach(car => addPersonalCarRow(car.owner || '', car.plate || ''));
        } else if (details.vehiclePlate) {
          addPersonalCarRow(details.requesterName || t.fullName || '', details.vehiclePlate);
        }
      }
    }
    _dohDistanceReport = details.dohDistanceReport || null;
    const dohFileEdit = document.getElementById('travel-doh-report-file');
    if (dohFileEdit) dohFileEdit.value = '';
    renderDohReportStatusUI();
    toggleVehicleFields();
    syncTravelExpenseGroups(true);

    // Restore allowance group overrides if saved
    if (details.allowance && Array.isArray(details.allowance.breakdown)) {
      details.allowance.breakdown.forEach(b => {
        const tr = document.querySelector(`#allowance-groups-container .allow-group-row[data-category="${b.category}"]`);
        if (tr) {
          const cntInp = tr.querySelector('.allow-group-count');
          const rateInp = tr.querySelector('.allow-group-rate');
          if (cntInp && b.people !== undefined) cntInp.value = b.people;
          if (rateInp && b.fullRate !== undefined) rateInp.value = b.fullRate;
        }
      });
    }

    // Populate Multi-leg vehicle transport
    const legsContainer = document.getElementById('travel-legs-container');
    if (legsContainer) {
      legsContainer.innerHTML = '';
      _travelLegCounter = 0;
      const legs = details.vehicleData?.legs || [];
      if (legs.length > 0) {
        legs.forEach(leg => window.addTravelLeg(leg));
      } else if (details.routes && details.routes.length > 0) {
        details.routes.forEach(r => window.addTravelLeg({ type: r.vehicle, from: r.from, to: r.to, cost: r.cost }));
      } else {
        window.addTravelLeg();
      }
    }

    // Populate Allowance days
    const adaysContainer = document.getElementById('allowance-days-container');
    if (adaysContainer) {
      adaysContainer.innerHTML = '';
      _allowanceDayCounter = 0;
      if (details.allowanceDaysList && details.allowanceDaysList.length > 0) {
        details.allowanceDaysList.forEach(ad => {
          if (ad.ratio) {
            window.addAllowanceDay(ad.ratio, ad.date || '', ad.customRate || ad.rate || 0);
          } else {
            window.addAllowanceDay(ad.rate, ad.date || '');
          }
        });
      } else {
        window.addAllowanceDay('1', '');
      }
    }

    // Populate Rent and Other
    if (details.rent) {
      const rMode = details.rent.mode === 'actual' ? 'actual' : 'lump_sum';
      const rRadio = document.querySelector(`input[name="travel-rent-mode"][value="${rMode}"]`);
      if (rRadio) rRadio.checked = true;
      const rDays = details.rent.days || 0;
      if (document.getElementById('travel-days-rent')) document.getElementById('travel-days-rent').value = rDays;
      if (Array.isArray(details.rent.breakdown) && details.rent.breakdown.length > 0) {
        details.rent.breakdown.forEach(b => {
          const tr = document.querySelector(`#rent-groups-container .rent-group-row[data-category="${b.category}"]`);
          if (tr) {
            const modeSel = tr.querySelector('.rent-group-mode');
            const peopInp = tr.querySelector('.rent-group-people');
            const nightInp = tr.querySelector('.rent-group-nights');
            const rateInp = tr.querySelector('.rent-group-rate');
            if (modeSel && b.mode) modeSel.value = b.mode;
            if (peopInp && b.people !== undefined) peopInp.value = b.people;
            if (nightInp && b.nights !== undefined) nightInp.value = b.nights;
            if (rateInp && b.rate !== undefined) {
              rateInp.value = b.rate;
              if (b.mode === 'actual') {
                rateInp.removeAttribute('readonly');
                rateInp.style.background = '#ffffff';
              } else {
                rateInp.setAttribute('readonly', true);
                rateInp.style.background = '#f1f5f9';
              }
            }
          }
        });
      } else {
        // Legacy travel record without breakdown
        onGlobalRentNightsChange(rDays);
        const legacyRate = parseFloat(details.rent.rate) || 0;
        if (legacyRate > 0) {
          const cfgRates = getTravelExpenseRates();
          document.querySelectorAll('#rent-groups-container .rent-group-row').forEach(tr => {
            const cat = tr.dataset.category;
            const modeSel = tr.querySelector('.rent-group-mode');
            const rateInp = tr.querySelector('.rent-group-rate');
            if (cfgRates[cat] && legacyRate !== cfgRates[cat].lodgingLumpSum) {
              if (modeSel) modeSel.value = 'actual';
              if (rateInp) { rateInp.removeAttribute('readonly'); rateInp.style.background = '#ffffff'; rateInp.value = legacyRate; }
            }
          });
        }
      }
    }
    if (document.getElementById('travel-other-cost')) document.getElementById('travel-other-cost').value = details.otherCost || 0;
    if (document.getElementById('travel-other-detail')) document.getElementById('travel-other-detail').value = details.otherDetail || '';

    // Calculate estimation totals
    window.calcAllAllowanceDays();

    // Populate Tab 3: Loan
    const hasLoanCheck = document.getElementById('travel-has-loan');
    if (hasLoanCheck) {
      hasLoanCheck.checked = !!details.hasLoan;
      toggleLoanForm();
      if (details.hasLoan && details.loan) {
        if (details.loan.to && document.getElementById('travel-loan-to')) document.getElementById('travel-loan-to').value = details.loan.to;
        if (details.loan.office && document.getElementById('travel-loan-office')) document.getElementById('travel-loan-office').value = details.loan.office;
        if (details.loan.purpose && document.getElementById('travel-loan-purpose')) document.getElementById('travel-loan-purpose').value = details.loan.purpose;
        if (details.loan.location && document.getElementById('travel-loan-location')) document.getElementById('travel-loan-location').value = details.loan.location;
        if (details.loan.allowance !== undefined && document.getElementById('travel-loan-allowance')) document.getElementById('travel-loan-allowance').value = details.loan.allowance;
        if (details.loan.rent !== undefined && document.getElementById('travel-loan-rent')) document.getElementById('travel-loan-rent').value = details.loan.rent;
        if (details.loan.fuel !== undefined && document.getElementById('travel-loan-fuel')) document.getElementById('travel-loan-fuel').value = details.loan.fuel;
        if (details.loan.other !== undefined && document.getElementById('travel-loan-other')) document.getElementById('travel-loan-other').value = details.loan.other;
        calculateLoanTotal();
      }
    }

    // Switch to Tab 1 (Memo) and scroll up to the form
    switchTravelTab('travel-tab-memo');
    const formSection = document.getElementById('travel-section') || document.getElementById('travel-request-form');
    if (formSection) {
      formSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    Swal.fire({
      icon: 'info',
      title: '✏️ เข้าสู่โหมดแก้ไขคำขอ',
      text: 'คุณสามารถปรับปรุงข้อมูลในแถบที่ 1, 2 และ 3 ได้ตามต้องการ เมื่อเสร็จแล้วกด "บันทึกการแก้ไขและยื่นคำขอ"',
      confirmButtonText: 'ตกลง',
      confirmButtonColor: '#0284c7'
    });
  } catch (err) {
    Swal.close();
    showError('เกิดข้อผิดพลาดในการโหลดข้อมูล: ' + err.message);
  }
};

window.cancelEditTravelMode = () => {
  _editingTravelId = null;
  const banner = document.getElementById('travel-edit-mode-banner');
  if (banner) banner.style.display = 'none';

  const btn1 = document.getElementById('travel-nav-tab1-submit');
  if (btn1) btn1.innerHTML = '🚀 ยื่นขออนุญาตเดินทางไปราชการ';
  const btn3 = document.getElementById('travel-nav-tab3-submit');
  if (btn3) btn3.innerHTML = '🚀 ยื่นขออนุญาตเดินทางไปราชการ';

  const form = document.getElementById('travel-request-form');
  if (form) form.reset();

  initTravelPage();
};

window.editTravelRecord = (travelId) => {
  window.openEditTravelForm(travelId);
};

window.submitTravelForm = (e) => {
  if (e && e.preventDefault) e.preventDefault();
  handleTravelSubmit(e);
};

async function handleTravelSubmit(e) {
  if (e && e.preventDefault) e.preventDefault();

  if (!currentUser) {
    Swal.fire('ข้อผิดพลาด', 'กรุณาเข้าสู่ระบบก่อนยื่นคำขอ', 'error');
    return;
  }

  const subject = document.getElementById('travel-subject')?.value?.trim();
  const destination = document.getElementById('travel-destination')?.value?.trim();
  const startDate = document.getElementById('travel-start-date')?.value;
  const endDate = document.getElementById('travel-end-date')?.value;
  const totalDays = parseFloat(document.getElementById('travel-total-days')?.value) || 0;

  if (!subject) {
    switchTravelTab('travel-tab-memo');
    document.getElementById('travel-subject')?.focus();
    Swal.fire('กรุณากรอกข้อมูล', 'กรุณาระบุเรื่อง / วัตถุประสงค์การเดินทางไปราชการ (ในแถบที่ 1)', 'warning');
    return;
  }
  if (!destination) {
    switchTravelTab('travel-tab-memo');
    document.getElementById('travel-destination')?.focus();
    Swal.fire('กรุณากรอกข้อมูล', 'กรุณาระบุสถานที่ไปราชการ (ในแถบที่ 1)', 'warning');
    return;
  }
  if (!startDate || !endDate) {
    switchTravelTab('travel-tab-memo');
    Swal.fire('กรุณากรอกข้อมูล', 'กรุณาระบุวันที่เริ่มต้นและวันที่สิ้นสุดการเดินทาง (ในแถบที่ 1)', 'warning');
    return;
  }
  if (totalDays <= 0) {
    switchTravelTab('travel-tab-memo');
    Swal.fire('ข้อผิดพลาด', 'วันที่เริ่มต้นต้องไม่มากกว่าวันที่สิ้นสุด', 'error');
    return;
  }

  const vState = getSelectedVehicleTypes();
  const vehicleType = vState.vehicleType;
  const personalCars = vState.usePersonal ? collectTab1PersonalCars() : [];

  const govVehiclePlate = vState.useGov ? (document.getElementById('travel-gov-vehicle-plate')?.value?.trim() || '') : '';
  
  const hasLoan = document.getElementById('travel-has-loan')?.checked || false;
  const expenseType = document.querySelector('input[name="travel-expense-type"]:checked')?.value || 'claim';

  if (vState.usePersonal && expenseType === 'claim' && (!_dohDistanceReport || !_dohDistanceReport.dataUrl)) {
    switchTravelTab('travel-tab-estimation');
    const dohBox = document.getElementById('travel-doh-tab2-box');
    if (dohBox) dohBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
    Swal.fire({
      icon: 'warning',
      title: 'กรุณาแนบรายงานระยะทาง (DOHGIS)',
      html: `กรณีเดินทางด้วย <strong>รถยนต์ส่วนตัว</strong> ต้องตรวจสอบระยะทางจากระบบกรมทางหลวงและแนบรายงานในแท็บที่ 2 ก่อนยื่นคำขอ<br><br>
        <a href="https://dohgis.doh.go.th/dohtotravel/" target="_blank" rel="noopener noreferrer"
           style="display:inline-block; background:#0284c7; color:#fff; padding:8px 16px; border-radius:6px; text-decoration:none; font-weight:600;">
          🌐 เปิดระบบตรวจสอบระยะทาง DOHGIS
        </a>`,
      confirmButtonText: 'รับทราบและไปแนบไฟล์',
      confirmButtonColor: '#d97706'
    });
    return;
  }
  let budget = 0;
  if (hasLoan) {
    const allow = parseFloat(document.getElementById('travel-loan-allowance')?.value || 0);
    const rent = parseFloat(document.getElementById('travel-loan-rent')?.value || 0);
    const fuel = parseFloat(document.getElementById('travel-loan-fuel')?.value || 0);
    const other = parseFloat(document.getElementById('travel-loan-other')?.value || 0);
    budget = allow + rent + fuel + other;
  } else if (expenseType === 'claim') {
    const allow = parseFloat(document.getElementById('travel-total-allowance-txt')?.textContent?.replace(/,/g,'')) || 0;
    const rent = parseFloat(document.getElementById('travel-total-rent-txt')?.textContent?.replace(/,/g,'')) || 0;
    const fuel = parseFloat(document.getElementById('travel-legs-grand')?.value) || 0;
    const other = parseFloat(document.getElementById('travel-other-cost')?.value) || 0;
    budget = allow + rent + fuel + other;
  }
  
  const requesterCategory = document.getElementById('travel-requester-category')?.value || 'teacher';
  const travelers = [];
  document.querySelectorAll('.travel-traveler-row').forEach(row => {
    const nameInput = row.querySelector('.traveler-name');
    const posInput = row.querySelector('.traveler-position');
    const catSelect = row.querySelector('.traveler-category');
    if (nameInput && nameInput.value.trim()) {
      const catKey = catSelect ? catSelect.value : inferTravelerCategory(posInput?.value || '', '');
      const catInfo = TRAVEL_POSITION_CATEGORIES.find(x => x.key === catKey);
      travelers.push({
        name: nameInput.value.trim(),
        position: (posInput && posInput.value.trim()) ? posInput.value.trim() : (catInfo ? catInfo.defaultPosition : ''),
        category: catKey
      });
    }
  });

  const allowCalc = collectAllowanceCalculation();
  const rentCalc = collectRentCalculation();

  const allowanceDaysList = allowCalc.dayRows.map(d => ({
    date: d.date,
    ratio: d.ratio,
    customRate: d.customRate,
    rate: d.ratio === 'custom' ? d.customRate : (d.activeRates.length === 1 ? d.activeRates[0] : 0),
    subtotal: d.subtotal
  }));

  // Collect vehicle transport data from multi-leg system
  const routes = [];
  const vehicleLegs = [];
  document.querySelectorAll('#travel-legs-container > div[id^="tleg-"]').forEach(card => {
    const legId  = card.id.replace('tleg-', '');
    const select = card.querySelector('.leg-vehicle-select');
    const type   = select ? select.value : '';
    const cost   = parseFloat(document.getElementById(`tleg-val-${legId}`)?.value) || 0;
    const legData = { type, cost };

    if (['plane','train','bus'].includes(type)) {
      legData.from          = card.querySelector('.leg-from')?.value || '';
      legData.to            = card.querySelector('.leg-to')?.value   || '';
      legData.departDatetime= card.querySelector('.leg-depart')?.value || '';
      legData.returnDatetime= card.querySelector('.leg-return')?.value || '';
      legData.priceGo       = parseFloat(card.querySelector('.leg-price-go')?.value)   || 0;
      legData.priceBack     = parseFloat(card.querySelector('.leg-price-back')?.value)  || 0;
    } else if (['taxi','van','boat','other_transport'].includes(type)) {
      legData.from = card.querySelector('.leg-from')?.value || '';
      legData.to   = card.querySelector('.leg-to')?.value   || '';
      legData.note = card.querySelector('.leg-note')?.value || '';
    } else if (type === 'gov_car') {
      const calcPanel = document.getElementById(`tleg-calc-${legId}`);
      if (calcPanel && calcPanel.style.display !== 'none') {
        legData.mode      = 'calc';
        legData.from      = card.querySelector('.leg-from')?.value || '';
        legData.to        = card.querySelector('.leg-to')?.value   || '';
        legData.km        = parseFloat(card.querySelector('.leg-km')?.value) || 0;
        legData.roundtrip = card.querySelector('.leg-roundtrip')?.checked;
      } else {
        legData.mode       = 'loan';
        legData.from       = card.querySelector('.leg-from-loan')?.value || '';
        legData.to         = card.querySelector('.leg-to-loan')?.value   || '';
        legData.note       = card.querySelector('.leg-note-loan')?.value || '';
        legData.loanAmount = parseFloat(card.querySelector('.leg-loan-amount')?.value) || 0;
      }
    } else if (type === 'personal_car') {
      legData.owner     = card.querySelector('.leg-owner')?.value || '';
      legData.plate     = card.querySelector('.leg-plate')?.value?.trim() || '';
      legData.from      = card.querySelector('.leg-from')?.value || '';
      legData.to        = card.querySelector('.leg-to')?.value   || '';
      legData.km        = parseFloat(card.querySelector('.leg-km')?.value) || 0;
      legData.roundtrip = card.querySelector('.leg-roundtrip')?.checked;
      legData.kmRate    = getPersonalCarRatePerKm();
    }

    vehicleLegs.push(legData);
    if (legData.from || legData.to) {
      routes.push({
        from: legData.from || '',
        to: legData.to || '',
        vehicle: type,
        owner: legData.owner || '',
        plate: legData.plate || '',
        km: legData.km || 0,
        roundtrip: !!legData.roundtrip,
        kmRate: legData.kmRate || 0,
        cost
      });
    }
  });
  const vehicleData = {
    legs: vehicleLegs,
    routeTotal: parseFloat(document.getElementById('travel-legs-grand')?.value) || 0
  };

  const detailsObj = {
    expenseType,
    docDate: document.getElementById('travel-doc-date')?.value || '',
    requesterName: document.getElementById('travel-requester-name')?.value || '',
    requesterCategory,
    department: document.getElementById('travel-department')?.value || '',
    purposeDetail: document.getElementById('travel-purpose-detail')?.value || '',
    refDoc: document.getElementById('travel-ref-doc')?.value || '',
    refDate: document.getElementById('travel-ref-date')?.value || '',
    delegateName: document.getElementById('travel-delegate-name')?.value || '',
    delegatePos: document.getElementById('travel-delegate-pos')?.value || '',
    vehicleTypes: vState.vehicleTypes,
    govVehiclePlate,
    personalCars,
    dohDistanceReport: vState.usePersonal ? _dohDistanceReport : null,
    vehiclePlate: (vState.usePersonal && personalCars.length > 0) ? personalCars.map(c => c.plate).filter(Boolean).join(', ') : govVehiclePlate,
    vehicleDriver: vState.useGov ? (document.getElementById('travel-vehicle-driver')?.value?.trim() || '') : '',
    includeDriverExpenses: getGovCarDriverInfo().includeDriverExpenses,
    vehicleSupervisor: vState.useGov ? (document.getElementById('travel-vehicle-supervisor')?.value?.trim() || '') : '',
    travelers,
    allowanceDaysList,
    routes,
    vehicleData,
    otherCost: parseFloat(document.getElementById('travel-other-cost')?.value) || 0,
    otherDetail: document.getElementById('travel-other-detail')?.value || '',
    allowance: {
      days: allowCalc.activeDayCount,
      rate: allowCalc.groups.length > 0 ? allowCalc.groups[0].fullRate : 0,
      total: allowCalc.grandAllowance,
      breakdown: allowCalc.breakdown
    },
    rent: {
      mode: rentCalc.overallMode,
      days: parseFloat(document.getElementById('travel-days-rent')?.value) || 0,
      rate: rentCalc.breakdown.length > 0 ? rentCalc.breakdown[0].rate : 0,
      people: rentCalc.totalPeople,
      total: rentCalc.totalRent,
      breakdown: rentCalc.breakdown
    },
    hasLoan,
    loan: {
      to: document.getElementById('travel-loan-to')?.value || '',
      office: document.getElementById('travel-loan-office')?.value || '',
      purpose: document.getElementById('travel-loan-purpose')?.value || '',
      location: document.getElementById('travel-loan-location')?.value || '',
      allowance: parseFloat(document.getElementById('travel-loan-allowance')?.value || 0),
      rent: parseFloat(document.getElementById('travel-loan-rent')?.value || 0),
      fuel: parseFloat(document.getElementById('travel-loan-fuel')?.value || 0),
      other: parseFloat(document.getElementById('travel-loan-other')?.value || 0),
      loanAmount: budget,
      thaiBathText: document.getElementById('travel-loan-total-thai-txt')?.textContent || 'ศูนย์บาทถ้วน'
    }
  };
  
  if (_editingTravelId) {
    showLoading('กำลังบันทึกการแก้ไขและยื่นคำขอ...');
    try {
      const res = await fetch(`${API_BASE_URL}/api/travel/${_editingTravelId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject,
          destination,
          startDate,
          endDate,
          totalDays,
          budget,
          vehicleType,
          details: JSON.stringify(detailsObj),
          status: 'รับทราบ'
        })
      });
      const data = await res.json();
      if (data.success) {
        Swal.fire('สำเร็จ', 'บันทึกการแก้ไขเอกสารเรียบร้อยแล้ว (สถานะเปลี่ยนเป็นรับทราบ และส่งข้อมูลต่อไปยัง SmartFlow แล้ว)', 'success');
        _editingTravelId = null;
        const banner = document.getElementById('travel-edit-mode-banner');
        if (banner) banner.style.display = 'none';
        const btn1 = document.getElementById('travel-nav-tab1-submit');
        if (btn1) btn1.innerHTML = '🚀 ยื่นขออนุญาตเดินทางไปราชการ';
        const btn3 = document.getElementById('travel-nav-tab3-submit');
        if (btn3) btn3.innerHTML = '🚀 ยื่นขออนุญาตเดินทางไปราชการ';
        initTravelPage();
      } else {
        showError(data.message);
      }
    } catch (err) {
      showError('เกิดข้อผิดพลาด: ' + err.message);
    }
    return;
  }

  showLoading('กำลังยื่นคำขอไปราชการ...');
  try {
    const res = await fetch(`${API_BASE_URL}/api/travel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: currentUser.userId,
        fullName: currentUser.fullName,
        subject,
        destination,
        startDate,
        endDate,
        totalDays,
        budget,
        vehicleType,
        details: JSON.stringify(detailsObj),
        frontendUrl: getCleanFrontendUrl()
      })
    });
    
    const data = await res.json();
    if (data.success) {
      Swal.fire('สำเร็จ', 'ยื่นคำขอไปราชการเรียบร้อยแล้ว', 'success');
      initTravelPage();
    } else {
      showError(data.message);
    }
  } catch (err) {
    showError('เกิดข้อผิดพลาด: ' + err.message);
  }
}

let reportUploadedPhotos = [];
let approvedTravelsList = [];

async function initTravelReportPage() {
  if (!currentUser) return;
  const form = document.getElementById('travel-report-form');
  if (form) form.reset();
  
  reportUploadedPhotos = [];
  const previewContainer = document.getElementById('report-photo-previews');
  if (previewContainer) previewContainer.innerHTML = '';
  
  const infoCard = document.getElementById('report-travel-info-card');
  if (infoCard) infoCard.style.display = 'none';
  
  const userNameInput = document.getElementById('report-user-name');
  if (userNameInput) userNameInput.value = currentUser.fullName;
  
  await loadApprovedTravelsDropdown();
  await loadTravelReportsHistory();
}

async function loadApprovedTravelsDropdown() {
  const select = document.getElementById('report-travel-select');
  if (!select) return;
  select.innerHTML = '<option value="">-- กรุณาเลือกรายการ --</option>';
  
  try {
    const res = await fetch(`${API_BASE_URL}/api/travel?userId=${currentUser.userId}`);
    const travels = await res.json();
    approvedTravelsList = travels.filter(t => t.status === 'อนุมัติ' || t.status === 'รับทราบ');
    
    if (approvedTravelsList.length === 0) {
      select.innerHTML = '<option value="">-- ไม่มีประวัติเดินทางที่อนุมัติ --</option>';
      return;
    }
    
    approvedTravelsList.forEach(t => {
      const option = document.createElement('option');
      option.value = t.travelId;
      option.textContent = `${t.subject} ณ ${t.destination} (${formatDate(t.startDate)} - ${formatDate(t.endDate)})`;
      select.appendChild(option);
    });
  } catch (err) {
    console.error('Error loading approved travels for dropdown:', err);
  }
}

window.handleReportTravelSelect = (travelId) => {
  const infoCard = document.getElementById('report-travel-info-card');
  if (!infoCard) return;
  
  if (!travelId) {
    infoCard.style.display = 'none';
    return;
  }
  
  const travel = approvedTravelsList.find(t => t.travelId === travelId);
  if (!travel) return;
  
  infoCard.style.display = 'block';
  document.getElementById('info-report-subject').textContent = travel.subject;
  document.getElementById('info-report-destination').textContent = travel.destination;
  document.getElementById('info-report-dates').textContent = `${formatDate(travel.startDate)} - ${formatDate(travel.endDate)}`;
  document.getElementById('info-report-budget').textContent = parseFloat(travel.budget).toLocaleString('en-US', { minimumFractionDigits: 2 });
  
  // Autofill defaults
  document.getElementById('report-subject').value = travel.subject;
  document.getElementById('report-budget').value = travel.budget;
};

function compressImageFile(file, maxWidth = 1200, maxHeight = 1200, quality = 0.75) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let width = img.width;
        let height = img.height;
        if (width > height) {
          if (width > maxWidth) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          }
        } else {
          if (height > maxHeight) {
            width = Math.round((width * maxHeight) / height);
            height = maxHeight;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        const compressedBase64 = canvas.toDataURL('image/jpeg', quality);
        resolve(compressedBase64);
      };
      img.onerror = () => resolve(e.target.result);
      img.src = e.target.result;
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

window.renderReportPhotosPreview = () => {
  const previewContainer = document.getElementById('report-photo-previews');
  if (!previewContainer) return;
  previewContainer.innerHTML = '';
  
  reportUploadedPhotos.forEach((base64, idx) => {
    const div = document.createElement('div');
    div.className = 'photo-preview-item';
    div.style.position = 'relative';
    div.style.width = '140px';
    div.style.height = '140px';
    div.style.border = '1px solid #cbd5e1';
    div.style.borderRadius = '6px';
    div.style.overflow = 'hidden';
    div.style.boxShadow = 'var(--shadow-sm)';
    
    div.innerHTML = `
      <img src="${base64}" style="width:100%; height:100%; object-fit:cover;">
      <button type="button" onclick="removeReportPhoto(${idx})" style="position:absolute; top:4px; right:4px; background:rgba(239,68,68,0.9); color:white; border:none; border-radius:50%; width:22px; height:22px; font-size:10px; font-weight:bold; cursor:pointer; display:flex; align-items:center; justify-content:center; box-shadow:var(--shadow-sm);">✕</button>
    `;
    previewContainer.appendChild(div);
  });
};

window.previewReportPhotos = async (input) => {
  const previewContainer = document.getElementById('report-photo-previews');
  if (!previewContainer) return;
  previewContainer.innerHTML = '<div style="color:var(--neutral-500); font-size:12px; padding:12px; display:flex; align-items:center; gap:6px;">⏳ กำลังประมวลผลและบีบอัดรูปภาพ...</div>';
  reportUploadedPhotos = [];
  
  const files = Array.from(input.files).slice(0, 4); // max 4 photos
  
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const compressedBase64 = await compressImageFile(file, 1200, 1200, 0.75);
    if (compressedBase64) {
      reportUploadedPhotos.push(compressedBase64);
    }
  }
  
  renderReportPhotosPreview();
};

window.removeReportPhoto = (index) => {
  reportUploadedPhotos.splice(index, 1);
  renderReportPhotosPreview();
};

let reportsHistoryList = [];
let clearancesList = [];

window.toggleClearanceSubform = (subformId, isChecked) => {
  const el = document.getElementById(subformId);
  if (!el) return;
  if (isChecked) {
    el.classList.remove('hidden');
  } else {
    el.classList.add('hidden');
  }
  // Auto-detect required supporting documents from travel request (when not restoring saved clearance)
  const autoDetectedDocs = [];
  if (!prevCl) {
    const vType = (reqDetails && reqDetails.vehicleType) || '';
    const legs = (reqDetails && reqDetails.vehicleData && Array.isArray(reqDetails.vehicleData.legs)) ? reqDetails.vehicleData.legs : [];

    // 1. Personal car -> Fuel compensation
    const hasPersonalCar = vType === 'personal' || vType === 'gov+personal' || legs.some(l => l.type === 'personal_car');
    if (hasPersonalCar) {
      document.getElementById('chk-doc-fuel').checked = true;
      document.getElementById('subform-fuel').classList.remove('hidden');
      autoDetectedDocs.push('ใบแนบเบิกค่าชดเชยน้ำมัน (ใช้รถส่วนตัว)');
    }

    // 2. Public transport -> Receipt replacement (บก. 42)
    const publicLegs = legs.filter(l => l.type && l.type !== 'gov_car' && l.type !== 'personal_car');
    const hasPublicTransport = vType === 'public' || vType === 'other' || publicLegs.length > 0;
    if (hasPublicTransport) {
      document.getElementById('chk-doc-replace').checked = true;
      document.getElementById('subform-replace').classList.remove('hidden');
      const descs = document.querySelectorAll('.replace-desc');
      const amts = document.querySelectorAll('.replace-amount');
      publicLegs.slice(0, descs.length).forEach((l, idx) => {
        const routeTxt = (l.from || l.to) ? `จาก ${l.from || '-'} ถึง ${l.to || '-'}` : (l.note || 'ค่ารถโดยสารสาธารณะ');
        if (descs[idx]) descs[idx].value = `ค่ารถโดยสาร ${routeTxt}`;
        if (amts[idx]) amts[idx].value = parseFloat(l.cost) || 0;
      });
      autoDetectedDocs.push('ใบรับรองแทนใบเสร็จ (ใช้รถโดยสารสาธารณะ)');
    }

    // 3. Flat-rate lodging -> Lodging certificate
    const rentObj = reqDetails && reqDetails.rent;
    const rentTotal = rentObj ? (parseFloat(rentObj.total) || 0) : 0;
    const isFlatLodging = rentTotal > 0 && rentObj.type !== 'actual';
    if (isFlatLodging) {
      document.getElementById('chk-doc-lodging').checked = true;
      document.getElementById('subform-lodging').classList.remove('hidden');
      const destStr = (report && report.destination) || (reqDetails && reqDetails.destination) || '';
      const provMatch = destStr.match(/(?:จ\.|จังหวัด)\s*([^\s,]+)/);
      document.getElementById('clearance-lodging-province').value = provMatch ? provMatch[1] : destStr;
      const dateDiffNights = (report && report.startDate && report.endDate) ? Math.max(1, Math.round((new Date(report.endDate) - new Date(report.startDate)) / 86400000)) : 1;
      const nights = (rentObj && parseFloat(rentObj.days) > 0) ? parseFloat(rentObj.days) : dateDiffNights;
      const rateFromBreakdown = (Array.isArray(rentObj.breakdown) && rentObj.breakdown[0] && parseFloat(rentObj.breakdown[0].rate)) || parseFloat(rentObj.rate) || 0;
      document.getElementById('clearance-lodging-nights').value = nights;
      document.getElementById('clearance-lodging-rate').value = rateFromBreakdown > 0 ? rateFromBreakdown : Math.round(rentTotal / nights);
      autoDetectedDocs.push('ใบรับรองการเบิกค่าที่พักเหมาจ่าย');
    }
  }

  const autoNoteEl = document.getElementById('clearance-auto-detect-note');
  if (autoNoteEl) {
    if (autoDetectedDocs.length > 0) {
      autoNoteEl.textContent = `✨ ระบบวิเคราะห์จากคำขอไปราชการและเลือกเอกสารให้อัตโนมัติ: ${autoDetectedDocs.join(', ')} (สามารถติ๊กเลือก/ยกเลิกเพิ่มเติมได้)`;
      autoNoteEl.classList.remove('hidden');
    } else {
      autoNoteEl.classList.add('hidden');
    }
  }

  recalculateClearanceTotals();
};

window.hideClearanceModal = () => {
  document.getElementById('clearance-modal').classList.add('hidden');
};

window.goToTravelClearance = async (travelId, budget) => {
  showPage('travel-report-page');
  await initTravelReportPage();

  const existingReport = (reportsHistoryList || []).find(r => r.travelId === travelId);
  if (existingReport) {
    let reqDetails = null;
    try {
      if (existingReport.travelRequestDetails) reqDetails = JSON.parse(existingReport.travelRequestDetails);
    } catch (e) {}
    const amt = parseFloat(budget) || parseFloat(existingReport.budget) || (reqDetails && reqDetails.loan ? parseFloat(reqDetails.loan.loanAmount) : 0) || 0;
    openClearanceModal(existingReport.reportId, travelId, amt);
    return;
  }

  const select = document.getElementById('report-travel-select');
  if (select && Array.from(select.options).some(o => o.value === travelId)) {
    select.value = travelId;
    handleReportTravelSelect(travelId);
    Swal.fire({
      icon: 'info',
      title: 'กรุณาบันทึกรายงานผลการไปราชการก่อน',
      text: 'ระบบเลือกรายการไปราชการให้แล้ว เมื่อบันทึกรายงานเสร็จจะสามารถกดปุ่มเคลียร์เงินยืมได้ทันที',
      confirmButtonText: 'รับทราบ'
    });
  } else {
    Swal.fire({
      icon: 'info',
      title: 'ยังไม่มีรายงานผลการไปราชการ',
      text: 'ผู้ขอไปราชการต้องบันทึกรายงานผลการไปราชการก่อน จึงจะสามารถดำเนินการเคลียร์เงินยืมได้',
      confirmButtonText: 'รับทราบ'
    });
  }
};

window.openClearanceModal = (reportId, travelId, budget) => {
  document.getElementById('clearance-report-id').value = reportId;
  document.getElementById('clearance-travel-id').value = travelId;
  
  // Reset checks & inputs
  const chk8708 = document.getElementById('chk-doc-form8708');
  if (chk8708) chk8708.checked = true;
  const sub8708 = document.getElementById('subform-form8708');
  if (sub8708) sub8708.classList.remove('hidden');

  document.getElementById('chk-doc-replace').checked = false;
  document.getElementById('chk-doc-lodging').checked = false;
  document.getElementById('chk-doc-fuel').checked = false;
  
  document.getElementById('subform-replace').classList.add('hidden');
  document.getElementById('subform-lodging').classList.add('hidden');
  document.getElementById('subform-fuel').classList.add('hidden');
  
  document.querySelectorAll('.replace-amount').forEach(inp => inp.value = 0);
  document.querySelectorAll('.replace-desc').forEach(inp => inp.value = '');
  
  document.getElementById('clearance-lodging-province').value = '';
  document.getElementById('clearance-lodging-nights').value = 0;
  document.getElementById('clearance-lodging-rate').value = 0;
  
  document.getElementById('clearance-fuel-plate').value = '';
  document.getElementById('clearance-fuel-km').value = 0;

  document.getElementById('clearance-borrowed-amt').textContent = budget.toLocaleString('en-US', { minimumFractionDigits: 2 });
  document.getElementById('clearance-total-borrowed').textContent = budget.toFixed(2);
  
  // Find matching report details
  const report = reportsHistoryList.find(r => r.reportId === reportId);
  let contractNo = 'บช. / [เว้นว่าง]';
  let travelers = [];
  
  if (report && report.travelRequestDetails) {
    try {
      const reqDetails = JSON.parse(report.travelRequestDetails);
      if (reqDetails.loan && reqDetails.loan.docNo) {
        contractNo = reqDetails.loan.docNo;
      }
      if (reqDetails.travelers && reqDetails.travelers.length > 0) {
        travelers = reqDetails.travelers;
      }
    } catch(e) {}
  }
  
  document.getElementById('clearance-contract-no').textContent = contractNo;

  // Rebuild travelers table
  const tbody = document.getElementById('clearance-travelers-table-body');
  tbody.innerHTML = '';
  
  const reporterName = report ? report.fullName : currentUser.fullName;
  
  let mainAllow = 0, mainRent = 0, mainVehicle = 0, mainOther = 0;
  let accAllow = 0, accRent = 0;
  
  let reqDetails = null;
  if (report && report.travelRequestDetails) {
    try { reqDetails = JSON.parse(report.travelRequestDetails); } catch(e) {}
  }

  const separateDriverName = (reqDetails && reqDetails.vehicleDriver && reqDetails.includeDriverExpenses !== false) ? String(reqDetails.vehicleDriver).trim() : '';
  const driverAlreadyInList = separateDriverName && (reporterName.trim() === separateDriverName || travelers.some(t => (t.name || '').trim() === separateDriverName));
  const hasSeparateDriver = !!separateDriverName && !driverAlreadyInList;

  if (reqDetails && (reqDetails.expenseType === 'claim' || reqDetails.expenseType === 'project-claim')) {
    const pCount = 1 + (reqDetails.travelers ? reqDetails.travelers.length : 0) + (hasSeparateDriver ? 1 : 0);
    
    // Calculate govCarCost & personal car compensation per owner
    let govCarCost = 0;
    let assignedPersonalVehicleTotal = 0;
    const vehicleByOwner = {};
    const allKnownNames = new Set([reporterName.trim(), ...travelers.map(t => (t.name || '').trim())]);
    let firstPersonalLeg = null;

    if (reqDetails.vehicleData && reqDetails.vehicleData.legs) {
      reqDetails.vehicleData.legs.forEach(leg => {
        if (leg.type === 'gov_car') {
          govCarCost += parseFloat(leg.cost) || 0;
        } else if (leg.type === 'personal_car') {
          if (!firstPersonalLeg) firstPersonalLeg = leg;
          const ownerName = (leg.owner || '').trim();
          const legCost = parseFloat(leg.cost) || 0;
          if (ownerName && allKnownNames.has(ownerName) && legCost > 0) {
            vehicleByOwner[ownerName] = round2((vehicleByOwner[ownerName] || 0) + legCost);
            assignedPersonalVehicleTotal = round2(assignedPersonalVehicleTotal + legCost);
          }
        }
      });
    }

    // Pre-fill personal car subform plate & km if available
    if (firstPersonalLeg) {
      if (firstPersonalLeg.plate) document.getElementById('clearance-fuel-plate').value = firstPersonalLeg.plate;
      if (firstPersonalLeg.km) {
        const totalKm = (parseFloat(firstPersonalLeg.km) || 0) * (firstPersonalLeg.roundtrip ? 2 : 1);
        document.getElementById('clearance-fuel-km').value = totalKm;
      }
    }
    
    const displayAllowance = reqDetails.allowance ? parseFloat(reqDetails.allowance.total || 0) : 0;
    const displayRent = reqDetails.rent ? parseFloat(reqDetails.rent.total || 0) : 0;
    const displayVehicle = reqDetails.vehicleData ? Math.max(0, parseFloat(reqDetails.vehicleData.routeTotal || 0) - govCarCost) : 0;
    const unassignedVehicle = Math.max(0, round2(displayVehicle - assignedPersonalVehicleTotal));
    const displayOther = (parseFloat(reqDetails.otherCost) || 0) + govCarCost;
    
    const allowByCat = {};
    if (reqDetails.allowance && Array.isArray(reqDetails.allowance.breakdown)) {
      reqDetails.allowance.breakdown.forEach(b => {
        allowByCat[b.category] = b.perPerson !== undefined ? b.perPerson : (b.people > 0 ? round2(b.total / b.people) : 0);
      });
    }
    const rentByCat = {};
    if (reqDetails.rent && Array.isArray(reqDetails.rent.breakdown)) {
      reqDetails.rent.breakdown.forEach(b => {
        rentByCat[b.category] = b.perPerson !== undefined ? b.perPerson : (b.people > 0 ? round2(b.total / b.people) : 0);
      });
    }

    const hasAllowBreakdown = Object.keys(allowByCat).length > 0;
    const hasRentBreakdown = Object.keys(rentByCat).length > 0;

    accAllow = round2(displayAllowance / pCount);
    accRent = round2(displayRent / pCount);
    
    const reqCat = reqDetails.requesterCategory || inferTravelerCategory((currentUser && currentUser.position) || '', (currentUser && currentUser.staffType) || '');
    mainAllow = hasAllowBreakdown ? (allowByCat[reqCat] ?? accAllow) : accAllow;
    mainRent = hasRentBreakdown ? (rentByCat[reqCat] ?? accRent) : accRent;
    mainVehicle = round2(unassignedVehicle + (vehicleByOwner[reporterName.trim()] || 0));
    mainOther = displayOther;

    // 1. Add main reporter
    addTravelerClearanceRow(reporterName, 'ผู้รายงาน', mainAllow, mainRent, mainVehicle, mainOther);
    
    // 2. Add accompanying travelers using each person's position category + personal car compensation
    travelers.forEach(t => {
      const tCat = t.category || inferTravelerCategory(t.position || '', '');
      const tAllow = hasAllowBreakdown ? (allowByCat[tCat] ?? accAllow) : accAllow;
      const tRent = hasRentBreakdown ? (rentByCat[tCat] ?? accRent) : accRent;
      const tVeh = vehicleByOwner[(t.name || '').trim()] || 0;
      const tPos = t.position || getTravelCategoryLabel(tCat);
      addTravelerClearanceRow(t.name, tPos, tAllow, tRent, tVeh, 0);
    });
    // 3. Add separate government car driver if claiming expenses
    if (hasSeparateDriver) {
      const dAllow = hasAllowBreakdown ? (allowByCat['driver'] ?? accAllow) : accAllow;
      const dRent = hasRentBreakdown ? (rentByCat['driver'] ?? accRent) : accRent;
      addTravelerClearanceRow(separateDriverName, 'พนักงานขับรถ', dAllow, dRent, 0, 0);
    }
  } else {
    // 1. Add main reporter
    addTravelerClearanceRow(reporterName, 'ผู้รายงาน', 0, 0, 0, 0);
    // 2. Add accompanying travelers
    travelers.forEach(t => {
      const tCat = t.category || inferTravelerCategory(t.position || '', '');
      addTravelerClearanceRow(t.name, t.position || getTravelCategoryLabel(tCat), 0, 0, 0, 0);
    });
  }
  
  // Restore previous clearance data if re-editing
  const prevCl = (clearancesList || []).find(c => c.reportId === reportId);
  if (prevCl && prevCl.details) {
    try {
      const pd = typeof prevCl.details === 'string' ? JSON.parse(prevCl.details) : prevCl.details;
      if (pd) {
        if (pd.hasForm8708 === false) {
          const chk8708El = document.getElementById('chk-doc-form8708');
          const sub8708El = document.getElementById('subform-form8708');
          if (chk8708El) chk8708El.checked = false;
          if (sub8708El) sub8708El.classList.add('hidden');
        }
        if (pd.hasReplace) {
          document.getElementById('chk-doc-replace').checked = true;
          document.getElementById('subform-replace').classList.remove('hidden');
          const descs = document.querySelectorAll('.replace-desc');
          const amts = document.querySelectorAll('.replace-amount');
          (pd.replaceItems || []).forEach((it, idx) => {
            if (descs[idx]) descs[idx].value = it.desc || '';
            if (amts[idx]) amts[idx].value = it.amt || 0;
          });
        }
        if (pd.hasLodging && pd.lodging) {
          document.getElementById('chk-doc-lodging').checked = true;
          document.getElementById('subform-lodging').classList.remove('hidden');
          document.getElementById('clearance-lodging-province').value = pd.lodging.province || '';
          document.getElementById('clearance-lodging-nights').value = pd.lodging.nights || 0;
          document.getElementById('clearance-lodging-rate').value = pd.lodging.rate || 0;
        }
        if (pd.hasFuel && pd.fuel) {
          document.getElementById('chk-doc-fuel').checked = true;
          document.getElementById('subform-fuel').classList.remove('hidden');
          document.getElementById('clearance-fuel-plate').value = pd.fuel.plate || '';
          document.getElementById('clearance-fuel-km').value = pd.fuel.km || 0;
        }
        if (Array.isArray(pd.travelers) && pd.travelers.length > 0) {
          tbody.innerHTML = '';
          pd.travelers.forEach(tr => {
            addTravelerClearanceRow(tr.name, tr.position || '', tr.allowance || 0, tr.rent || 0, tr.vehicle || 0, tr.other || 0);
          });
        }
      }
    } catch (_) {}
  }

  // Auto-detect required supporting documents from travel request (when not restoring saved clearance)
  const autoDetectedDocs = [];
  if (!prevCl) {
    const vType = (reqDetails && reqDetails.vehicleType) || '';
    const legs = (reqDetails && reqDetails.vehicleData && Array.isArray(reqDetails.vehicleData.legs)) ? reqDetails.vehicleData.legs : [];

    // 1. Personal car -> Fuel compensation
    const hasPersonalCar = vType === 'personal' || vType === 'gov+personal' || legs.some(l => l.type === 'personal_car');
    if (hasPersonalCar) {
      document.getElementById('chk-doc-fuel').checked = true;
      document.getElementById('subform-fuel').classList.remove('hidden');
      autoDetectedDocs.push('ใบแนบเบิกค่าชดเชยน้ำมัน (ใช้รถส่วนตัว)');
    }

    // 2. Public transport -> Receipt replacement (บก. 42)
    const publicLegs = legs.filter(l => l.type && l.type !== 'gov_car' && l.type !== 'personal_car');
    const hasPublicTransport = vType === 'public' || vType === 'other' || publicLegs.length > 0;
    if (hasPublicTransport) {
      document.getElementById('chk-doc-replace').checked = true;
      document.getElementById('subform-replace').classList.remove('hidden');
      const descs = document.querySelectorAll('.replace-desc');
      const amts = document.querySelectorAll('.replace-amount');
      publicLegs.slice(0, descs.length).forEach((l, idx) => {
        const routeTxt = (l.from || l.to) ? `จาก ${l.from || '-'} ถึง ${l.to || '-'}` : (l.note || 'ค่ารถโดยสารสาธารณะ');
        if (descs[idx]) descs[idx].value = `ค่ารถโดยสาร ${routeTxt}`;
        if (amts[idx]) amts[idx].value = parseFloat(l.cost) || 0;
      });
      autoDetectedDocs.push('ใบรับรองแทนใบเสร็จ (ใช้รถโดยสารสาธารณะ)');
    }

    // 3. Flat-rate lodging -> Lodging certificate
    const rentObj = reqDetails && reqDetails.rent;
    const rentTotal = rentObj ? (parseFloat(rentObj.total) || 0) : 0;
    const isFlatLodging = rentTotal > 0 && rentObj.type !== 'actual';
    if (isFlatLodging) {
      document.getElementById('chk-doc-lodging').checked = true;
      document.getElementById('subform-lodging').classList.remove('hidden');
      const destStr = (report && report.destination) || (reqDetails && reqDetails.destination) || '';
      const provMatch = destStr.match(/(?:จ\.|จังหวัด)\s*([^\s,]+)/);
      document.getElementById('clearance-lodging-province').value = provMatch ? provMatch[1] : destStr;
      const dateDiffNights = (report && report.startDate && report.endDate) ? Math.max(1, Math.round((new Date(report.endDate) - new Date(report.startDate)) / 86400000)) : 1;
      const nights = (rentObj && parseFloat(rentObj.days) > 0) ? parseFloat(rentObj.days) : dateDiffNights;
      const rateFromBreakdown = (Array.isArray(rentObj.breakdown) && rentObj.breakdown[0] && parseFloat(rentObj.breakdown[0].rate)) || parseFloat(rentObj.rate) || 0;
      document.getElementById('clearance-lodging-nights').value = nights;
      document.getElementById('clearance-lodging-rate').value = rateFromBreakdown > 0 ? rateFromBreakdown : Math.round(rentTotal / nights);
      autoDetectedDocs.push('ใบรับรองการเบิกค่าที่พักเหมาจ่าย');
    }
  }

  const autoNoteEl = document.getElementById('clearance-auto-detect-note');
  if (autoNoteEl) {
    if (autoDetectedDocs.length > 0) {
      autoNoteEl.textContent = `✨ ระบบวิเคราะห์จากคำขอไปราชการและเลือกเอกสารให้อัตโนมัติ: ${autoDetectedDocs.join(', ')} (สามารถติ๊กเลือก/ยกเลิกเพิ่มเติมได้)`;
      autoNoteEl.classList.remove('hidden');
    } else {
      autoNoteEl.classList.add('hidden');
    }
  }

  recalculateClearanceTotals();
  initForm8708Fields(report, reqDetails);
  document.getElementById('clearance-modal').classList.remove('hidden');
};

function normalizeDateForInput8708(val) {
  if (!val) return '';
  const m = String(val).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '';
  let y = parseInt(m[1], 10);
  if (y > 2400) y -= 543;
  return `${y}-${m[2]}-${m[3]}`;
}

function initForm8708Fields(report, reqDetails) {
  const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v ?? ''; };
  const dest = (report && report.destination) || (reqDetails && reqDetails.destination) || '';
  const distMatch = dest.match(/(?:อ\.|อำเภอ)\s*([^\s,]+)/);
  const provMatch = dest.match(/(?:จ\.|จังหวัด)\s*([^\s,]+)/);

  setVal('f8708-budget-type', '');
  setVal('f8708-product-type', '');
  setVal('f8708-order-no', (reqDetails && reqDetails.docNo) || '');
  setVal('f8708-order-date', normalizeDateForInput8708((reqDetails && reqDetails.docDate) || (report && report.startDate) || ''));
  setVal('f8708-district', distMatch ? distMatch[1] : '');
  setVal('f8708-province', provMatch ? provMatch[1] : '');

  setVal('f8708-dep-from', 'สำนักงาน');
  setVal('f8708-dep-date', normalizeDateForInput8708(report && report.startDate));
  setVal('f8708-dep-time', (reqDetails && reqDetails.depTime) || '06.00');
  setVal('f8708-ret-to', 'สำนักงาน');
  setVal('f8708-ret-date', normalizeDateForInput8708(report && report.endDate));
  setVal('f8708-ret-time', (reqDetails && reqDetails.retTime) || '18.00');
  setVal('f8708-receipt-count', '1');
  setVal('f8708-note', '');

  recalcForm8708Duration();
  syncForm8708FromTravelers(report);

  // Restore saved form8708 if re-clearing
  const prevCl = (clearancesList || []).find(c => report && c.reportId === report.reportId);
  if (prevCl && prevCl.details) {
    try {
      const pd = typeof prevCl.details === 'string' ? JSON.parse(prevCl.details) : prevCl.details;
      if (pd && pd.form8708) {
        const f = pd.form8708;
        if (f.budgetType !== undefined) setVal('f8708-budget-type', f.budgetType);
        if (f.productType !== undefined) setVal('f8708-product-type', f.productType);
        if (f.orderNo !== undefined) setVal('f8708-order-no', f.orderNo);
        if (f.orderDate !== undefined) setVal('f8708-order-date', f.orderDate);
        if (f.district !== undefined) setVal('f8708-district', f.district);
        if (f.province !== undefined) setVal('f8708-province', f.province);
        if (f.depFrom !== undefined) setVal('f8708-dep-from', f.depFrom);
        if (f.depDate !== undefined) setVal('f8708-dep-date', f.depDate);
        if (f.depTime !== undefined) setVal('f8708-dep-time', f.depTime);
        if (f.retTo !== undefined) setVal('f8708-ret-to', f.retTo);
        if (f.retDate !== undefined) setVal('f8708-ret-date', f.retDate);
        if (f.retTime !== undefined) setVal('f8708-ret-time', f.retTime);
        if (f.totalDays !== undefined) setVal('f8708-total-days', f.totalDays);
        if (f.totalHours !== undefined) setVal('f8708-total-hours', f.totalHours);
        if (f.receiptCount !== undefined) setVal('f8708-receipt-count', f.receiptCount);
        if (f.allowDesc !== undefined) setVal('f8708-allow-desc', f.allowDesc);
        if (f.allowDays !== undefined) setVal('f8708-allow-days', f.allowDays);
        if (f.allowAmt !== undefined) setVal('f8708-allow-amt', f.allowAmt);
        if (f.rentDesc !== undefined) setVal('f8708-rent-desc', f.rentDesc);
        if (f.rentDays !== undefined) setVal('f8708-rent-days', f.rentDays);
        if (f.rentAmt !== undefined) setVal('f8708-rent-amt', f.rentAmt);
        if (f.vehDesc !== undefined) setVal('f8708-veh-desc', f.vehDesc);
        if (f.vehAmt !== undefined) setVal('f8708-veh-amt', f.vehAmt);
        if (f.otherDesc !== undefined) setVal('f8708-other-desc', f.otherDesc);
        if (f.otherAmt !== undefined) setVal('f8708-other-amt', f.otherAmt);
        if (f.note !== undefined) setVal('f8708-note', f.note);
        recalcForm8708Total();
      }
    } catch (_) {}
  }
}

window.recalcForm8708Duration = () => {
  const d1 = document.getElementById('f8708-dep-date')?.value;
  const t1 = (document.getElementById('f8708-dep-time')?.value || '06.00').replace(':', '.');
  const d2 = document.getElementById('f8708-ret-date')?.value;
  const t2 = (document.getElementById('f8708-ret-time')?.value || '18.00').replace(':', '.');
  if (!d1 || !d2) return;
  const parseTime = (t) => {
    const m = String(t).match(/(\d{1,2})[.:](\d{2})/);
    return m ? { h: parseInt(m[1], 10), min: parseInt(m[2], 10) } : { h: 0, min: 0 };
  };
  const tm1 = parseTime(t1);
  const tm2 = parseTime(t2);
  const dt1 = new Date(`${d1}T${String(tm1.h).padStart(2, '0')}:${String(tm1.min).padStart(2, '0')}:00`);
  const dt2 = new Date(`${d2}T${String(tm2.h).padStart(2, '0')}:${String(tm2.min).padStart(2, '0')}:00`);
  if (isNaN(dt1.getTime()) || isNaN(dt2.getTime()) || dt2 < dt1) return;
  const diffHoursTotal = Math.floor((dt2 - dt1) / (1000 * 60 * 60));
  const days = Math.floor(diffHoursTotal / 24);
  const hours = diffHoursTotal % 24;
  const daysEl = document.getElementById('f8708-total-days');
  const hrsEl = document.getElementById('f8708-total-hours');
  if (daysEl) daysEl.value = days;
  if (hrsEl) hrsEl.value = hours;
};

window.syncForm8708FromTravelers = (reportOpt) => {
  let sumAllow = 0, sumRent = 0, sumVeh = 0, sumOther = 0;
  document.querySelectorAll('#clearance-travelers-table-body tr').forEach(tr => {
    sumAllow += parseFloat(tr.querySelector('.cl-trav-allowance')?.value) || 0;
    sumRent += parseFloat(tr.querySelector('.cl-trav-rent')?.value) || 0;
    sumVeh += parseFloat(tr.querySelector('.cl-trav-vehicle')?.value) || 0;
    sumOther += parseFloat(tr.querySelector('.cl-trav-other')?.value) || 0;
  });
  const totalDaysVal = reportOpt ? (parseFloat(reportOpt.totalDays) || 1) : (parseFloat(document.getElementById('f8708-total-days')?.value) || 1);
  const nightsVal = Math.max(0, totalDaysVal - 1);
  const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };

  setVal('f8708-allow-desc', sumAllow > 0 ? 'เบี้ยเลี้ยงเดินทาง' : '');
  setVal('f8708-allow-days', sumAllow > 0 ? totalDaysVal : 0);
  setVal('f8708-allow-amt', round2(sumAllow));

  setVal('f8708-rent-desc', sumRent > 0 ? 'ค่าเช่าที่พัก' : '');
  setVal('f8708-rent-days', sumRent > 0 ? nightsVal : 0);
  setVal('f8708-rent-amt', round2(sumRent));

  setVal('f8708-veh-desc', sumVeh > 0 ? 'ค่าพาหนะเดินทาง' : '');
  setVal('f8708-veh-amt', round2(sumVeh));

  setVal('f8708-other-desc', sumOther > 0 ? 'ค่าใช้จ่ายอื่น ๆ' : '');
  setVal('f8708-other-amt', round2(sumOther));

  recalcForm8708Total();
};

window.recalcForm8708Total = () => {
  const a = parseFloat(document.getElementById('f8708-allow-amt')?.value) || 0;
  const r = parseFloat(document.getElementById('f8708-rent-amt')?.value) || 0;
  const v = parseFloat(document.getElementById('f8708-veh-amt')?.value) || 0;
  const o = parseFloat(document.getElementById('f8708-other-amt')?.value) || 0;
  const tot = round2(a + r + v + o);
  const el = document.getElementById('f8708-grand-total');
  if (el) el.textContent = tot.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

function addTravelerClearanceRow(name, position, allowance = 0, rent = 0, vehicle = 0, other = 0) {
  const tbody = document.getElementById('clearance-travelers-table-body');
  const tr = document.createElement('tr');
  tr.innerHTML = `
    <td>
      <div style="font-weight:600; color:var(--neutral-800);">${name}</div>
      <div style="font-size:10px; color:var(--neutral-500);">${position}</div>
      <input type="hidden" class="cl-trav-name" value="${name}">
      <input type="hidden" class="cl-trav-pos" value="${position}">
    </td>
    <td><input type="number" class="form-input cl-trav-allowance" value="${allowance}" style="padding:4px; font-size:12px; width:80px;" onchange="recalculateClearanceTotals()"></td>
    <td><input type="number" class="form-input cl-trav-rent" value="${rent}" style="padding:4px; font-size:12px; width:80px;" onchange="recalculateClearanceTotals()"></td>
    <td><input type="number" class="form-input cl-trav-vehicle" value="${vehicle}" style="padding:4px; font-size:12px; width:80px;" onchange="recalculateClearanceTotals()"></td>
    <td><input type="number" class="form-input cl-trav-other" value="${other}" style="padding:4px; font-size:12px; width:80px;" onchange="recalculateClearanceTotals()"></td>
    <td style="text-align:right; font-weight:700; color:var(--neutral-800); padding-right:8px;"><span class="cl-trav-row-total">0.00</span></td>
  `;
  tbody.appendChild(tr);
}

window.recalculateClearanceTotals = () => {
  let grandSpent = 0;
  
  // 1. Calculate traveler table rows (master payment summary — attachments do not double-count)
  document.querySelectorAll('#clearance-travelers-table-body tr').forEach(tr => {
    const allowance = parseFloat(tr.querySelector('.cl-trav-allowance').value) || 0;
    const rent = parseFloat(tr.querySelector('.cl-trav-rent').value) || 0;
    const vehicle = parseFloat(tr.querySelector('.cl-trav-vehicle').value) || 0;
    const other = parseFloat(tr.querySelector('.cl-trav-other').value) || 0;
    
    const rowTotal = allowance + rent + vehicle + other;
    tr.querySelector('.cl-trav-row-total').textContent = rowTotal.toLocaleString('en-US', { minimumFractionDigits: 2 });
    grandSpent += rowTotal;
  });
  
  document.getElementById('clearance-total-spent').textContent = grandSpent.toFixed(2);
  
  const budget = parseFloat(document.getElementById('clearance-total-borrowed').textContent) || 0;
  const diff = grandSpent - budget;
  const diffText = document.getElementById('clearance-diff-text');
  
  if (diff > 0) {
    diffText.style.color = '#ef4444';
    diffText.textContent = `จ่ายสมทบเพิ่ม: ${diff.toLocaleString('en-US', { minimumFractionDigits: 2 })} บาท`;
  } else if (diff < 0) {
    diffText.style.color = '#f59e0b';
    diffText.textContent = `เงินเหลือส่งคืน: ${Math.abs(diff).toLocaleString('en-US', { minimumFractionDigits: 2 })} บาท`;
  } else {
    diffText.style.color = '#0d9488';
    diffText.textContent = `ยอดเงินเคลียร์พอดี`;
  }
};

window.handleClearanceSubmit = async (e) => {
  e.preventDefault();
  const reportId = document.getElementById('clearance-report-id').value;
  const travelId = document.getElementById('clearance-travel-id').value;
  
  const totalBorrowed = parseFloat(document.getElementById('clearance-total-borrowed').textContent) || 0;
  const totalSpent = parseFloat(document.getElementById('clearance-total-spent').textContent) || 0;
  
  // Gather travelers list
  const travelers = [];
  document.querySelectorAll('#clearance-travelers-table-body tr').forEach(tr => {
    const name = tr.querySelector('.cl-trav-name').value;
    const position = tr.querySelector('.cl-trav-pos').value;
    const allowance = parseFloat(tr.querySelector('.cl-trav-allowance').value) || 0;
    const rent = parseFloat(tr.querySelector('.cl-trav-rent').value) || 0;
    const vehicle = parseFloat(tr.querySelector('.cl-trav-vehicle').value) || 0;
    const other = parseFloat(tr.querySelector('.cl-trav-other').value) || 0;
    const total = allowance + rent + vehicle + other;
    
    travelers.push({ name, position, allowance, rent, vehicle, other, total });
  });
  
  // Gather subforms
  const hasReplace = document.getElementById('chk-doc-replace').checked;
  const replaceItems = [];
  if (hasReplace) {
    const descs = document.querySelectorAll('.replace-desc');
    const amts = document.querySelectorAll('.replace-amount');
    descs.forEach((dInp, idx) => {
      const desc = dInp.value.trim();
      const amt = parseFloat(amts[idx].value) || 0;
      if (desc || amt > 0) {
        replaceItems.push({ desc, amt });
      }
    });
  }
  
  const hasLodging = document.getElementById('chk-doc-lodging').checked;
  const lodging = {
    province: document.getElementById('clearance-lodging-province').value.trim(),
    nights: parseFloat(document.getElementById('clearance-lodging-nights').value) || 0,
    rate: parseFloat(document.getElementById('clearance-lodging-rate').value) || 0,
    total: (parseFloat(document.getElementById('clearance-lodging-nights').value) || 0) * (parseFloat(document.getElementById('clearance-lodging-rate').value) || 0)
  };
  
  const hasFuel = document.getElementById('chk-doc-fuel').checked;
  const fuel = {
    plate: document.getElementById('clearance-fuel-plate').value.trim(),
    km: parseFloat(document.getElementById('clearance-fuel-km').value) || 0,
    total: round2((parseFloat(document.getElementById('clearance-fuel-km').value) || 0) * getPersonalCarRatePerKm())
  };
  
  const hasForm8708 = document.getElementById('chk-doc-form8708')?.checked !== false;
  const getVal = (id) => (document.getElementById(id)?.value ?? '').trim();
  const form8708 = {
    budgetType: getVal('f8708-budget-type'),
    productType: getVal('f8708-product-type'),
    orderNo: getVal('f8708-order-no'),
    orderDate: getVal('f8708-order-date'),
    district: getVal('f8708-district'),
    province: getVal('f8708-province'),
    depFrom: getVal('f8708-dep-from'),
    depDate: getVal('f8708-dep-date'),
    depTime: getVal('f8708-dep-time'),
    retTo: getVal('f8708-ret-to'),
    retDate: getVal('f8708-ret-date'),
    retTime: getVal('f8708-ret-time'),
    totalDays: parseFloat(getVal('f8708-total-days')) || 0,
    totalHours: parseFloat(getVal('f8708-total-hours')) || 0,
    receiptCount: parseInt(getVal('f8708-receipt-count'), 10) || 0,
    allowDesc: getVal('f8708-allow-desc'),
    allowDays: parseFloat(getVal('f8708-allow-days')) || 0,
    allowAmt: parseFloat(getVal('f8708-allow-amt')) || 0,
    rentDesc: getVal('f8708-rent-desc'),
    rentDays: parseFloat(getVal('f8708-rent-days')) || 0,
    rentAmt: parseFloat(getVal('f8708-rent-amt')) || 0,
    vehDesc: getVal('f8708-veh-desc'),
    vehAmt: parseFloat(getVal('f8708-veh-amt')) || 0,
    otherDesc: getVal('f8708-other-desc'),
    otherAmt: parseFloat(getVal('f8708-other-amt')) || 0,
    note: getVal('f8708-note')
  };

  const details = {
    hasForm8708,
    form8708,
    hasReplace,
    replaceItems,
    hasLodging,
    lodging,
    hasFuel,
    fuel,
    travelers
  };
  
  showLoading('กำลังบันทึกและยื่นเอกสารเคลียร์เงิน...');
  try {
    const res = await fetch(`${API_BASE_URL}/api/travel-clearance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reportId,
        travelId,
        userId: currentUser.userId,
        fullName: currentUser.fullName,
        totalSpent,
        totalBorrowed,
        details: JSON.stringify(details)
      })
    });
    
    const data = await res.json();
    if (data.success) {
      Swal.fire('สำเร็จ', data.message, 'success');
      hideClearanceModal();
      initTravelReportPage();
      
      // Auto-trigger printing of the clearance forms
      printClearance(reportId);
    } else {
      showError(data.message);
    }
  } catch (err) {
    showError('เกิดข้อผิดพลาด: ' + err.message);
  }
};

window.approveClearance = async (clearanceId, status) => {
  const confirmText = status === 'อนุมัติแล้ว' ? 'อนุมัติการเคลียร์เงินยืมรายการนี้?' : 'ปฏิเสธการเคลียร์เงินยืมรายการนี้?';
  const result = await Swal.fire({
    title: 'ยืนยันการดำเนินการ',
    text: confirmText,
    icon: 'question',
    showCancelButton: true,
    confirmButtonText: 'ยืนยัน',
    cancelButtonText: 'ยกเลิก'
  });
  
  if (result.isConfirmed) {
    showLoading('กำลังบันทึกข้อมูล...');
    try {
      const res = await fetch(`${API_BASE_URL}/api/travel-clearance/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clearanceId, status })
      });
      const data = await res.json();
      if (data.success) {
        Swal.fire('สำเร็จ', data.message, 'success');
        initTravelReportPage();
      } else {
        showError(data.message);
      }
    } catch (err) {
      showError('เกิดข้อผิดพลาด: ' + err.message);
    }
  }
};

window.printClearance = (reportId) => {
  window.open(`print_clearance_template.html?v=46.0&reportId=${reportId}`, '_blank');
};

async function loadTravelReportsHistory() {
  try {
    reportsHistoryList = [];
    clearancesList = [];
    
    // Fetch clearances first
    const clearanceUrl = currentUser.role === 'admin'
      ? `${API_BASE_URL}/api/travel-clearance`
      : `${API_BASE_URL}/api/travel-clearance?userId=${currentUser.userId}`;
    const clRes = await fetch(clearanceUrl);
    clearancesList = await clRes.json();
    
    const clMap = {};
    clearancesList.forEach(cl => {
      clMap[cl.reportId] = cl;
    });

    const url = currentUser.role === 'admin'
      ? `${API_BASE_URL}/api/travel-report`
      : `${API_BASE_URL}/api/travel-report?userId=${currentUser.userId}`;
      
    const res = await fetch(url);
    reportsHistoryList = await res.json();
    
    const tbody = document.getElementById('travel-report-table-body');
    if (!tbody) return;
    tbody.innerHTML = '';
    
    if (reportsHistoryList.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" class="text-center" style="padding:16px; color:var(--neutral-400);">ไม่มีประวัติรายงานราชการ</td></tr>`;
      return;
    }
    
    reportsHistoryList.forEach(r => {
      let budgetActionHtml = '';
      
      // Check if original travel had budget > 0 (meaning loan was borrowed)
      let reqDetails = null;
      if (r.travelRequestDetails) {
        try {
          reqDetails = JSON.parse(r.travelRequestDetails);
        } catch(e) {}
      }
      
      const hasOriginalLoan = parseFloat(r.budget) > 0 || (reqDetails && reqDetails.hasLoan);
      
      if (hasOriginalLoan) {
        const originalBudget = parseFloat(r.budget) || (reqDetails && reqDetails.loan ? parseFloat(reqDetails.loan.loanAmount) : 0);
        const cl = clMap[r.reportId];
        
        if (!cl) {
          budgetActionHtml = `
            <div style="margin-top:6px;">
              <button type="button" class="btn btn-primary btn-xs" onclick="openClearanceModal('${r.reportId}', '${r.travelId}', ${originalBudget})" style="background:#0d9488; border-color:#0d9488; display:inline-flex; align-items:center; gap:4px; padding:3px 8px;">💰 เคลียร์เงินยืม</button>
            </div>
          `;
        } else if (cl.status === 'รอการตรวจสอบ') {
          if (currentUser.role === 'admin') {
            budgetActionHtml = `
              <div style="margin-top:6px; display:flex; flex-direction:column; gap:4px; align-items:center;">
                <span class="badge" style="background:#f59e0b; color:white; font-size:10px; padding:2px 6px; border-radius:4px;">⏳ รอตรวจเคลียร์เงิน</span>
                <div style="display:flex; gap:4px;">
                  <button type="button" class="btn btn-primary btn-xs" onclick="approveClearance('${cl.clearanceId}', 'อนุมัติแล้ว')" style="background:#10b981; border-color:#10b981; padding:2px 4px; font-size:10px;">อนุมัติ</button>
                  <button type="button" class="btn btn-danger btn-xs" onclick="approveClearance('${cl.clearanceId}', 'ปฏิเสธ')" style="background:#ef4444; border-color:#ef4444; color:white; padding:2px 4px; font-size:10px;">ปฏิเสธ</button>
                </div>
                <button type="button" class="btn btn-outline btn-xs" onclick="printClearance('${r.reportId}')" style="padding:2px 4px; font-size:10px;">🖨️ ใบเคลียร์เงิน</button>
              </div>
            `;
          } else {
            budgetActionHtml = `
              <div style="margin-top:6px; display:flex; flex-direction:column; gap:4px; align-items:center;">
                <span class="badge" style="background:#f59e0b; color:white; font-size:10px; padding:2px 6px; border-radius:4px;">⏳ รอตรวจเคลียร์เงิน</span>
                <button type="button" class="btn btn-outline btn-xs" onclick="printClearance('${r.reportId}')" style="padding:3px 6px; font-size:10px;">🖨️ ใบเคลียร์เงิน</button>
              </div>
            `;
          }
        } else if (cl.status === 'อนุมัติแล้ว') {
          const adminReturnBtn = currentUser.role === 'admin'
            ? `<button type="button" class="btn btn-warning btn-xs" onclick="approveClearance('${cl.clearanceId}', 'ส่งกลับแก้ไข')" style="background:#fef3c7; color:#d97706; border-color:#fde68a; padding:3px 6px; font-size:10px; font-weight:600;">↩️ ส่งกลับแก้ไข</button>`
            : '';
          budgetActionHtml = `
            <div style="margin-top:6px; display:flex; flex-direction:column; gap:4px; align-items:center;">
              <span class="badge" style="background:#10b981; color:white; font-size:10px; padding:2px 6px; border-radius:4px;">✅ เคลียร์เงินสำเร็จ</span>
              <div style="display:flex; gap:4px; flex-wrap:wrap; justify-content:center;">
                <button type="button" class="btn btn-outline btn-xs" onclick="printClearance('${r.reportId}')" style="padding:3px 6px; font-size:10px;">🖨️ ใบเคลียร์เงิน</button>
                ${adminReturnBtn}
              </div>
            </div>
          `;
        } else if (cl.status === 'ส่งกลับแก้ไข') {
          budgetActionHtml = `
            <div style="margin-top:6px; display:flex; flex-direction:column; gap:4px; align-items:center;">
              <span class="badge" style="background:#f59e0b; color:white; font-size:10px; padding:2px 6px; border-radius:4px;">✏️ รอแก้ไขเคลียร์เงิน</span>
              <div style="display:flex; gap:4px; flex-wrap:wrap; justify-content:center;">
                <button type="button" class="btn btn-primary btn-xs" onclick="openClearanceModal('${r.reportId}', '${r.travelId}', ${originalBudget})" style="background:#0d9488; border-color:#0d9488; display:inline-flex; align-items:center; gap:4px; padding:3px 8px;">💰 เคลียร์เงินยืม</button>
                <button type="button" class="btn btn-outline btn-xs" onclick="printClearance('${r.reportId}')" style="padding:3px 6px; font-size:10px;">🖨️ ใบเคลียร์เงิน</button>
              </div>
            </div>
          `;
        } else if (cl.status === 'ปฏิเสธ') {
          budgetActionHtml = `
            <div style="margin-top:6px; display:flex; flex-direction:column; gap:4px; align-items:center;">
              <span class="badge" style="background:#ef4444; color:white; font-size:10px; padding:2px 6px; border-radius:4px;">❌ ปฏิเสธการเคลียร์</span>
              <button type="button" class="btn btn-primary btn-xs" onclick="openClearanceModal('${r.reportId}', '${r.travelId}', ${originalBudget})" style="background:#0d9488; border-color:#0d9488; display:inline-flex; align-items:center; gap:4px; padding:3px 8px;">💰 เคลียร์ใหม่</button>
            </div>
          `;
        }
      }

      tbody.innerHTML += `
        <tr>
          <td>
            <div style="font-weight:600; color:var(--neutral-800);">${r.subject}</div>
            <div style="font-size:11px; color:var(--neutral-500);">📍 ${r.destination} (${formatDate(r.startDate)} - ${formatDate(r.endDate)})</div>
            ${currentUser.role === 'admin' ? `<div style="font-size:11px; color:#0369a1; font-weight:500;">ผู้เขียน: ${r.fullName}</div>` : ''}
          </td>
          <td>
            <div style="font-weight:600; color:var(--neutral-700);">${r.organizer || '-'}</div>
          </td>
          <td style="text-align:right; font-weight:600; color:#0f766e;">
            ${parseFloat(r.budget).toLocaleString('en-US', { minimumFractionDigits: 2 })}
          </td>
          <td>
            <div style="font-size:11px; color:var(--neutral-500);">${formatDate(r.createdAt)}</div>
          </td>
          <td style="text-align:center;">
            <div style="display:flex; flex-direction:column; align-items:center; gap:4px;">
              <button type="button" class="btn btn-outline btn-xs" onclick="printTravelReport('${r.reportId}')" style="display:inline-flex; align-items:center; gap:4px; padding:4px 8px;">🖨️ พิมพ์รายงาน</button>
              ${budgetActionHtml}
            </div>
          </td>
        </tr>
      `;
    });
  } catch (err) {
    console.error('Error loading travel reports:', err);
  }
}

window.printTravelReport = (reportId) => {
  window.open(`print_report_template.html?v=44.0&reportId=${reportId}`, '_blank');
};

window.printTravelRequest = (travelId) => {
  window.open(`print_travel_template.html?v=50.0&travelId=${travelId}`, '_blank');
};


async function handleTravelReportSubmit(e) {
  e.preventDefault();
  const travelId = document.getElementById('report-travel-select').value;
  const organizer = document.getElementById('report-organizer').value;
  const budget = parseFloat(document.getElementById('report-budget').value) || 0;
  
  const content8_1 = document.getElementById('report-content-8-1').value;
  const content8_2 = document.getElementById('report-content-8-2').value;
  const content8_3 = document.getElementById('report-content-8-3').value;
  const content8_4 = document.getElementById('report-content-8-4').value;
  
  const obstacles = document.getElementById('report-obstacles').value;
  
  const suggestion10_1 = document.getElementById('report-suggestion-10-1').value;
  const suggestion10_2 = document.getElementById('report-suggestion-10-2').value;
  const suggestion10_3 = document.getElementById('report-suggestion-10-3').value;
  
  if (!travelId) {
    Swal.fire('ข้อผิดพลาด', 'กรุณาเลือกรายการที่ไปราชการ', 'error');
    return;
  }
  
  const details = {
    content8_1,
    content8_2,
    content8_3,
    content8_4,
    obstacles,
    suggestion10_1,
    suggestion10_2,
    suggestion10_3,
    photos: reportUploadedPhotos
  };
  
  showLoading('กำลังบันทึกรายงาน...');
  try {
    const res = await fetch(`${API_BASE_URL}/api/travel-report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        travelId,
        userId: currentUser.userId,
        fullName: currentUser.fullName,
        reportDetail: content8_1,
        benefits: suggestion10_1,
        organizer,
        budget,
        details: JSON.stringify(details)
      })
    });
    
    const data = await res.json();
    if (data.success) {
      Swal.fire('สำเร็จ', 'ส่งรายงานผลไปราชการเรียบร้อยแล้ว', 'success');
      initTravelReportPage();
    } else {
      showError(data.message);
    }
  } catch (err) {
    showError('เกิดข้อผิดพลาด: ' + err.message);
  }
}

// ==========================================
// --- Training Record Controllers ---
// ==========================================

async function initTrainingPage() {
  if (!currentUser) return;
  document.getElementById('training-form').reset();
  await loadTrainingHistory();
}

async function loadTrainingHistory() {
  try {
    const url = currentUser.role === 'admin'
      ? `${API_BASE_URL}/api/training`
      : `${API_BASE_URL}/api/training?userId=${currentUser.userId}`;
      
    const res = await fetch(url);
    const trainings = await res.json();
    
    const tbody = document.getElementById('training-table-body');
    if (!tbody) return;
    tbody.innerHTML = '';
    
    let totalHours = 0;
    
    if (trainings.length === 0) {
      tbody.innerHTML = `<tr><td colspan="3" class="text-center" style="padding:16px; color:var(--neutral-400);">ไม่มีประวัติการบันทึกอบรม</td></tr>`;
      const hrsEl = document.getElementById('training-total-hours');
      if (hrsEl) hrsEl.textContent = `ชั่วโมงสะสม: 0 ชม.`;
      return;
    }
    
    trainings.forEach(t => {
      const hrs = parseFloat(t.hours) || 0;
      totalHours += hrs;
      
      tbody.innerHTML += `
        <tr>
          <td>
            <div style="font-weight:600; color:var(--neutral-800);">${t.courseName}</div>
            <div style="font-size:11px; color:var(--neutral-500);">🏢 จัดโดย: ${t.organizer} | 📍 ${t.location}</div>
            ${currentUser.role === 'admin' ? `<div style="font-size:11px; color:#4f46e5; font-weight:500;">ผู้บันทึก: ${t.fullName}</div>` : ''}
          </td>
          <td>
            <div style="font-size:12px; font-weight:500;">${formatDate(t.startDate)}</div>
            <div style="font-size:11px; color:var(--neutral-500);">ถึง ${formatDate(t.endDate)}</div>
          </td>
          <td style="text-align:center; font-weight:bold; color:#4f46e5;">${hrs} ชม.</td>
        </tr>
      `;
    });
    
    const hrsEl = document.getElementById('training-total-hours');
    if (hrsEl) hrsEl.textContent = `ชั่วโมงสะสม: ${totalHours} ชม.`;
  } catch (err) {
    console.error('Error loading training history:', err);
  }
}

async function handleTrainingSubmit(e) {
  e.preventDefault();
  const courseName = document.getElementById('training-course').value;
  const organizer = document.getElementById('training-organizer').value;
  const startDate = document.getElementById('training-start-date').value;
  const endDate = document.getElementById('training-end-date').value;
  const location = document.getElementById('training-location').value;
  const hours = parseFloat(document.getElementById('training-hours').value);
  
  if (hours <= 0) {
    Swal.fire('ข้อผิดพลาด', 'ชั่วโมงอบรมต้องมากกว่า 0', 'error');
    return;
  }
  
  showLoading('กำลังบันทึกประวัติการอบรม...');
  try {
    const res = await fetch(`${API_BASE_URL}/api/training`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: currentUser.userId,
        fullName: currentUser.fullName,
        courseName,
        organizer,
        startDate,
        endDate,
        hours,
        location
      })
    });
    
    const data = await res.json();
    if (data.success) {
      Swal.fire('สำเร็จ', 'บันทึกประวัติการอบรมเรียบร้อยแล้ว', 'success');
      initTrainingPage();
    } else {
      showError(data.message);
    }
  } catch (err) {
    showError('เกิดข้อผิดพลาด: ' + err.message);
  }
}

// ==========================================
// --- Activity Board Controllers ---
// ==========================================

async function initActivityPage() {
  if (!currentUser) return;
  
  const adminCard = document.getElementById('activity-admin-card');
  const userCard = document.getElementById('activity-user-card');
  
  if (adminCard && userCard) {
    if (currentUser.role === 'admin') {
      adminCard.style.display = 'block';
      userCard.style.display = 'none';
      const f = document.getElementById('activity-create-form');
      if (f) f.reset();
    } else {
      adminCard.style.display = 'none';
      userCard.style.display = 'block';
    }
  }
  
  await loadActivitiesBoard();
}

async function loadActivitiesBoard() {
  try {
    const res = await fetch(`${API_BASE_URL}/api/activities?userId=${currentUser.userId}`);
    const acts = await res.json();
    
    const board = document.getElementById('activities-board-container');
    if (!board) return;
    board.innerHTML = '';
    
    if (acts.length === 0) {
      board.innerHTML = `<div style="text-align:center; padding:32px; color:var(--neutral-400);">ยังไม่มีประกาศกิจกรรมใด ๆ ในระบบ</div>`;
      return;
    }
    
    acts.forEach(act => {
      let regButtonHtml = '';
      if (act.isRegistered) {
        regButtonHtml = `<span style="background:#e6f4ea; color:#137333; padding:6px 16px; border-radius:99px; font-size:0.85rem; font-weight:700; border:1px solid #137333;">✓ เข้าร่วมแล้ว</span>`;
      } else {
        regButtonHtml = `<button class="btn btn-primary btn-sm" onclick="registerActivity('${act.activityId}')" style="padding:6px 16px; font-size:0.85rem;">🙋 ยืนยันการเข้าร่วม</button>`;
      }
      
      let viewParticipantsHtml = `<button class="btn btn-outline btn-sm" onclick="viewParticipants('${act.activityId}', '${act.activityName}')" style="padding:6px 12px; font-size:0.8rem; border-radius:99px;">👥 ดูผู้เข้าร่วม</button>`;
      
      board.innerHTML += `
        <div class="glass-card" style="border-left: 6px solid #0d9488; padding:16px 20px; display:flex; flex-direction:column; gap:12px; transition: var(--transition); border-top:none; border-right:none; border-bottom:none; margin-bottom:12px;">
          <div style="display:flex; justify-content:space-between; align-items:start; flex-wrap:wrap; gap:8px;">
            <div>
              <h4 style="font-size:1.05rem; font-weight:700; color:var(--neutral-800); margin:0;">${act.activityName}</h4>
              <p style="font-size:0.85rem; color:var(--neutral-500); margin:4px 0 0 0;">📅 ${formatDate(act.activityDate)} | 📍 ${act.location}</p>
            </div>
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              ${regButtonHtml}
              ${viewParticipantsHtml}
            </div>
          </div>
        </div>
      `;
    });
  } catch (err) {
    console.error('Error loading activities board:', err);
  }
}

async function registerActivity(activityId) {
  showLoading('กำลังดำเนินการ...');
  try {
    const res = await fetch(`${API_BASE_URL}/api/activities/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        activityId,
        userId: currentUser.userId,
        fullName: currentUser.fullName,
        position: currentUser.position
      })
    });
    
    const data = await res.json();
    if (data.success) {
      Swal.fire('สำเร็จ', 'ยืนยันการเข้าร่วมกิจกรรมวิทยาลัยเรียบร้อยแล้ว', 'success');
      loadActivitiesBoard();
    } else {
      showError(data.message);
    }
  } catch (err) {
    showError('เกิดข้อผิดพลาด: ' + err.message);
  }
}

async function viewParticipants(activityId, activityName) {
  showLoading('กำลังดึงรายชื่อผู้เข้าร่วม...');
  try {
    const res = await fetch(`${API_BASE_URL}/api/activities/participants/${activityId}`);
    const participants = await res.json();
    
    const titleEl = document.getElementById('participants-modal-title');
    const tbody = document.getElementById('participants-table-body');
    
    if (titleEl) titleEl.textContent = `ผู้ร่วมงาน: ${activityName}`;
    if (tbody) {
      tbody.innerHTML = '';
      if (participants.length === 0) {
        tbody.innerHTML = `<tr><td colspan="3" class="text-center" style="padding:16px; color:var(--neutral-400);">ยังไม่มีผู้ลงชื่อเข้าร่วม</td></tr>`;
      } else {
        participants.forEach(p => {
          tbody.innerHTML += `
            <tr>
              <td style="font-weight:500;">${p.fullName}</td>
              <td>${p.position}</td>
              <td style="font-size:11px; color:var(--neutral-500);">${formatDate(p.registeredAt, true)}</td>
            </tr>
          `;
        });
      }
    }
    
    const modal = document.getElementById('modal-participants');
    if (modal) modal.classList.remove('hidden');
    Swal.close();
  } catch (err) {
    showError('เกิดข้อผิดพลาด: ' + err.message);
  }
}

async function handleActivityCreate(e) {
  e.preventDefault();
  const activityName = document.getElementById('act-name').value;
  const activityDate = document.getElementById('act-date').value;
  const location = document.getElementById('act-location').value;
  
  showLoading('กำลังสร้างกิจกรรม...');
  try {
    const res = await fetch(`${API_BASE_URL}/api/activities`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ activityName, activityDate, location })
    });
    
    const data = await res.json();
    if (data.success) {
      Swal.fire('สำเร็จ', 'ประกาศกิจกรรมใหม่เรียบร้อยแล้ว', 'success');
      initActivityPage();
    } else {
      showError(data.message);
    }
  } catch (err) {
    showError('เกิดข้อผิดพลาด: ' + err.message);
  }
}

// --- Fiscal Year & Admin Settings Management ---

function populateDashboardFiscalYearDropdown() {
  const select = document.getElementById('dashboard-fiscal-year-select');
  if (!select) return;

  const currentVal = select.value;
  select.innerHTML = '';

  let years = [];
  if (settings && settings.fiscal_years) {
    years = settings.fiscal_years.split(',').map(y => y.trim()).filter(Boolean);
  }

  const today = new Date();
  const tYear = today.getFullYear();
  const tMonth = today.getMonth() + 1;
  let currentFY = tYear + 543;
  if (tMonth >= 10) {
    currentFY += 1;
  }
  const currentFYStr = String(currentFY);

  if (years.length === 0) {
    years = [currentFYStr, String(currentFY - 1), String(currentFY - 2)];
  } else if (!years.includes(currentFYStr)) {
    years.unshift(currentFYStr);
  }

  years.sort((a, b) => parseInt(b) - parseInt(a));

  years.forEach(yr => {
    const opt = document.createElement('option');
    opt.value = yr;
    opt.textContent = `ปีงบประมาณ ${yr}`;
    select.appendChild(opt);
  });

  if (currentVal && years.includes(currentVal)) {
    select.value = currentVal;
  } else if (settings && settings.default_fiscal_year && years.includes(settings.default_fiscal_year)) {
    select.value = settings.default_fiscal_year;
  } else {
    select.value = years[0];
  }
}

function populateHistoryFiscalYearDropdown() {
  const select = document.getElementById('history-fiscal-year-select');
  if (!select) return;

  const currentVal = select.value;
  select.innerHTML = '';

  let years = [];
  if (settings && settings.fiscal_years) {
    years = settings.fiscal_years.split(',').map(y => y.trim()).filter(Boolean);
  }

  const today = new Date();
  const tYear = today.getFullYear();
  const tMonth = today.getMonth() + 1;
  let currentFY = tYear + 543;
  if (tMonth >= 10) {
    currentFY += 1;
  }
  const currentFYStr = String(currentFY);

  if (years.length === 0) {
    years = [currentFYStr, String(currentFY - 1), String(currentFY - 2)];
  } else if (!years.includes(currentFYStr)) {
    years.unshift(currentFYStr);
  }

  years.sort((a, b) => parseInt(b) - parseInt(a));

  years.forEach(yr => {
    const opt = document.createElement('option');
    opt.value = yr;
    opt.textContent = `ปีงบประมาณ ${yr}`;
    select.appendChild(opt);
  });

  if (currentVal && years.includes(currentVal)) {
    select.value = currentVal;
  } else if (settings && settings.default_fiscal_year && years.includes(settings.default_fiscal_year)) {
    select.value = settings.default_fiscal_year;
  } else {
    select.value = years[0];
  }
}

const DEFAULT_EXECUTIVE_SIGNERS = {
  director: 'นายกเชษฐ์ กิ่งชนะ',
  director_acting: false,
  director_title: 'ผู้อำนวยการวิทยาลัยสารพัดช่างน่าน',
  deputy_academic: 'นายนิพนธ์ ร่องพืช',
  deputy_academic_acting: false,
  deputy_academic_title: 'รองผู้อำนวยการฝ่ายวิชาการ',
  deputy_student: 'นายวิทยา ปันโน',
  deputy_student_acting: false,
  deputy_student_title: 'รองผู้อำนวยการฝ่ายพัฒนากิจการนักเรียน นักศึกษา',
  deputy_strategy: 'นายนิพนธ์ ร่องพืช',
  deputy_strategy_acting: false,
  deputy_strategy_title: 'รองผู้อำนวยการฝ่ายยุทธศาสตร์และแผนงาน',
  deputy_resources: 'นายจักรพงศ์ พรหมสกุลปัญญา',
  deputy_resources_acting: false,
  deputy_resources_title: 'รองผู้อำนวยการฝ่ายบริหารทรัพยากร'
};

const EXEC_ROLE_KEYS = ['director', 'deputy_academic', 'deputy_student', 'deputy_strategy', 'deputy_resources'];

function getExecutiveSigners() {
  let parsed = {};
  if (settings && settings.executive_signers) {
    try {
      parsed = typeof settings.executive_signers === 'string'
        ? JSON.parse(settings.executive_signers)
        : settings.executive_signers;
    } catch (_) { parsed = {}; }
  }
  const out = {
    effective_date: (parsed && parsed.effective_date) || DEFAULT_EXECUTIVE_SIGNERS.effective_date
  };
  EXEC_ROLE_KEYS.forEach(k => {
    out[k] = (parsed && parsed[k]) || DEFAULT_EXECUTIVE_SIGNERS[k];
    out[k + '_acting'] = Boolean(parsed && parsed[k + '_acting']);
    out[k + '_title'] = (parsed && parsed[k + '_title']) || DEFAULT_EXECUTIVE_SIGNERS[k + '_title'];
  });
  return out;
}

window.onToggleExecutiveActing = (roleKey) => {
  const idPrefix = 'setting-exec-' + roleKey.replace(/_/g, '-');
  const chk = document.getElementById(idPrefix + '-acting');
  const titleInp = document.getElementById(idPrefix + '-title');
  if (!chk || !titleInp) return;
  const baseTitle = DEFAULT_EXECUTIVE_SIGNERS[roleKey + '_title'] || '';
  const cur = titleInp.value.trim();
  if (chk.checked) {
    if (!cur || cur === baseTitle) {
      titleInp.value = 'รักษาการในตำแหน่ง' + baseTitle;
    } else if (!cur.startsWith('รักษาการ') && !cur.startsWith('รักษาราชการ')) {
      titleInp.value = 'รักษาการในตำแหน่ง' + cur;
    }
  } else {
    if (cur.startsWith('รักษาการในตำแหน่ง')) {
      titleInp.value = cur.replace(/^รักษาการในตำแหน่ง/, '') || baseTitle;
    } else if (!cur) {
      titleInp.value = baseTitle;
    }
  }
};

function collectExecutiveSignersInputs() {
  const def = getExecutiveSigners();
  const out = {
    effective_date: document.getElementById('setting-exec-effective-date')?.value || def.effective_date || '2026-12-01'
  };
  EXEC_ROLE_KEYS.forEach(k => {
    const idPrefix = 'setting-exec-' + k.replace(/_/g, '-');
    out[k] = document.getElementById(idPrefix)?.value?.trim() || def[k];
    out[k + '_acting'] = Boolean(document.getElementById(idPrefix + '-acting')?.checked);
    out[k + '_title'] = document.getElementById(idPrefix + '-title')?.value?.trim() || DEFAULT_EXECUTIVE_SIGNERS[k + '_title'];
  });
  return out;
}

function loadAdminSettingsPage() {
  renderFiscalYearsList();

  const execSigners = getExecutiveSigners();
  const effDateInp = document.getElementById('setting-exec-effective-date');
  if (effDateInp) effDateInp.value = execSigners.effective_date || '2026-12-01';
  EXEC_ROLE_KEYS.forEach(k => {
    const idPrefix = 'setting-exec-' + k.replace(/_/g, '-');
    const nameInp = document.getElementById(idPrefix);
    const actChk = document.getElementById(idPrefix + '-acting');
    const titleInp = document.getElementById(idPrefix + '-title');
    if (nameInp) nameInp.value = execSigners[k];
    if (actChk) actChk.checked = !!execSigners[k + '_acting'];
    if (titleInp) titleInp.value = execSigners[k + '_title'];
  });

  const select = document.getElementById('setting-default-fiscal-year');
  if (select) {
    select.innerHTML = '';
    let years = [];
    if (settings && settings.fiscal_years) {
      years = settings.fiscal_years.split(',').map(y => y.trim()).filter(Boolean);
    }
    years.sort((a, b) => parseInt(b) - parseInt(a));
    
    years.forEach(yr => {
      const opt = document.createElement('option');
      opt.value = yr;
      opt.textContent = `ปีงบประมาณ ${yr}`;
      select.appendChild(opt);
    });

    if (settings && settings.default_fiscal_year) {
      select.value = settings.default_fiscal_year;
    }
  }
}

function renderFiscalYearsList() {
  const tbody = document.getElementById('fiscal-years-list-body');
  if (!tbody) return;

  tbody.innerHTML = '';
  let years = [];
  if (settings && settings.fiscal_years) {
    years = settings.fiscal_years.split(',').map(y => y.trim()).filter(Boolean);
  }
  years.sort((a, b) => parseInt(b) - parseInt(a));

  if (years.length === 0) {
    tbody.innerHTML = `<tr><td colspan="2" class="text-center" style="color:var(--neutral-400); padding:16px;">ไม่มีข้อมูลปีงบประมาณ กรุณาเพิ่มปีงบประมาณ</td></tr>`;
    return;
  }

  years.forEach(yr => {
    tbody.innerHTML += `
      <tr>
        <td style="font-weight: 600; padding: 12px 16px;">ปีงบประมาณ ${yr}</td>
        <td style="text-align: center; padding: 12px 16px;">
          <button class="btn btn-outline" style="border-color: #ef4444; color: #ef4444; padding: 4px 8px; font-size: 0.8rem; margin: 0;" onclick="removeFiscalYearSetting('${yr}')">ลบ</button>
        </td>
      </tr>
    `;
  });
}

async function addFiscalYearSetting() {
  const input = document.getElementById('setting-new-fiscal-year');
  if (!input) return;

  const value = input.value.trim();
  if (!value) {
    Swal.fire({ icon: 'warning', title: 'กรุณากรอกปีงบประมาณ', text: 'ตัวอย่างเช่น 2570' });
    return;
  }

  const yr = parseInt(value);
  if (isNaN(yr) || yr < 2500 || yr > 3000) {
    Swal.fire({ icon: 'error', title: 'ปีงบประมาณไม่ถูกต้อง', text: 'กรุณากรอกปี พ.ศ. ระหว่าง 2500 - 3000' });
    return;
  }

  let years = [];
  if (settings && settings.fiscal_years) {
    years = settings.fiscal_years.split(',').map(y => y.trim()).filter(Boolean);
  }

  if (years.includes(String(yr))) {
    Swal.fire({ icon: 'warning', title: 'มีปีงบประมาณนี้อยู่แล้ว' });
    return;
  }

  years.push(String(yr));
  if (!settings) settings = {};
  settings.fiscal_years = years.join(',');

  if (!settings.default_fiscal_year) {
    settings.default_fiscal_year = String(yr);
  }

  input.value = '';
  loadAdminSettingsPage();
}

function removeFiscalYearSetting(yr) {
  let years = [];
  if (settings && settings.fiscal_years) {
    years = settings.fiscal_years.split(',').map(y => y.trim()).filter(Boolean);
  }

  years = years.filter(y => y !== String(yr));
  if (!settings) settings = {};
  settings.fiscal_years = years.join(',');

  if (settings.default_fiscal_year === String(yr)) {
    settings.default_fiscal_year = years[0] || '';
  }

  loadAdminSettingsPage();
}

async function saveAdminSettings() {
  const select = document.getElementById('setting-default-fiscal-year');
  if (select && settings) {
    settings.default_fiscal_year = select.value;
  }

  showLoading('กำลังบันทึกการตั้งค่า...');
  try {
    const res = await fetch(`${API_BASE_URL}/api/settings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        fiscal_years: (settings && settings.fiscal_years) || '',
        default_fiscal_year: (settings && settings.default_fiscal_year) || '',
        executive_signers: JSON.stringify(collectExecutiveSignersInputs())
      })
    });
    const d = await res.json();
    Swal.close();

    if (d && d.success) {
      // Re-fetch settings
      const setRes = await fetch(`${API_BASE_URL}/api/settings`);
      settings = await setRes.json();

      Swal.fire({ icon: 'success', title: 'บันทึกสำเร็จ', text: d.message });
      
      const dbSelect = document.getElementById('dashboard-fiscal-year-select');
      if (dbSelect) {
        dbSelect.innerHTML = '';
      }
    } else {
      showError(d.message || 'บันทึกไม่สำเร็จ');
    }
  } catch (err) {
    showError('เกิดข้อผิดพลาด: ' + err.message);
  }
}

// Bind callbacks globally
window.populateDashboardFiscalYearDropdown = populateDashboardFiscalYearDropdown;
window.loadAdminSettingsPage = loadAdminSettingsPage;
window.renderFiscalYearsList = renderFiscalYearsList;
window.addFiscalYearSetting = addFiscalYearSetting;
window.removeFiscalYearSetting = removeFiscalYearSetting;
async function saveExecutiveSigners() {
  const payloadSigners = collectExecutiveSignersInputs();
  showLoading('กำลังบันทึกข้อมูลผู้ลงนามผู้บริหาร...');
  try {
    const res = await fetch(`${API_BASE_URL}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ executive_signers: JSON.stringify(payloadSigners) })
    });
    const d = await res.json();
    Swal.close();
    if (d && d.success) {
      const setRes = await fetch(`${API_BASE_URL}/api/settings`);
      if (setRes.ok) settings = await setRes.json();
      loadAdminSettingsPage();
      Swal.fire({ icon: 'success', title: 'บันทึกสำเร็จ', text: 'อัปเดตข้อมูลผู้ลงนามผู้บริหารสำหรับแบบฟอร์มสั่งพิมพ์ทุกระบบแล้ว' });
    } else {
      showError((d && d.message) || 'บันทึกไม่สำเร็จ');
    }
  } catch (err) {
    Swal.close();
    showError('เกิดข้อผิดพลาด: ' + err.message);
  }
}

window.saveAdminSettings = saveAdminSettings;
window.saveExecutiveSigners = saveExecutiveSigners;

// ============================================================
// ADMIN SETTINGS: TRAVEL ALLOWANCE & LODGING RATES BY POSITION
// ============================================================
async function loadTravelRatesSettingsPage() {
  try {
    const res = await fetch(`${API_BASE_URL}/api/settings`);
    if (res.ok) settings = await res.json();
  } catch (e) {}
  renderTravelRatesSettingsTable(getTravelExpenseRates());
}

function renderTravelRatesSettingsTable(ratesObj) {
  const tbody = document.getElementById('travel-rates-settings-body');
  if (!tbody) return;
  tbody.innerHTML = '';

  TRAVEL_POSITION_CATEGORIES.forEach(cat => {
    const r = ratesObj[cat.key] || DEFAULT_TRAVEL_EXPENSE_RATES[cat.key];
    const r23 = round2((r.allowanceRate * 2) / 3);
    const r13 = round2(r.allowanceRate / 3);
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td style="padding:14px 16px;">
        <div style="font-weight:700; color:#1e293b; font-size:0.95rem;">${escapeHtml(cat.label)}</div>
        <div style="font-size:0.78rem; color:#64748b; margin-top:2px;">${escapeHtml(cat.hint)}</div>
      </td>
      <td style="padding:12px 16px; text-align:center;">
        <input type="number" id="rate-allow-${cat.key}" class="form-input" value="${r.allowanceRate}" min="0" step="1"
          style="width:120px; text-align:center; font-weight:600; margin:0 auto;"
          oninput="onTravelRateSettingAllowanceInput('${cat.key}')">
        <div id="rate-allow-hint-${cat.key}" style="font-size:0.74rem; color:#64748b; margin-top:4px;">2/3 = ${fmtBahtShort(r23)}฿ | 1/3 = ${fmtBahtShort(r13)}฿</div>
      </td>
      <td style="padding:12px 16px; text-align:center;">
        <input type="number" id="rate-lump-${cat.key}" class="form-input" value="${r.lodgingLumpSum}" min="0" step="1"
          style="width:130px; text-align:center; font-weight:600; margin:0 auto;">
        <div style="font-size:0.74rem; color:#0f766e; margin-top:4px;">แบบเหมาจ่าย</div>
      </td>
      <td style="padding:12px 16px; text-align:center;">
        <input type="number" id="rate-actual-${cat.key}" class="form-input" value="${r.lodgingActualMax}" min="0" step="1"
          style="width:130px; text-align:center; font-weight:600; margin:0 auto;">
        <div style="font-size:0.74rem; color:#0369a1; margin-top:4px;">จ่ายตามจริง (ไม่เกิน)</div>
      </td>
    `;
    tbody.appendChild(tr);
  });
  const kmRateInp = document.getElementById('rate-personal-car-km');
  if (kmRateInp) kmRateInp.value = getPersonalCarRatePerKm();
}

window.onTravelRateSettingAllowanceInput = (catKey) => {
  const val = Math.max(0, parseFloat(document.getElementById(`rate-allow-${catKey}`)?.value) || 0);
  const hintEl = document.getElementById(`rate-allow-hint-${catKey}`);
  if (hintEl) {
    hintEl.textContent = `2/3 = ${fmtBahtShort((val * 2) / 3)}฿ | 1/3 = ${fmtBahtShort(val / 3)}฿`;
  }
};

window.resetDefaultTravelRates = async () => {
  const res = await Swal.fire({
    icon: 'question',
    title: 'คืนค่าเริ่มต้น?',
    text: 'ต้องการรีเซ็ตอัตราค่าเบี้ยเลี้ยง ค่าที่พัก และอัตรารถส่วนตัวกลับเป็นค่าเริ่มต้นหรือไม่ (กดบันทึกเพื่อยืนยันลงฐานข้อมูล)',
    showCancelButton: true,
    confirmButtonText: 'ยืนยัน',
    cancelButtonText: 'ยกเลิก'
  });
  if (res.isConfirmed) {
    renderTravelRatesSettingsTable(DEFAULT_TRAVEL_EXPENSE_RATES);
    const kmRateInp = document.getElementById('rate-personal-car-km');
    if (kmRateInp) kmRateInp.value = 4;
  }
};

window.saveTravelRatesSettings = async () => {
  const payload = {};
  for (const cat of TRAVEL_POSITION_CATEGORIES) {
    const allowVal = parseFloat(document.getElementById(`rate-allow-${cat.key}`)?.value);
    const lumpVal = parseFloat(document.getElementById(`rate-lump-${cat.key}`)?.value);
    const actualVal = parseFloat(document.getElementById(`rate-actual-${cat.key}`)?.value);
    if (isNaN(allowVal) || allowVal < 0 || isNaN(lumpVal) || lumpVal < 0 || isNaN(actualVal) || actualVal < 0) {
      Swal.fire({ icon: 'warning', title: 'ข้อมูลไม่ถูกต้อง', text: `กรุณาระบุตัวเลขที่ถูกต้อง (>= 0) สำหรับตำแหน่ง: ${cat.label}` });
      return;
    }
    payload[cat.key] = {
      label: cat.label,
      allowanceRate: allowVal,
      lodgingLumpSum: lumpVal,
      lodgingActualMax: actualVal
    };
  }
  const kmRateVal = parseFloat(document.getElementById('rate-personal-car-km')?.value);
  if (isNaN(kmRateVal) || kmRateVal < 0) {
    Swal.fire({ icon: 'warning', title: 'ข้อมูลไม่ถูกต้อง', text: 'กรุณาระบุอัตราค่าชดเชยรถยนต์ส่วนตัว (>= 0 บาท/กม.)' });
    return;
  }

  showLoading('กำลังบันทึกการตั้งค่าเบี้ยเลี้ยงและค่าที่พัก...');
  try {
    const res = await fetch(`${API_BASE_URL}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        travel_expense_rates: JSON.stringify(payload),
        personal_car_rate_per_km: String(kmRateVal)
      })
    });
    const d = await res.json();
    Swal.close();
    if (d && d.success) {
      if (!settings) settings = {};
      settings.travel_expense_rates = JSON.stringify(payload);
      settings.personal_car_rate_per_km = String(kmRateVal);
      Swal.fire({ icon: 'success', title: 'บันทึกสำเร็จ', text: 'บันทึกอัตราเบี้ยเลี้ยง ค่าที่พัก และอัตรารถส่วนตัวเรียบร้อยแล้ว' });
    } else {
      showError(d.message || 'บันทึกไม่สำเร็จ');
    }
  } catch (err) {
    Swal.close();
    showError('เกิดข้อผิดพลาด: ' + err.message);
  }
};

window.loadTravelRatesSettingsPage = loadTravelRatesSettingsPage;
window.approveTravel = approveTravel;
window.registerActivity = registerActivity;
window.viewParticipants = viewParticipants;


async function renderSpecialDaysList() {
  const tbody = document.getElementById('special-days-list-body');
  if (!tbody) return;

  try {
    const res = await fetch(`${API_BASE_URL}/api/special-days`);
    const list = await res.json();

    tbody.innerHTML = '';
    if (!Array.isArray(list) || list.length === 0) {
      tbody.innerHTML = `<tr><td colspan="4" class="text-center" style="color:var(--neutral-400); padding:16px;">ยังไม่มีข้อมูลวันทำงานชดเชยหรือวันหยุดพิเศษ</td></tr>`;
      return;
    }

    list.forEach(item => {
      const isWorkday = item.dayType === 'workday';
      const badge = isWorkday 
        ? `<span style="background:#ecfdf5; color:#047857; padding:4px 10px; border-radius:12px; font-size:0.8rem; font-weight:600;">🔨 วันทำงานชดเชย</span>`
        : `<span style="background:#fef2f2; color:#b91c1c; padding:4px 10px; border-radius:12px; font-size:0.8rem; font-weight:600;">🏖️ วันหยุดพิเศษ</span>`;

      tbody.innerHTML += `
        <tr>
          <td style="font-weight:600; padding:12px 16px;">${formatDateThai(item.dateKey)}</td>
          <td style="padding:12px 16px;">${badge}</td>
          <td style="padding:12px 16px; color:#334155;">${item.description}</td>
          <td style="text-align:center; padding:12px 16px;">
            <button class="btn btn-outline" style="border-color:#ef4444; color:#ef4444; padding:4px 8px; font-size:0.8rem; margin:0;" onclick="removeSpecialDaySetting('${item.dateKey}')">ลบ</button>
          </td>
        </tr>
      `;
    });
  } catch (err) {
    console.error('Error fetching special days:', err);
  }
}

async function addSpecialDaySetting() {
  const dateInput = document.getElementById('setting-special-date');
  const typeSelect = document.getElementById('setting-special-type');
  const descInput = document.getElementById('setting-special-desc');

  if (!dateInput || !typeSelect || !descInput) return;

  const dateKey = dateInput.value;
  const dayType = typeSelect.value;
  const description = descInput.value.trim();

  if (!dateKey || !description) {
    Swal.fire({ icon: 'warning', title: 'กรุณากรอกข้อมูลให้ครบถ้วน', text: 'ต้องระบุวันที่และรายละเอียด/หมายเหตุ' });
    return;
  }

  showLoading('กำลังบันทึกข้อมูล...');
  try {
    const res = await fetch(`${API_BASE_URL}/api/special-days`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dateKey, dayType, description })
    });
    const data = await res.json();
    Swal.close();

    if (data.success) {
      dateInput.value = '';
      descInput.value = '';
      renderSpecialDaysList();
      Swal.fire({ icon: 'success', title: 'บันทึกสำเร็จ', timer: 1500, showConfirmButton: false });
    } else {
      showError(data.message);
    }
  } catch (err) {
    showError('เกิดข้อผิดพลาดในการเชื่อมต่อ: ' + err.message);
  }
}

async function removeSpecialDaySetting(dateKey) {
  const confirm = await Swal.fire({
    title: 'ยืนยันการลบรายการ?',
    text: `ต้องการลบวันตั้งค่าพิเศษ ${formatDateThai(dateKey)} ใช่หรือไม่?`,
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'ใช่, ลบรายการ',
    cancelButtonText: 'ยกเลิก'
  });

  if (confirm.isConfirmed) {
    showLoading('กำลังลบรายการ...');
    try {
      const res = await fetch(`${API_BASE_URL}/api/special-days/${dateKey}`, { method: 'DELETE' });
      const data = await res.json();
      Swal.close();

      if (data.success) {
        renderSpecialDaysList();
        Swal.fire({ icon: 'success', title: 'ลบรายการสำเร็จ', timer: 1500, showConfirmButton: false });
      } else {
        showError(data.message);
      }
    } catch (err) {
      showError('เกิดข้อผิดพลาดในการเชื่อมต่อ: ' + err.message);
    }
  }
}

window.renderSpecialDaysList = renderSpecialDaysList;
window.addSpecialDaySetting = addSpecialDaySetting;
window.removeSpecialDaySetting = removeSpecialDaySetting;



// Clear attendance records for a specific date
window.clearAttendanceForDate = async function(dateStr) {
  const confirm = await Swal.fire({
    title: 'ยืนยันการนำข้อมูลออก?',
    text: `ต้องการนำข้อมูลการเช็คชื่อวันที่ ${formatDateThai(dateStr)} ออกจากระบบใช่หรือไม่?`,
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'ใช่, นำข้อมูลออก',
    cancelButtonText: 'ยกเลิก',
    confirmButtonColor: '#ef4444'
  });

  if (!confirm.isConfirmed) return;

  showLoading('กำลังนำข้อมูลการเช็คชื่อออก...');
  try {
    const fetchFunc = window.originalFetch || window.fetch;
    const res = await fetchFunc(`${API_BASE_URL}/api/attendance?date=${dateStr}`, {
      method: 'DELETE'
    });
    const data = await res.json();
    Swal.close();

    if (data.success) {
      await Swal.fire({ icon: 'success', title: 'นำข้อมูลออกสำเร็จ', text: data.message, timer: 1800 });
      loadAttendanceData();
      if (typeof loadAttendanceSummaryReport === 'function') {
        loadAttendanceSummaryReport();
      }
    } else {
      showError(data.message || 'ไม่สามารถนำข้อมูลออกได้');
    }
  } catch (err) {
    Swal.close();
    showError('เกิดข้อผิดพลาด: ' + err.message);
  }
};

let currentModalSpecialDaysList = [];

window.openSpecialDaysModal = function() {
  const modal = document.getElementById('modal-special-days');
  if (!modal) return;
  modal.style.display = 'flex';
  modal.classList.remove('hidden');

  const curAttDate = document.getElementById('attendance-date');
  const modalDate = document.getElementById('modal-special-date');
  if (modalDate && curAttDate && curAttDate.value) {
    modalDate.value = curAttDate.value;
  }
  loadModalSpecialDaysList();
};

window.closeSpecialDaysModal = function() {
  const modal = document.getElementById('modal-special-days');
  if (modal) {
    modal.style.display = 'none';
    modal.classList.add('hidden');
  }
};

window.onSpecialTypeChange = function(type) {
  const lbl = document.getElementById('lbl-clear-attendance-opt');
  if (lbl) {
    lbl.style.display = type === 'holiday' ? 'flex' : 'none';
  }
};

window.loadModalSpecialDaysList = async function() {
  const tbody = document.getElementById('modal-special-days-body');
  if (!tbody) return;
  tbody.innerHTML = '<tr><td colspan="4" class="text-center" style="padding:16px;">กำลังโหลดข้อมูล...</td></tr>';

  try {
    const fetchFunc = window.originalFetch || window.fetch;
    const res = await fetchFunc(`${API_BASE_URL}/api/special-days`);
    const list = await res.json();
    currentModalSpecialDaysList = Array.isArray(list) ? list : [];
    renderModalSpecialDaysTable(currentModalSpecialDaysList);
  } catch (err) {
    tbody.innerHTML = '<tr><td colspan="4" class="text-center" style="color:#ef4444; padding:16px;">โหลดข้อมูลไม่สำเร็จ</td></tr>';
  }
};

function renderModalSpecialDaysTable(list) {
  const tbody = document.getElementById('modal-special-days-body');
  if (!tbody) return;
  tbody.innerHTML = '';

  if (!list || list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="4" class="text-center" style="padding:20px; color:var(--neutral-400);">ไม่พบรายการวันหยุดหรือวันชดเชย</td></tr>';
    return;
  }

  list.forEach(item => {
    const isWorkday = item.dayType === 'workday';
    const badge = isWorkday
      ? '<span style="background:#fef3c7; color:#92400e; padding:4px 10px; border-radius:12px; font-size:0.8rem; font-weight:600;">🔨 ทำงานชดเชย</span>'
      : '<span style="background:#eff6ff; color:#1e40af; padding:4px 10px; border-radius:12px; font-size:0.8rem; font-weight:600;">🏖️ วันหยุด</span>';

    tbody.innerHTML += `
      <tr>
        <td style="font-weight:600; padding:10px 14px;">${formatDateThai(item.dateKey)}</td>
        <td style="padding:10px 14px;">${badge}</td>
        <td style="padding:10px 14px; color:#334155;">${item.description || '-'}</td>
        <td style="text-align:center; padding:10px 14px;">
          <button type="button" class="btn btn-outline btn-sm" style="border-color:#ef4444; color:#ef4444; padding:3px 8px; font-size:0.75rem;" onclick="removeModalSpecialDay('${item.dateKey}')">ลบ</button>
        </td>
      </tr>
    `;
  });
}

window.filterModalSpecialDaysTable = function() {
  const searchInput = document.getElementById('modal-special-search');
  const q = searchInput ? searchInput.value.trim().toLowerCase() : '';
  if (!q) {
    renderModalSpecialDaysTable(currentModalSpecialDaysList);
    return;
  }

  const filtered = currentModalSpecialDaysList.filter(item => {
    const thaiD = formatDateThai(item.dateKey).toLowerCase();
    const desc = (item.description || '').toLowerCase();
    const dt = (item.dayType || '').toLowerCase();
    return thaiD.includes(q) || desc.includes(q) || dt.includes(q);
  });
  renderModalSpecialDaysTable(filtered);
};

window.submitModalSpecialDay = async function() {
  const dateInput = document.getElementById('modal-special-date');
  const typeSelect = document.getElementById('modal-special-type');
  const descInput = document.getElementById('modal-special-desc');
  const clearChk = document.getElementById('modal-special-clear-attendance');

  if (!dateInput || !typeSelect || !descInput) return;

  const dateKey = dateInput.value;
  const dayType = typeSelect.value;
  const description = descInput.value.trim();
  const clearAttendance = clearChk ? clearChk.checked : false;

  if (!dateKey || !description) {
    Swal.fire({ icon: 'warning', title: 'กรุณากรอกข้อมูลให้ครบถ้วน', text: 'ต้องระบุวันที่และรายละเอียดวันหยุด/วันชดเชย' });
    return;
  }

  showLoading('กำลังบันทึกข้อมูล...');
  try {
    const fetchFunc = window.originalFetch || window.fetch;
    const res = await fetchFunc(`${API_BASE_URL}/api/special-days`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dateKey, dayType, description, clearAttendance })
    });
    const data = await res.json();
    Swal.close();

    if (data.success) {
      descInput.value = '';
      await Swal.fire({ icon: 'success', title: 'บันทึกสำเร็จ', text: data.message, timer: 1500, showConfirmButton: false });
      loadModalSpecialDaysList();
      renderSpecialDaysList();
      loadAttendanceData();
      if (typeof loadAttendanceSummaryReport === 'function') {
        loadAttendanceSummaryReport();
      }
    } else {
      showError(data.message || 'บันทึกไม่สำเร็จ');
    }
  } catch (err) {
    Swal.close();
    showError('เกิดข้อผิดพลาด: ' + err.message);
  }
};

window.removeModalSpecialDay = async function(dateKey) {
  const confirm = await Swal.fire({
    title: 'ยืนยันการลบรายการ?',
    text: `ต้องการลบรายการวันที่ ${formatDateThai(dateKey)} ใช่หรือไม่?`,
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'ใช่, ลบรายการ',
    cancelButtonText: 'ยกเลิก',
    confirmButtonColor: '#ef4444'
  });

  if (!confirm.isConfirmed) return;

  showLoading('กำลังลบรายการ...');
  try {
    const fetchFunc = window.originalFetch || window.fetch;
    const res = await fetchFunc(`${API_BASE_URL}/api/special-days/${dateKey}`, { method: 'DELETE' });
    const data = await res.json();
    Swal.close();

    if (data.success) {
      await Swal.fire({ icon: 'success', title: 'ลบรายการสำเร็จ', timer: 1200, showConfirmButton: false });
      loadModalSpecialDaysList();
      renderSpecialDaysList();
      loadAttendanceData();
      if (typeof loadAttendanceSummaryReport === 'function') {
        loadAttendanceSummaryReport();
      }
    } else {
      showError(data.message || 'ลบไม่สำเร็จ');
    }
  } catch (err) {
    Swal.close();
    showError('เกิดข้อผิดพลาด: ' + err.message);
  }
};



// Show details modal for unsubmitted sick leave
window.showUnsubmittedSickModal = function(fullName, datesStr, daysElapsed) {
  const datesArr = datesStr.split(', ').map(d => formatDateThai(d));
  const elapsedText = daysElapsed === 0 ? 'วันนี้' : `ผ่านมาแล้ว ${daysElapsed} วัน`;
  Swal.fire({
    title: '🚨 แจ้งเตือน: ยังไม่ยื่นใบลาป่วย',
    html: `
      <div style="text-align: left; font-size: 0.95rem; line-height: 1.6;">
        <div style="margin-bottom: 8px;"><strong>ชื่อบุคลากร:</strong> ${fullName}</div>
        <div style="margin-bottom: 8px; color: #dc2626;"><strong>สถานะ:</strong> เคยแจ้งลาป่วยในการเช็คชื่อ แต่ยังไม่พบเอกสารใบลาในระบบ</div>
        <div style="margin-bottom: 8px;"><strong>วันที่เคยแจ้งลาป่วย:</strong> ${datesArr.join(', ')}</div>
        <div style="margin-bottom: 12px; color: #b91c1c; font-weight: 600;"><strong>ระยะเวลา:</strong> ${elapsedText}</div>
        <div style="background: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; padding: 10px 14px; font-size: 0.88rem; color: #92400e;">
          💡 <strong>คำแนะนำสำหรับงานบุคลากร:</strong> โปรดติดตามให้ผู้ปฏิบัติงานยื่นคำขอลาป่วยย้อนหลังในระบบ เพื่อให้อนุมัติตามระเบียบราชการต่อไป
        </div>
      </div>
    `,
    icon: 'warning',
    confirmButtonText: 'รับทราบ',
    confirmButtonColor: '#dc2626'
  });
};

// Filter table to show only users with unsubmitted sick leave
window.filterUnsubmittedSickOnly = function() {
  document.querySelectorAll('.attendance-tabs .btn-tab').forEach(btn => {
    btn.style.background = 'white';
    btn.style.color = 'var(--neutral-700)';
    btn.style.borderColor = 'var(--neutral-300)';
    btn.classList.remove('active');
  });
  const tabBtn = document.getElementById('tab-filter-unsubmitted-sick');
  if (tabBtn) {
    tabBtn.style.background = '#be123c';
    tabBtn.style.color = 'white';
    tabBtn.style.borderColor = '#be123c';
    tabBtn.classList.add('active');
  }
  const filtered = (currentAttendanceData || []).filter(u => u.unsubmittedSickInfo && u.unsubmittedSickInfo.count > 0);
  renderAttendanceTable(filtered);
};


// Sync emails from npcjob system with alert on unmatched names
window.syncEmailsFromNpcJob = async () => {
  const confirmResult = await Swal.fire({
    title: 'ซิงค์อีเมลจากระบบ npcjob?',
    html: `
      <div style="text-align:left; font-size:0.9rem; color:#475569; line-height:1.6;">
        <p>ระบบจะทำการดึงข้อมูลอีเมลองค์กร (<code>@npc.ac.th</code>) จากฐานข้อมูลระบบ <b>npcjob</b>:</p>
        <ul style="margin:8px 0; padding-left:20px;">
          <li><b>รายชื่อและนามสกุลตรงกัน:</b> นำเข้าและอัปเดตอีเมลเข้าสู่ระบบการลาทันที ✅</li>
          <li><b>รายชื่อไม่ตรงกัน:</b> ระบบจะแจ้งเตือนและสรุปรายชื่อที่ไม่ตรงให้ทราบ ⚠️</li>
        </ul>
      </div>
    `,
    icon: 'question',
    showCancelButton: true,
    confirmButtonColor: '#0284c7',
    confirmButtonText: '🔄 เริ่มซิงค์ข้อมูล',
    cancelButtonText: 'ยกเลิก'
  });

  if (!confirmResult.isConfirmed) return;

  showLoading('กำลังตรวจสอบและซิงค์ข้อมูลอีเมลจากฐานข้อมูล npcjob...');
  try {
    const res = await fetch(`${API_BASE_URL}/api/users/sync-emails-from-npcjob`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    });
    const r = await res.json();
    Swal.close();

    if (!r.success) {
      showError(r.message || 'เกิดข้อผิดพลาดในการซิงค์ข้อมูล');
      return;
    }

    const matchedCount = r.matchedCount || 0;
    const unmatchedNpc = r.unmatchedNpcJob || [];
    const unmatchedEleve = r.unmatchedEleve || [];

    if (unmatchedNpc.length === 0) {
      await Swal.fire({
        icon: 'success',
        title: 'ซิงค์ข้อมูลสำเร็จครบถ้วน!',
        html: `
          <div style="text-align:center; font-size:0.95rem;">
            <p style="font-size:1.1rem; color:#16a34a; font-weight:700; margin-bottom:12px;">✅ พบบุคลากรตรงกันทั้งหมด ${matchedCount} ท่าน</p>
            <p style="color:#475569;">ระบบได้ทำการนำเข้าและบันทึกอีเมลองค์กรเข้าสู่ระบบการลาเรียบร้อยแล้ว โดยไม่มีรายชื่อตกหล่น</p>
          </div>
        `,
        confirmButtonText: 'ตกลง'
      });
    } else {
      // Build unmatched HTML table for alert
      const rowsHtml = unmatchedNpc.map((u, idx) => `
        <tr style="border-bottom:1px solid #f1f5f9;">
          <td style="padding:8px 10px; font-weight:600; text-align:left; color:#1e293b;">${idx + 1}. ${u.fullName}</td>
          <td style="padding:8px 10px; text-align:left; color:#0284c7; font-size:0.85rem;">${u.email}</td>
          <td style="padding:8px 10px; text-align:center;"><span class="badge" style="background:#fee2e2; color:#b91c1c; font-size:11px; padding:2px 6px;">${u.reason}</span></td>
        </tr>
      `).join('');

      await Swal.fire({
        icon: 'warning',
        title: 'ผลการซิงค์ข้อมูลอีเมล',
        width: '740px',
        html: `
          <div style="text-align:left; font-size:0.9rem; line-height:1.5;">
            <div style="background:#f0fdf4; border:1px solid #bbf7d0; color:#15803d; padding:12px 16px; border-radius:10px; margin-bottom:16px; display:flex; align-items:center; justify-content:space-between;">
              <span style="font-weight:600;">✅ นำเข้าอีเมลสำเร็จ (ชื่อ-นามสกุลตรงกัน):</span>
              <span style="font-size:1.2rem; font-weight:800;">${matchedCount} ท่าน</span>
            </div>

            <div style="background:#fef2f2; border:1px solid #fecaca; color:#991b1b; padding:12px 16px; border-radius:10px; margin-bottom:14px;">
              <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:8px;">
                <span style="font-weight:700; font-size:0.95rem;">⚠️ แจ้งเตือน: พบ ${unmatchedNpc.length} รายชื่อใน npcjob ที่ไม่ตรงกับระบบการลา</span>
                <span class="badge" style="background:#ef4444; color:white; font-size:11px; padding:2px 8px;">ไม่สามารถนำเข้าได้</span>
              </div>
              <p style="font-size:0.8rem; color:#7f1d1d; margin-bottom:10px;">*รายชื่อเหล่านี้มีอยู่ในระบบ npcjob แต่อาจสะกดชื่อ-นามสกุลไม่ตรงกัน หรือยังไม่มีบัญชีในระบบการลา กรุณาตรวจสอบ:</p>
              
              <div style="max-height:220px; overflow-y:auto; background:white; border-radius:8px; border:1px solid #fee2e2;">
                <table style="width:100%; border-collapse:collapse; font-size:0.85rem;">
                  <thead>
                    <tr style="background:#fef2f2; position:sticky; top:0;">
                      <th style="padding:6px 10px; text-align:left; border-bottom:1px solid #fecaca;">ชื่อ-นามสกุล (npcjob)</th>
                      <th style="padding:6px 10px; text-align:left; border-bottom:1px solid #fecaca;">อีเมล</th>
                      <th style="padding:6px 10px; text-align:center; border-bottom:1px solid #fecaca;">สถานะ</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${rowsHtml}
                  </tbody>
                </table>
              </div>
            </div>

            ${unmatchedEleve.length > 0 ? `
              <p style="font-size:0.8rem; color:#64748b; margin-top:6px;">
                ℹ️ มีบุคลากรในระบบการลาอีก <b>${unmatchedEleve.length}</b> ท่าน ที่ยังไม่มีอีเมล (ไม่พบใน npcjob)
              </p>
            ` : ''}
          </div>
        `,
        confirmButtonColor: '#0284c7',
        confirmButtonText: 'รับทราบและปิด'
      });
    }

    // Refresh users table to display new emails
    loadUserManagementPage();
  } catch (err) {
    showError('เกิดข้อผิดพลาดในการเชื่อมต่อระบบ: ' + err.message);
  }
};


// ==========================================
// TRAVEL ORDERS (ระบบออกคำสั่งไปราชการ)
// ==========================================
let travelOrdersList = [];
let travelRequestsForOrder = [];

window.goToIssueTravelOrder = async (travelId) => {
  showPage('travel-order-page');
  await initTravelOrderPage(travelId);
};

window.initTravelOrderPage = async (preselectTravelId) => {
  if (!currentUser || currentUser.role !== 'admin') return;

  const urlParams = new URLSearchParams(window.location.search);
  const urlTravelId = preselectTravelId || (urlParams.get('page') === 'travel-order-page' ? urlParams.get('travelId') : '');

  // Load executive signer (Director) from settings
  try {
    const sRes = await fetch(`${API_BASE_URL}/api/settings`);
    if (sRes.ok) {
      const sData = await sRes.json();
      if (sData && sData.executive_signers) {
        const parsed = typeof sData.executive_signers === 'string' ? JSON.parse(sData.executive_signers) : sData.executive_signers;
        if (parsed && parsed.director) document.getElementById('ord-signer-name-input').value = parsed.director;
        if (parsed && parsed.director_title) document.getElementById('ord-signer-title-input').value = parsed.director_title;
      }
    }
  } catch (_) {}

  // Load travel requests dropdown
  try {
    const tRes = await fetch(`${API_BASE_URL}/api/travel`);
    if (tRes.ok) {
      travelRequestsForOrder = await tRes.json();
      const sel = document.getElementById('ord-travel-select');
      if (sel) {
        sel.innerHTML = '<option value="">-- เลือกคำขอไปราชการ --</option>';
        travelRequestsForOrder.forEach(t => {
          const opt = document.createElement('option');
          opt.value = t.travelId;
          opt.textContent = `${t.fullName} - ${t.subject} (${formatDate(t.startDate)})`;
          sel.appendChild(opt);
        });
      }
    }
  } catch (_) {}

  await loadTravelOrdersList();
  await resetTravelOrderForm();

  if (urlTravelId) {
    const existingOrder = travelOrdersList.find(o => o.travelId === urlTravelId);
    if (existingOrder) {
      editTravelOrder(existingOrder.orderId);
    } else {
      const sel = document.getElementById('ord-travel-select');
      if (sel) sel.value = urlTravelId;
      onSelectTravelForOrder(urlTravelId);
    }
  }
};

window.fetchNextTravelOrderNumber = async () => {
  const yearEl = document.getElementById('ord-year-input');
  const seqEl = document.getElementById('ord-seq-input');
  const yr = (yearEl && yearEl.value.trim()) || String(new Date().getFullYear() + 543);
  if (yearEl && !yearEl.value) yearEl.value = yr;
  try {
    const res = await fetch(`${API_BASE_URL}/api/travel-orders/next-number?year=${encodeURIComponent(yr)}`);
    if (res.ok) {
      const data = await res.json();
      if (seqEl && data.nextSeq) seqEl.value = data.nextSeq;
    }
  } catch (_) {}
};

window.resetTravelOrderForm = async () => {
  document.getElementById('ord-edit-id').value = '';
  const sel = document.getElementById('ord-travel-select');
  if (sel) sel.value = '';
  const nowBE = String(new Date().getFullYear() + 543);
  document.getElementById('ord-year-input').value = nowBE;
  document.getElementById('ord-date-input').value = new Date().toISOString().split('T')[0];
  document.getElementById('ord-subject-input').value = '';
  document.getElementById('ord-intro-input').value = '';
  document.getElementById('ord-authority-input').value = 'อาศัยอำนาจตามคำสั่ง สำนักงานคณะกรรมการการอาชีวศึกษา ที่ ๑๐๒๘/๒๕๕๗ เรื่องการมอบอำนาจให้ผู้อำนวยการวิทยาลัยและผู้อำนวยการวิทยาลัยสังกัดสถาบันการอาชีวศึกษาปฏิบัติราชการแทนเลขาธิการคณะกรรมการการอาชีวศึกษา (เกี่ยวกับงานบุคคลากร) ลงวันที่ ๘ สิงหาคม ๒๕๕๗ ข้อ ๒ วิทยาลัยสารพัดช่างน่าน จึงอนุมัติให้';
  document.getElementById('ord-travelers-container').innerHTML = '';
  document.getElementById('ord-closing-input').value = '';
  document.getElementById('ord-effective-input').value = '';
  await fetchNextTravelOrderNumber();
};

window.addOrderTravelerRow = (name = '', position = '') => {
  const container = document.getElementById('ord-travelers-container');
  if (!container) return;
  const row = document.createElement('div');
  row.style.cssText = 'display:grid; grid-template-columns: 1.4fr 1.2fr auto; gap:8px; align-items:center;';
  row.innerHTML = `
    <input type="text" class="form-input form-input-sm ord-trav-name" placeholder="ชื่อ - สกุล" value="${escapeHtml(name)}">
    <input type="text" class="form-input form-input-sm ord-trav-pos" placeholder="ตำแหน่ง" value="${escapeHtml(position)}">
    <button type="button" class="btn btn-outline btn-xs" onclick="this.parentElement.remove()" style="color:#ef4444; border-color:#fca5a5; padding:4px 8px;">✕</button>
  `;
  container.appendChild(row);
};

window.onSelectTravelForOrder = (travelId) => {
  if (!travelId) return;
  const t = travelRequestsForOrder.find(x => x.travelId === travelId);
  if (!t) return;

  let details = {};
  try { details = typeof t.details === 'string' ? JSON.parse(t.details) : (t.details || {}); } catch (_) {}

  const mainPos = t.requesterPosition || details.requesterPosition || 'ครู';
  const travelers = [{ name: t.fullName, position: mainPos }];
  if (Array.isArray(details.travelers)) {
    details.travelers.forEach(tr => {
      if (tr && tr.name && tr.name.trim() !== t.fullName.trim()) {
        travelers.push({ name: tr.name.trim(), position: tr.position || 'ครู' });
      }
    });
  }
  if (details.vehicleDriver && details.vehicleDriver.trim()) {
    const drv = details.vehicleDriver.trim();
    if (!travelers.some(tr => tr.name === drv)) {
      travelers.push({ name: drv, position: 'พนักงานขับรถ' });
    }
  }

  // Build date range text
  const startTxt = formatDateThai(t.startDate);
  const endTxt = formatDateThai(t.endDate);
  const dateRangeTxt = (t.startDate === t.endDate)
    ? `ในวันที่ ${startTxt}`
    : `ในระหว่างวันที่ ${startTxt} ถึงวันที่ ${endTxt}`;

  // Build vehicle & budget phrase
  let vehiclePhrase = '';
  const legs = (details.vehicleData && Array.isArray(details.vehicleData.legs)) ? details.vehicleData.legs : [];
  const personalLeg = legs.find(l => l.type === 'personal_car');
  const govLeg = legs.find(l => l.type === 'gov_car');
  if (personalLeg || t.vehicleType === 'personal' || t.vehicleType === 'gov+personal') {
    const plate = (personalLeg && personalLeg.plate) || (details.personalCars && details.personalCars[0] && details.personalCars[0].plate) || '';
    vehiclePhrase = `ด้วยรถยนต์ส่วนตัว${plate ? ` หมายเลขทะเบียน ${plate}` : ''}`;
  } else if (govLeg || t.vehicleType === 'gov') {
    const plate = (govLeg && govLeg.plate) || details.govCarPlate || '';
    vehiclePhrase = `ด้วยรถยนต์ราชการ${plate ? ` หมายเลขทะเบียน ${plate}` : ''}`;
  } else {
    vehiclePhrase = 'ด้วยรถโดยสารประจำทาง';
  }

  let budgetPhrase = '';
  const hasExpense = parseFloat(t.budget) > 0 || details.expenseType === 'claim' || details.expenseType === 'project-claim';
  if (hasExpense) {
    budgetPhrase = 'โดยเบิกค่าเบี้ยเลี้ยง ค่าที่พัก และค่าพาหนะ/ค่าน้ำมันเชื้อเพลิง ในการเดินทางไปราชการจากเงินงบประมาณและหรือเงินรายได้สถานศึกษา';
  }

  const refDocPhrase = details.docNo
    ? ` ตามหนังสือที่ ${details.docNo}${details.docDate ? ` ลงวันที่ ${formatDateThai(details.docDate)}` : ''}`
    : '';

  const container = document.getElementById('ord-travelers-container');
  container.innerHTML = '';
  travelers.forEach(tr => addOrderTravelerRow(tr.name, tr.position));

  if (travelers.length <= 1) {
    // Single traveler layout (matches Image 1)
    document.getElementById('ord-subject-input').value = `ให้${mainPos}เดินทางไปราชการ`;
    document.getElementById('ord-intro-input').value = `ด้วยวิทยาลัยสารพัดช่างน่าน มีความประสงค์ ให้${mainPos}เดินทางไปราชการ เพื่อ${t.subject} ${dateRangeTxt} ณ ${t.destination}${refDocPhrase}`;
    document.getElementById('ord-authority-input').value = `อาศัยอำนาจตามคำสั่ง สำนักงานคณะกรรมการการอาชีวศึกษา ที่ ๑๐๒๘/๒๕๕๗ เรื่องการมอบอำนาจให้ผู้อำนวยการวิทยาลัยและผู้อำนวยการวิทยาลัยสังกัดสถาบันการอาชีวศึกษาปฏิบัติราชการแทนเลขาธิการคณะกรรมการการอาชีวศึกษา (เกี่ยวกับงานบุคคลากร) ลงวันที่ ๘ สิงหาคม ๒๕๕๗ ข้อ ๒ วิทยาลัยสารพัดช่างน่าน จึงอนุมัติให้ ${t.fullName} ตำแหน่ง ${mainPos} เดินทางไปราชการดังกล่าว ${vehiclePhrase} ${budgetPhrase}`.trim();
    document.getElementById('ord-closing-input').value = '';
  } else {
    // Multiple travelers layout (matches Image 2)
    const uniquePos = [...new Set(travelers.map(tr => tr.position).filter(Boolean))];
    const groupTitle = uniquePos.slice(0, 3).join(' ') + (uniquePos.length > 3 ? ` และ${uniquePos[uniquePos.length - 1]}` : '');
    document.getElementById('ord-subject-input').value = `ให้${groupTitle || 'ข้าราชการครูและบุคลากรทางการศึกษา'}เดินทางไปราชการ`;
    document.getElementById('ord-intro-input').value = `ด้วยวิทยาลัยสารพัดช่างน่าน มีความประสงค์ ให้${groupTitle || 'ข้าราชการครูและบุคลากร'}เดินทางไปราชการ เพื่อ${t.subject} ${dateRangeTxt} ณ ${t.destination}${refDocPhrase}`;
    document.getElementById('ord-authority-input').value = 'อาศัยอำนาจตามคำสั่ง สำนักงานคณะกรรมการการอาชีวศึกษา ที่ ๑๐๒๘/๒๕๕๗ เรื่องการมอบอำนาจให้ผู้อำนวยการวิทยาลัยและผู้อำนวยการวิทยาลัยสังกัดสถาบันการอาชีวศึกษาปฏิบัติราชการแทนเลขาธิการคณะกรรมการการอาชีวศึกษา (เกี่ยวกับงานบุคคลากร) ลงวันที่ ๘ สิงหาคม ๒๕๕๗ ข้อ ๒ วิทยาลัยสารพัดช่างน่าน จึงอนุมัติให้';
    document.getElementById('ord-closing-input').value = `เดินทางไปราชการดังกล่าว ${vehiclePhrase} ${budgetPhrase}`.trim();
  }

  document.getElementById('ord-effective-input').value = `ทั้งนี้ ตั้งแต่วันที่ ${startTxt} ถึงวันที่ ${endTxt}`;
};

window.saveTravelOrder = async (andPrint = false) => {
  const orderId = document.getElementById('ord-edit-id').value.trim();
  const travelId = document.getElementById('ord-travel-select').value || null;
  const orderSeq = parseInt(document.getElementById('ord-seq-input').value, 10) || 1;
  const orderYear = document.getElementById('ord-year-input').value.trim() || String(new Date().getFullYear() + 543);
  const orderNumber = `${orderSeq} / ${orderYear}`;
  const orderDate = document.getElementById('ord-date-input').value;
  const subject = document.getElementById('ord-subject-input').value.trim();
  const introText = document.getElementById('ord-intro-input').value.trim();
  const authorityText = document.getElementById('ord-authority-input').value.trim();
  const closingText = document.getElementById('ord-closing-input').value.trim();
  const effectiveText = document.getElementById('ord-effective-input').value.trim();
  const signerName = document.getElementById('ord-signer-name-input').value.trim();
  const signerTitle = document.getElementById('ord-signer-title-input').value.trim();

  if (!subject || !introText) {
    Swal.fire('ข้อมูลไม่ครบ', 'กรุณาระบุเรื่องและข้อความคำสั่งก่อนบันทึก', 'warning');
    return;
  }

  const travelers = [];
  document.querySelectorAll('#ord-travelers-container > div').forEach(row => {
    const name = row.querySelector('.ord-trav-name')?.value.trim();
    const position = row.querySelector('.ord-trav-pos')?.value.trim();
    if (name) travelers.push({ name, position: position || 'ครู' });
  });

  showLoading('กำลังบันทึกคำสั่งไปราชการ...');
  try {
    const res = await fetch(`${API_BASE_URL}/api/travel-orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        orderId: orderId || undefined,
        travelId,
        orderNumber,
        orderYear,
        orderSeq,
        orderDate,
        subject,
        introText,
        authorityText,
        travelersJson: JSON.stringify(travelers),
        closingText,
        effectiveText,
        signerName,
        signerTitle,
        createdBy: currentUser.userId
      })
    });
    const data = await res.json();
    if (data.success) {
      Swal.fire('สำเร็จ', data.message, 'success');
      await loadTravelOrdersList();
      if (andPrint && data.orderId) {
        printTravelOrder(data.orderId);
      }
      await resetTravelOrderForm();
    } else {
      showError(data.message || 'บันทึกไม่สำเร็จ');
    }
  } catch (err) {
    showError('เกิดข้อผิดพลาด: ' + err.message);
  }
};

async function loadTravelOrdersList() {
  try {
    const res = await fetch(`${API_BASE_URL}/api/travel-orders`);
    if (res.ok) {
      travelOrdersList = await res.json();
      renderTravelOrdersTable();
    }
  } catch (_) {}
}

window.renderTravelOrdersTable = () => {
  const tbody = document.getElementById('travel-orders-table-body');
  if (!tbody) return;
  const q = (document.getElementById('ord-search-input')?.value || '').trim().toLowerCase();
  const rows = (travelOrdersList || []).filter(o =>
    !q || `${o.orderNumber} ${o.subject} ${o.travelersJson}`.toLowerCase().includes(q)
  );
  if (rows.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" class="text-center" style="padding:16px; color:var(--neutral-400);">ยังไม่มีคำสั่งไปราชการที่ออกในระบบ</td></tr>';
    return;
  }
  tbody.innerHTML = rows.map(o => {
    let tCount = 0;
    try { tCount = (JSON.parse(o.travelersJson || '[]')).length; } catch (_) {}
    return `<tr>
      <td style="font-weight:700; color:#0f766e;">ที่ ${escapeHtml(o.orderNumber || '-')}</td>
      <td>${formatDate(o.orderDate)}</td>
      <td style="font-weight:600;">${escapeHtml(o.subject || '-')}</td>
      <td style="text-align:center;">${tCount || 1} คน</td>
      <td style="text-align:center;">
        <div style="display:flex; gap:4px; justify-content:center; flex-wrap:wrap;">
          <button type="button" class="btn btn-outline btn-xs" onclick="editTravelOrder('${escapeHtml(o.orderId)}')" style="padding:3px 8px; font-size:0.75rem;">✏️ แก้ไข</button>
          <button type="button" class="btn btn-primary btn-xs" onclick="printTravelOrder('${escapeHtml(o.orderId)}')" style="background:#0d9488; border-color:#0d9488; padding:3px 8px; font-size:0.75rem;">🖨️ พิมพ์</button>
          <button type="button" class="btn btn-outline btn-xs" onclick="deleteTravelOrder('${escapeHtml(o.orderId)}')" style="color:#ef4444; border-color:#fca5a5; padding:3px 8px; font-size:0.75rem;">🗑️</button>
        </div>
      </td>
    </tr>`;
  }).join('');
};

window.editTravelOrder = (orderId) => {
  const o = (travelOrdersList || []).find(x => x.orderId === orderId);
  if (!o) return;
  document.getElementById('ord-edit-id').value = o.orderId;
  const sel = document.getElementById('ord-travel-select');
  if (sel) sel.value = o.travelId || '';
  document.getElementById('ord-seq-input').value = o.orderSeq || 1;
  document.getElementById('ord-year-input').value = o.orderYear || String(new Date().getFullYear() + 543);
  document.getElementById('ord-date-input').value = o.orderDate || '';
  document.getElementById('ord-subject-input').value = o.subject || '';
  document.getElementById('ord-intro-input').value = o.introText || '';
  document.getElementById('ord-authority-input').value = o.authorityText || '';
  document.getElementById('ord-closing-input').value = o.closingText || '';
  document.getElementById('ord-effective-input').value = o.effectiveText || '';
  document.getElementById('ord-signer-name-input').value = o.signerName || '';
  document.getElementById('ord-signer-title-input').value = o.signerTitle || '';
  const container = document.getElementById('ord-travelers-container');
  container.innerHTML = '';
  try {
    const arr = JSON.parse(o.travelersJson || '[]');
    arr.forEach(tr => addOrderTravelerRow(tr.name, tr.position));
  } catch (_) {}
  window.scrollTo({ top: 0, behavior: 'smooth' });
};

window.printTravelOrder = (orderId) => {
  window.open(`print_travel_order.html?v=2.0&orderId=${encodeURIComponent(orderId)}`, '_blank');
};

window.deleteTravelOrder = async (orderId) => {
  const conf = await Swal.fire({
    title: 'ยืนยันการลบคำสั่ง?',
    text: 'ข้อมูลคำสั่งนี้จะถูกลบออกจากทะเบียน',
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'ลบคำสั่ง',
    cancelButtonText: 'ยกเลิก'
  });
  if (!conf.isConfirmed) return;
  try {
    const res = await fetch(`${API_BASE_URL}/api/travel-orders/${encodeURIComponent(orderId)}`, { method: 'DELETE' });
    const data = await res.json();
    if (data.success) {
      Swal.fire('ลบแล้ว', data.message, 'success');
      await loadTravelOrdersList();
    }
  } catch (err) {
    showError(err.message);
  }
};


// ==========================================
// PERSONNEL OVERVIEW & ACADEMIC REPORT
// ==========================================
window.initPersonnelSummaryReportPage = async () => {
  if (!currentUser || currentUser.role !== 'admin') return;

  // Populate fiscal year dropdown
  const fySel = document.getElementById('psr-fiscal-year-select');
  if (fySel) {
    const now = new Date();
    const curFY = (now.getMonth() + 1 >= 10 ? now.getFullYear() + 1 : now.getFullYear()) + 543;
    const years = [curFY + 1, curFY, curFY - 1, curFY - 2, curFY - 3];
    fySel.innerHTML = years.map(y => `<option value="${y}" ${y === curFY ? 'selected' : ''}>ปีงบประมาณ พ.ศ. ${y}</option>`).join('') +
      `<option value="custom">กำหนดช่วงวันที่เอง</option>`;
    onPsrFiscalYearChange(false);
  }

  // Populate users dropdown
  try {
    const uRes = await fetch(`${API_BASE_URL}/api/users`);
    if (uRes.ok) {
      const users = await uRes.json();
      const uSel = document.getElementById('psr-user-select');
      if (uSel) {
        const curVal = uSel.value;
        uSel.innerHTML = '<option value="all">-- บุคลากรทั้งหมด (ภาพรวม) --</option>';
        users.filter(u => u.status === 'approved').sort((a, b) => (a.fullName || '').localeCompare(b.fullName || '', 'th')).forEach(u => {
          const opt = document.createElement('option');
          opt.value = u.userId;
          opt.textContent = `${u.fullName} (${u.position || '-'})`;
          uSel.appendChild(opt);
        });
        if (curVal) uSel.value = curVal;
      }
    }
  } catch (_) {}

  await loadPersonnelSummaryReport();
};

window.onPsrFiscalYearChange = (shouldLoad = true) => {
  const fySel = document.getElementById('psr-fiscal-year-select');
  const sEl = document.getElementById('psr-start-date');
  const eEl = document.getElementById('psr-end-date');
  if (!fySel || !sEl || !eEl) return;
  const val = fySel.value;
  if (val && val !== 'custom') {
    const fyAD = parseInt(val, 10) - 543;
    sEl.value = `${fyAD - 1}-10-01`;
    eEl.value = `${fyAD}-09-30`;
  }
  if (shouldLoad) loadPersonnelSummaryReport();
};

window.onPsrCustomDateChange = () => {
  const fySel = document.getElementById('psr-fiscal-year-select');
  if (fySel) fySel.value = 'custom';
  loadPersonnelSummaryReport();
};

window.loadPersonnelSummaryReport = async () => {
  const userId = document.getElementById('psr-user-select')?.value || 'all';
  const fy = document.getElementById('psr-fiscal-year-select')?.value || '';
  const startDate = document.getElementById('psr-start-date')?.value || '';
  const endDate = document.getElementById('psr-end-date')?.value || '';

  const qs = new URLSearchParams();
  if (fy && fy !== 'custom') qs.set('fiscalYear', fy);
  if (startDate) qs.set('startDate', startDate);
  if (endDate) qs.set('endDate', endDate);
  if (userId) qs.set('userId', userId);

  const sumBody = document.getElementById('psr-summary-body');
  const lvBody = document.getElementById('psr-leave-detail-body');
  const attBody = document.getElementById('psr-att-detail-body');
  if (sumBody) sumBody.innerHTML = '<tr><td colspan="10" class="text-center" style="padding:16px;">⏳ กำลังประมวลผล...</td></tr>';

  try {
    const res = await fetch(`${API_BASE_URL}/api/reports/personnel-overview?${qs.toString()}`);
    if (!res.ok) throw new Error('ไม่สามารถดึงข้อมูลรายงานได้');
    const d = await res.json();

    let totLeave = 0, totAbsent = 0, totLate = 0, totTravel = 0, totHours = 0;
    (d.summaryRows || []).forEach(r => {
      totLeave += r.leaveCounts.totalLeaveDays || 0;
      totAbsent += r.attendanceCounts.absentDays || 0;
      totLate += r.attendanceCounts.lateDays || 0;
      totTravel += r.travelCounts.travelTimes || 0;
      totHours += r.trainingCounts.trainingHours || 0;
    });

    document.getElementById('psr-kpi-leave').textContent = `${totLeave} วัน`;
    document.getElementById('psr-kpi-absent').textContent = `${totAbsent} ครั้ง`;
    document.getElementById('psr-kpi-late').textContent = `${totLate} ครั้ง`;
    document.getElementById('psr-kpi-travel').textContent = `${totTravel} ครั้ง`;
    document.getElementById('psr-kpi-dev').textContent = `${totHours} ชม.`;

    if (sumBody) {
      if (!d.summaryRows || d.summaryRows.length === 0) {
        sumBody.innerHTML = '<tr><td colspan="10" class="text-center" style="padding:16px; color:#94a3b8;">ไม่พบข้อมูล</td></tr>';
      } else {
        sumBody.innerHTML = d.summaryRows.map((r, i) => `<tr>
          <td>${i + 1}</td>
          <td><div style="font-weight:600;">${escapeHtml(r.fullName)}</div><small style="color:#64748b;">${escapeHtml(r.position)}</small></td>
          <td style="text-align:center;">${r.leaveCounts.sickDays || 0}</td>
          <td style="text-align:center;">${r.leaveCounts.personalDays || 0}</td>
          <td style="text-align:center;">${r.leaveCounts.vacationDays || 0}</td>
          <td style="text-align:center; font-weight:700; color:#1d4ed8;">${r.leaveCounts.totalLeaveDays || 0}</td>
          <td style="text-align:center; font-weight:700; color:${r.attendanceCounts.absentDays > 0 ? '#dc2626' : '#64748b'};">${r.attendanceCounts.absentDays || 0}</td>
          <td style="text-align:center; font-weight:700; color:${r.attendanceCounts.lateDays > 0 ? '#d97706' : '#64748b'};">${r.attendanceCounts.lateDays || 0}</td>
          <td style="text-align:center;">${r.travelCounts.travelTimes || 0} ครั้ง</td>
          <td style="text-align:center;">${r.trainingCounts.trainingHours || 0} ชม.</td>
        </tr>`).join('');
      }
    }

    if (lvBody) {
      if (!d.leaveDetails || d.leaveDetails.length === 0) {
        lvBody.innerHTML = '<tr><td colspan="5" class="text-center" style="padding:16px; color:#94a3b8;">ไม่มีประวัติการลา</td></tr>';
      } else {
        lvBody.innerHTML = d.leaveDetails.map(l => `<tr>
          <td style="font-weight:600;">${escapeHtml(l.fullName)}</td>
          <td>${escapeHtml(l.leaveType)}</td>
          <td>${formatDate(l.startDate)}${l.startDate !== l.endDate ? ` – ${formatDate(l.endDate)}` : ''}</td>
          <td style="text-align:center; font-weight:700;">${parseFloat(l.totalDays) || 0}</td>
          <td>${renderBadge(l.status)}</td>
        </tr>`).join('');
      }
    }

    if (attBody) {
      const attIssues = (d.attendanceDetails || []).filter(a => String(a.status || '').includes('ขาด') || String(a.status || '').includes('สาย'));
      if (attIssues.length === 0) {
        attBody.innerHTML = '<tr><td colspan="4" class="text-center" style="padding:16px; color:#94a3b8;">ไม่มีประวัติการขาดหรือมาสาย</td></tr>';
      } else {
        attBody.innerHTML = attIssues.map(a => `<tr>
          <td>${formatDate(a.attendanceDate)}</td>
          <td style="font-weight:600;">${escapeHtml(a.fullName)}</td>
          <td><span class="badge ${String(a.status).includes('ขาด') ? 'badge-rejected' : 'badge-pending'}">${escapeHtml(a.status)}</span></td>
          <td>${escapeHtml(a.memoNo || '-')}</td>
        </tr>`).join('');
      }
    }
  } catch (err) {
    if (sumBody) sumBody.innerHTML = `<tr><td colspan="10" class="text-center" style="color:var(--danger); padding:16px;">${err.message}</td></tr>`;
  }
};

window.openPersonnelReportPrint = () => {
  const userId = document.getElementById('psr-user-select')?.value || 'all';
  const fy = document.getElementById('psr-fiscal-year-select')?.value || '';
  const startDate = document.getElementById('psr-start-date')?.value || '';
  const endDate = document.getElementById('psr-end-date')?.value || '';
  const qs = new URLSearchParams({ v: '4.0' });
  if (fy && fy !== 'custom') qs.set('fiscalYear', fy);
  if (startDate) qs.set('startDate', startDate);
  if (endDate) qs.set('endDate', endDate);
  if (userId) qs.set('userId', userId);
  window.open(`print_personnel_report.html?${qs.toString()}`, '_blank');
};

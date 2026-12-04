const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 5000;

// Enable CORS for all requests (crucial for GitHub Pages frontend)
app.use(cors());
app.use(express.json({ limit: '10mb' })); // Support base64 image data upload

// Ensure uploads directories exist
const uploadDir = path.join(__dirname, 'public', 'uploads', 'signatures');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

// Serve uploaded files statically
app.use('/uploads', express.static(path.join(__dirname, 'public', 'uploads')));
// Serve embedded fonts statically
app.use('/fonts', express.static(path.join(__dirname, '..', 'fonts')));

// Lightweight health check endpoint (used by frontend auto-recovery and uptime checks)
app.get('/api/health', (req, res) => {
  res.json({ ok: true, uptime: Math.floor(process.uptime()), timestamp: new Date().toISOString() });
});

// --- Helper Functions ---

// Fetch wrapper with timeout so slow external APIs (Google Sheets, LINE, SmartFlow) cannot hang sockets
async function fetchWithTimeout(url, options = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

// Save Base64 signature image as file
function saveSignature(base64Data, filename) {
  if (!base64Data) return null;
  
  // Format: data:image/png;base64,iVBORw0KGgoAAAANSU...
  const matches = base64Data.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
  if (!matches || matches.length !== 3) {
    throw new Error('Invalid base64 string format');
  }
  
  const buffer = Buffer.from(matches[2], 'base64');
  const filePath = path.join(uploadDir, `${filename}.png`);
  fs.writeFileSync(filePath, buffer);
  return `/uploads/signatures/${filename}.png`;
}

// Delete locally stored file
function deleteFile(fileUrl) {
  if (!fileUrl) return;
  // Convert /uploads/signatures/sig.png to local path
  const relativePath = fileUrl.replace('/uploads', 'public/uploads');
  const filePath = path.join(__dirname, relativePath);
  if (fs.existsSync(filePath)) {
    try {
      fs.unlinkSync(filePath);
      console.log(`Deleted file: ${filePath}`);
    } catch (e) {
      console.error(`Failed to delete file: ${filePath}`, e.message);
    }
  }
}

// Fetch general setting value
async function getSettingValue(key) {
  try {
    const [rows] = await db.query('SELECT settingValue FROM settings WHERE settingKey = ?', [key]);
    return rows.length > 0 ? rows[0].settingValue : null;
  } catch (err) {
    console.error(`Error fetching setting ${key}:`, err.message);
    return null;
  }
}

// LINE Messaging API: Push Text Message
async function sendLinePushMessage(to, messageText) {
  if (!to || to.trim() === '') return;
  const token = process.env.LINE_ACCESS_TOKEN;
  if (!token || token.includes('YOUR_LINE_CHANNEL_ACCESS_TOKEN')) {
    console.log('LINE Push skipped: Access token not configured.');
    return;
  }

  const url = "https://api.line.me/v2/bot/message/push";
  const payload = { "to": to, "messages": [{ "type": "text", "text": messageText }] };
  
  try {
    const res = await fetchWithTimeout(url, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    }, 10000);
    const result = await res.json();
    console.log(`LINE Push Message sent to ${to}. Result:`, result);
  } catch (e) {
    console.error("LINE Push Error: " + e.toString());
  }
}

// LINE Messaging API: Push Flex Message
async function sendLineFlexMessage(to, flexContent, altText) {
  if (!to || to.trim() === '') return;
  const token = process.env.LINE_ACCESS_TOKEN;
  if (!token || token.includes('YOUR_LINE_CHANNEL_ACCESS_TOKEN')) {
    console.log('LINE Flex skipped: Access token not configured.');
    return;
  }

  const url = "https://api.line.me/v2/bot/message/push";
  const payload = {
    "to": to,
    "messages": [{ "type": "flex", "altText": altText, "contents": flexContent }]
  };
  
  try {
    const res = await fetchWithTimeout(url, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    }, 10000);
    const result = await res.json();
    console.log(`LINE Flex Message sent to ${to}. Result:`, result);
  } catch (e) {
    console.error("LINE Flex Error: " + e.toString());
  }
}

// Helper to convert date strings with Buddhist Era (B.E.) years to Christian Era (A.D.)
function normalizeDateToAD(dateStr) {
  if (!dateStr) return dateStr;
  const str = String(dateStr).trim();
  
  // Format: YYYY-MM-DD or YYYY/MM/DD
  let match = str.match(/^(\d{4})[-/](\d{2})[-/](\d{2})/);
  if (match) {
    const year = parseInt(match[1]);
    if (year > 2400) {
      return `${year - 543}-${match[2]}-${match[3]}`;
    }
    return `${year}-${match[2]}-${match[3]}`;
  }
  
  // Format: DD/MM/YYYY or DD-MM-YYYY
  match = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (match) {
    const day = match[1].padStart(2, '0');
    const month = match[2].padStart(2, '0');
    let year = parseInt(match[3]);
    if (year > 2400) {
      year -= 543;
    }
    return `${year}-${month}-${day}`;
  }
  
  return dateStr;
}

// Helper to compute Thai fiscal year bounds (1 Oct Y-1 to 30 Sep Y)
function getFiscalYearRange(dateOrYear) {
  let startYearAD, endYearAD, fiscalYearBE;

  if (typeof dateOrYear === 'number' || (typeof dateOrYear === 'string' && /^\d{4}$/.test(dateOrYear.trim()))) {
    const fy = parseInt(dateOrYear);
    if (fy > 2400) {
      fiscalYearBE = fy;
      endYearAD = fy - 543;
      startYearAD = endYearAD - 1;
    } else {
      endYearAD = fy;
      startYearAD = fy - 1;
      fiscalYearBE = fy + 543;
    }
  } else {
    const adDateStr = normalizeDateToAD(dateOrYear) || new Date().toISOString().split('T')[0];
    const match = String(adDateStr).match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (match) {
      const y = parseInt(match[1]);
      const m = parseInt(match[2]);
      if (m >= 10) { // Oct, Nov, Dec -> fiscal year starts Oct 1 of this year, ends Sep 30 next year
        startYearAD = y;
        endYearAD = y + 1;
        fiscalYearBE = y + 1 + 543;
      } else { // Jan to Sep -> fiscal year starts Oct 1 of previous year, ends Sep 30 this year
        startYearAD = y - 1;
        endYearAD = y;
        fiscalYearBE = y + 543;
      }
    } else {
      const now = new Date();
      const y = now.getFullYear();
      const m = now.getMonth() + 1;
      if (m >= 10) {
        startYearAD = y;
        endYearAD = y + 1;
        fiscalYearBE = y + 1 + 543;
      } else {
        startYearAD = y - 1;
        endYearAD = y;
        fiscalYearBE = y + 543;
      }
    }
  }

  const fiscalStartAD = `${startYearAD}-10-01`;
  const fiscalEndAD = `${endYearAD}-09-30`;
  const fiscalStartBE = `${startYearAD + 543}-10-01`;
  const fiscalEndBE = `${endYearAD + 543}-09-30`;

  return {
    fiscalYearBE,
    startYearAD,
    endYearAD,
    fiscalStartAD,
    fiscalEndAD,
    fiscalStartBE,
    fiscalEndBE
  };
}

// Helper to get all userIds for a person, matching by normalized name
async function getUserIdsForUser(userId) {
  try {
    const [userRows] = await db.query('SELECT fullName FROM users WHERE userId = ?', [userId]);
    if (userRows.length === 0) {
      return [userId];
    }
    const targetFullName = userRows[0].fullName;
    
    const normalize = (name) => {
      if (!name) return '';
      return name
        .replace(/\s+/g, '')
        .replace(/^(นาย|นางสาว|นาง|น\.ส\.|ดร\.|อาจารย์)/, '');
    };
    
    const targetNormalized = normalize(targetFullName);
    
    const [allUsers] = await db.query('SELECT userId, fullName FROM users');
    const matchingIds = [];
    allUsers.forEach(u => {
      if (normalize(u.fullName) === targetNormalized) {
        matchingIds.push(u.userId);
      }
    });
    
    if (matchingIds.length === 0) {
      return [userId];
    }
    return matchingIds;
  } catch (err) {
    console.error('Error in getUserIdsForUser:', err);
    return [userId];
  }
}

// --- API ROUTES ---

// 1. Authentication Routes

// Register new user
app.post('/api/auth/register', async (req, res) => {
  const { fullName, position, username, password, lineUserId, staffType } = req.body;
  if (!fullName || !position || !username || !password) {
    return res.status(400).json({ success: false, message: 'กรุณากรอกข้อมูลให้ครบถ้วน' });
  }

  try {
    const [exists] = await db.query('SELECT userId FROM users WHERE username = ?', [username]);
    if (exists.length > 0) {
      return res.json({ success: false, message: 'ชื่อผู้ใช้งานนี้มีอยู่แล้วในระบบ' });
    }

    const [totalUsers] = await db.query('SELECT COUNT(*) as count FROM users');
    const isFirstUser = totalUsers[0].count === 0;

    const userId = crypto.randomUUID();
    const role = isFirstUser ? 'admin' : 'user';
    const status = isFirstUser ? 'approved' : 'pending';

    const hashedPassword = bcrypt.hashSync(password, 10);
    await db.query(
      'INSERT INTO users (userId, fullName, position, username, password, role, status, lineUserId, staffType) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [userId, fullName, position, username, hashedPassword, role, status, lineUserId || null, staffType || null]
    );

    const message = isFirstUser
      ? 'ลงทะเบียนบัญชีแอดมินแรกสำเร็จ! สามารถเข้าใช้งานได้ทันที'
      : 'ลงทะเบียนสำเร็จ! กรุณารอผู้ดูแลระบบอนุมัติการใช้งาน';

    res.json({ success: true, message });
  } catch (error) {
    console.error('Registration error:', error.message);
    res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาดภายในระบบ: ' + error.message });
  }
});

// Login User
app.post('/api/auth/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ success: false, message: 'กรุณากรอกชื่อผู้ใช้และรหัสผ่าน' });
  }

  try {
    const [rows] = await db.query('SELECT * FROM users WHERE username = ? OR email = ?', [username, username]);
    if (rows.length === 0) {
      return res.json({ success: false, message: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' });
    }

    const user = rows[0];
    const passwordMatch = bcrypt.compareSync(password, user.password);
    
    if (!passwordMatch) {
      return res.json({ success: false, message: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' });
    }

    if (user.status !== 'approved') {
      return res.json({ success: false, message: 'บัญชีของคุณยังไม่ได้รับการอนุมัติการใช้งาน' });
    }

    // --- Look up APR staff ID from APR database or srs_db database ---
    let aprStaffId = null;
    try {
      const [staffRows] = await db.query('SELECT id FROM APR.staffs WHERE staff_code = ? AND is_active = 1', [username]);
      if (staffRows.length > 0) {
        aprStaffId = staffRows[0].id;
      }
    } catch (err) {
      try {
        const [staffRows] = await db.query('SELECT id FROM srs_db.staffs WHERE staff_code = ? AND is_active = 1', [username]);
        if (staffRows.length > 0) {
          aprStaffId = staffRows[0].id;
        }
      } catch (err2) {
        console.error('Failed to look up staff ID in APR or srs_db:', err2.message);
      }
    }

    // Auto sync user lineUserId to SmartFlow upon login if present
    if (user.lineUserId && user.fullName) {
      syncUserLineIdToSmartFlow(user.fullName, user.lineUserId).catch(err => {
        console.error('[SmartFlow] Auto sync user lineId on login error:', err.message);
      });
    }

    res.json({
      success: true,
      user: {
        userId: user.userId,
        fullName: user.fullName,
        position: user.position,
        username: user.username,
        email: user.email,
        role: user.role,
        lineUserId: user.lineUserId,
        staffType: user.staffType,
        aprStaffId: aprStaffId
      }
    });
  } catch (error) {
    console.error('Login error:', error.message);
    res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาดภายในระบบ: ' + error.message });
  }
});

// ============================================================================
// KEYCLOAK SSO AUTHENTICATION (Integrated with NPC Google Workspace SSO)
// ============================================================================

// 1. Initiate Keycloak Login Redirect
app.get('/api/auth/kc-login', (req, res) => {
  const kcAuthUrl = 'https://service.npc.ac.th/realms/NPC-SSO/protocol/openid-connect/auth';
  const clientId = process.env.KC_CLIENT_ID || 'apr-app';

  // Detect protocol and host
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const protocol = isHttps ? 'https' : 'http';
  const host = req.headers['x-forwarded-host'] || req.get('host') || 'service.npc.ac.th';

  // Callback URL on this server
  const redirectUri = host.includes('service.npc.ac.th')
    ? 'https://service.npc.ac.th/npc_eleve_backend/api/auth/kc-callback'
    : `${protocol}://${host}/api/auth/kc-callback`;

  const state = req.query.redirect || '/npc_hr/';

  const query = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    kc_idp_hint: 'google',
    state: state
  });

  res.redirect(`${kcAuthUrl}?${query.toString()}`);
});

// 2. Handle Keycloak OAuth2 Callback
app.get('/api/auth/kc-callback', async (req, res) => {
  const code = req.query.code;
  const state = req.query.state || '/npc_hr/';

  // Detect protocol and host for redirectUri match
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const protocol = isHttps ? 'https' : 'http';
  const host = req.headers['x-forwarded-host'] || req.get('host') || 'service.npc.ac.th';
  const redirectUri = host.includes('service.npc.ac.th')
    ? 'https://service.npc.ac.th/npc_eleve_backend/api/auth/kc-callback'
    : `${protocol}://${host}/api/auth/kc-callback`;

  // Target frontend redirect URL
  const frontendOrigin = host.includes('service.npc.ac.th')
    ? 'https://service.npc.ac.th'
    : `${protocol}://${host.replace(':5000', '')}`;
  const targetRedirect = state.startsWith('http') ? state : `${frontendOrigin}${state.startsWith('/') ? state : '/' + state}`;

  if (!code) {
    return res.status(400).send(`
      <div style="font-family:sans-serif; text-align:center; padding-top:60px;">
        <h3>เกิดข้อผิดพลาด: ไม่พบ Authorization Code จาก Keycloak</h3>
        <p><a href="${targetRedirect}">กลับสู่หน้าหลัก</a></p>
      </div>
    `);
  }

  const clientId = process.env.KC_CLIENT_ID || 'apr-app';
  const clientSecret = process.env.KC_CLIENT_SECRET || 'okTBeJblJmeNL8szsuNija3t6OqkZSx9';
  const kcTokenUrl = 'https://service.npc.ac.th/realms/NPC-SSO/protocol/openid-connect/token';
  const kcUserInfoUrl = 'https://service.npc.ac.th/realms/NPC-SSO/protocol/openid-connect/userinfo';

  try {
    // A. Exchange code for access token
    const tokenParams = new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: clientId,
      client_secret: clientSecret,
      code: code,
      redirect_uri: redirectUri
    });

    const tokenRes = await fetch(kcTokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: tokenParams.toString()
    });

    const tokenData = await tokenRes.json();
    if (!tokenRes.ok || !tokenData.access_token) {
      console.error('Keycloak token exchange error:', tokenData);
      return res.status(500).send(`
        <div style="font-family:sans-serif; text-align:center; padding-top:60px;">
          <h3>ไม่สามารถยืนยันตัวตนกับ Keycloak ได้</h3>
          <p style="color:#ef4444;">${tokenData.error_description || tokenData.error || 'Token retrieval failed'}</p>
          <p><a href="${targetRedirect}">กลับสู่หน้าหลัก</a></p>
        </div>
      `);
    }

    const accessToken = tokenData.access_token;

    // B. Fetch user info
    const userRes = await fetch(kcUserInfoUrl, {
      headers: { 'Authorization': `Bearer ${accessToken}` }
    });
    const userInfo = await userRes.json();

    const email = (userInfo.email || userInfo.preferred_username || '').trim().toLowerCase();
    if (!email) {
      return res.status(400).send(`
        <div style="font-family:sans-serif; text-align:center; padding-top:60px;">
          <h3>ไม่สามารถระบุอีเมลผู้ใช้งานจากระบบได้</h3>
          <p><a href="${targetRedirect}">กลับสู่หน้าหลัก</a></p>
        </div>
      `);
    }

    // C. Lookup user in eleve_db users table
    let [rows] = await db.query('SELECT * FROM users WHERE email = ? OR username = ?', [email, email]);
    let user = rows[0];

    // If not found by email or username, try matching by Thai full name
    if (!user) {
      const first = (userInfo.given_name || userInfo.firstName || '').trim();
      const last = (userInfo.family_name || userInfo.lastName || '').trim();
      const full = (userInfo.name || `${first} ${last}`).trim();

      if (first || full) {
        const [allUsers] = await db.query('SELECT * FROM users');
        const normFull = normalizeThaiNameForSync(full);
        const normFirst = normalizeThaiNameForSync(first);
        const normLast = normalizeThaiNameForSync(last);

        for (const u of allUsers) {
          const uNorm = normalizeThaiNameForSync(u.fullName);
          if (normFull && uNorm === normFull) {
            user = u;
            break;
          }
          if (normFirst && normLast && normFirst.length >= 2 && normLast.length >= 2) {
            if (uNorm.includes(normFirst) && uNorm.includes(normLast)) {
              user = u;
              break;
            }
          }
        }
      }
    }

    // D. Auto-provision if user still doesn't exist
    if (!user) {
      const first = (userInfo.given_name || userInfo.firstName || '').trim();
      const last = (userInfo.family_name || userInfo.lastName || '').trim();
      const fullName = (userInfo.name || `${first} ${last}`).trim() || email;
      const position = userInfo.position ? (Array.isArray(userInfo.position) ? userInfo.position[0] : userInfo.position) : 'บุคลากร';
      const userId = crypto.randomUUID();
      const tempPass = bcrypt.hashSync(crypto.randomUUID(), 10);

      await db.query(
        'INSERT INTO users (userId, fullName, position, username, email, password, role, status, staffType) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [userId, fullName, position, email, email, tempPass, 'user', 'approved', 'ข้าราชการ']
      );

      const [newRows] = await db.query('SELECT * FROM users WHERE userId = ?', [userId]);
      user = newRows[0];
    } else if (!user.email) {
      // Update email in database if was missing
      await db.query('UPDATE users SET email = ? WHERE userId = ?', [email, user.userId]);
      user.email = email;
    }

    // E. Look up APR staff ID
    let aprStaffId = null;
    try {
      const [staffRows] = await db.query(
        'SELECT id FROM APR.staffs WHERE (staff_code = ? OR staff_code = ?) AND is_active = 1',
        [user.username, email]
      );
      if (staffRows.length > 0) aprStaffId = staffRows[0].id;
    } catch(e) {}

    // F. Construct user session object
    const userPayload = {
      userId: user.userId,
      fullName: user.fullName,
      position: user.position,
      username: user.username,
      email: user.email || email,
      role: user.role,
      lineUserId: user.lineUserId,
      staffType: user.staffType,
      aprStaffId: aprStaffId
    };

    // Auto sync LINE User ID to SmartFlow if available
    if (user.lineUserId && user.fullName) {
      syncUserLineIdToSmartFlow(user.fullName, user.lineUserId).catch(err => {
        console.error('[SmartFlow] Auto sync user lineId on SSO login error:', err.message);
      });
    }

    const userDataJson = JSON.stringify(userPayload);
    const srsUserDataJson = JSON.stringify({
      id: aprStaffId || user.userId,
      staff_code: user.email || user.username,
      full_name: user.fullName,
      role: user.role
    });

    // Send redirection page that writes localStorage and redirects back
    res.send(`
      <!DOCTYPE html>
      <html lang="th">
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>กำลังเข้าสู่ระบบ...</title>
        <style>
          body { font-family: 'Prompt', -apple-system, BlinkMacSystemFont, sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; background: #f8fafc; color: #1e293b; }
          .card { background: white; padding: 36px 44px; border-radius: 20px; box-shadow: 0 10px 30px -5px rgba(0,0,0,0.1); text-align: center; max-width: 90%; width: 360px; }
          .spinner { width: 44px; height: 44px; border: 4px solid #e2e8f0; border-top-color: #0284c7; border-radius: 50%; animation: spin 0.8s linear infinite; margin: 0 auto 16px; }
          @keyframes spin { to { transform: rotate(360deg); } }
        </style>
      </head>
      <body>
        <div class="card">
          <div class="spinner"></div>
          <h3 style="margin: 0 0 8px; font-weight: 700; color: #0f172a;">เข้าสู่ระบบสำเร็จ</h3>
          <p style="margin: 0; color: #64748b; font-size: 14px;">กำลังนำท่านเข้าสู่ระบบ...</p>
        </div>
        <script>
          try {
            const u = ${userDataJson};
            localStorage.setItem('currentUser', JSON.stringify(u));
            sessionStorage.setItem('currentUser', JSON.stringify(u));
            const srs = ${srsUserDataJson};
            localStorage.setItem('srs_user', JSON.stringify(srs));
          } catch(e) {
            console.error('Storage error:', e);
          }
          window.location.href = ${JSON.stringify(targetRedirect)};
        </script>
      </body>
      </html>
    `);
  } catch (err) {
    console.error('Keycloak callback error:', err);
    res.status(500).send(`
      <div style="font-family:sans-serif; text-align:center; padding-top:60px;">
        <h3>เกิดข้อผิดพลาดในการเชื่อมต่อ Keycloak SSO</h3>
        <p style="color:#ef4444;">${err.message}</p>
        <p><a href="${targetRedirect}">กลับสู่หน้าหลัก</a></p>
      </div>
    `);
  }
});


// Reset Password via Username & LINE User ID verification
app.post('/api/auth/reset-password', async (req, res) => {
  const { username, lineUserId, newPassword } = req.body;
  if (!username || !lineUserId || !newPassword) {
    return res.status(400).json({ success: false, message: 'กรุณากรอกข้อมูลให้ครบถ้วน' });
  }

  try {
    const [rows] = await db.query('SELECT * FROM users WHERE username = ?', [username]);
    if (rows.length === 0) {
      return res.json({ success: false, message: 'ไม่พบชื่อผู้ใช้นี้ในระบบ' });
    }

    const user = rows[0];
    
    if (!user.lineUserId || user.lineUserId.trim() === '') {
      return res.json({ 
        success: false, 
        message: 'บัญชีของคุณไม่มีข้อมูล LINE User ID ในระบบ กรุณาติดต่อผู้ดูแลระบบเพื่อรีเซ็ตรหัสผ่าน' 
      });
    }

    if (user.lineUserId.trim() !== lineUserId.trim()) {
      return res.json({ success: false, message: 'ข้อมูล LINE User ID ไม่ถูกต้อง' });
    }

    // Hash the new password and update
    const hashedPassword = bcrypt.hashSync(newPassword, 10);
    await db.query('UPDATE users SET password = ? WHERE userId = ?', [hashedPassword, user.userId]);

    res.json({ success: true, message: 'รีเซ็ตรหัสผ่านใหม่สำเร็จแล้ว สามารถเข้าสู่ระบบได้ทันที' });
  } catch (error) {
    console.error('Reset password error:', error.message);
    res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาดภายในระบบ: ' + error.message });
  }
});


// Endpoint to fetch APR staff ID dynamically (fallback for users logged in prior to updates)
app.get('/api/auth/get-apr-id', async (req, res) => {
  const { username } = req.query;
  if (!username) {
    return res.status(400).json({ success: false, message: 'กรุณาระบุ username' });
  }

  let aprStaffId = null;
  try {
    const [staffRows] = await db.query('SELECT id FROM APR.staffs WHERE staff_code = ? AND is_active = 1', [username]);
    if (staffRows.length > 0) {
      aprStaffId = staffRows[0].id;
    }
  } catch (err) {
    try {
      const [staffRows] = await db.query('SELECT id FROM srs_db.staffs WHERE staff_code = ? AND is_active = 1', [username]);
      if (staffRows.length > 0) {
        aprStaffId = staffRows[0].id;
      }
    } catch (err2) {
      console.error('Failed to look up staff ID in APR or srs_db:', err2.message);
    }
  }

  res.json({ success: true, aprStaffId });
});

// 2. User Management (Admin Only)
app.get('/api/users', async (req, res) => {
  try {
    const [rows] = await db.query('SELECT userId, fullName, position, username, email, role, status, lineUserId, staffType, createdAt FROM users ORDER BY createdAt DESC');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/users/:userId', async (req, res) => {
  const { userId } = req.params;
  const { fullName, position, password, role, staffType, lineUserId, email } = req.body;
  try {
    if (password && password.trim() !== '') {
      const hashedPassword = bcrypt.hashSync(password, 10);
      await db.query(
        'UPDATE users SET fullName = ?, position = ?, password = ?, role = ?, staffType = ?, lineUserId = ?, email = ? WHERE userId = ?',
        [fullName, position, hashedPassword, role, staffType, lineUserId, email || null, userId]
      );
    } else {
      await db.query(
        'UPDATE users SET fullName = ?, position = ?, role = ?, staffType = ?, lineUserId = ?, email = ? WHERE userId = ?',
        [fullName, position, role, staffType, lineUserId, email || null, userId]
      );
    }
    res.json({ success: true, message: 'อัปเดตข้อมูลสำเร็จ' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.delete('/api/users/:userId', async (req, res) => {
  const { userId } = req.params;
  try {
    await db.query('DELETE FROM users WHERE userId = ?', [userId]);
    res.json({ success: true, message: 'ลบผู้ใช้สำเร็จ' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.post('/api/users/approve/:userId', async (req, res) => {
  const { userId } = req.params;
  try {
    await db.query("UPDATE users SET status = 'approved' WHERE userId = ?", [userId]);
    res.json({ success: true, message: 'อนุมัติผู้ใช้สำเร็จ' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Add new user manually by admin
app.post('/api/users', async (req, res) => {
  const { fullName, position, username, email, password, role, status, staffType, lineUserId } = req.body;
  if (!fullName || !position || !username || !password) {
    return res.status(400).json({ success: false, message: 'กรุณากรอกข้อมูลที่จำเป็นให้ครบถ้วน' });
  }

  try {
    const [exists] = await db.query('SELECT userId FROM users WHERE username = ?', [username]);
    if (exists.length > 0) {
      return res.json({ success: false, message: 'ชื่อผู้ใช้งานนี้มีอยู่แล้วในระบบ' });
    }

    const userId = crypto.randomUUID();
    const hashedPassword = bcrypt.hashSync(password, 10);
    await db.query(
      'INSERT INTO users (userId, fullName, position, username, email, password, role, status, lineUserId, staffType) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [userId, fullName, position, username, email || null, hashedPassword, role || 'user', status || 'approved', lineUserId || null, staffType || null]
    );

    res.json({ success: true, message: 'เพิ่มผู้ใช้งานใหม่สำเร็จ' });
  } catch (error) {
    console.error('Create user error:', error.message);
    res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาดภายในระบบ: ' + error.message });
  }
});



// Helper for Thai name normalization for email sync
function normalizeThaiNameForSync(str) {
  if (!str) return '';
  let s = String(str)
    .replace(/[​-‍﻿]/g, '')
    .trim();
  // Strip common Thai titles at beginning
  const titleRegex = /^(นาย|นางสาว|นาง|ว่าที่\s*ร้อยตรี|ว่าที่\s*ร\.ต\.|ว่าที่\s*ร\.ต\.หญิง|อาจารย์|ครู|ดร\.|ผศ\.|รศ\.)\s*/i;
  s = s.replace(titleRegex, '');
  // Remove spaces, dots, dashes
  return s.replace(/[\s\.\-_]/g, '').toLowerCase();
}

// Endpoint: Sync emails from npcjob database
app.post('/api/users/sync-emails-from-npcjob', async (req, res) => {
  try {
    // 1. Ensure email column exists in users table
    try {
      const [cols] = await db.query("SHOW COLUMNS FROM users LIKE 'email'");
      if (cols.length === 0) {
        await db.query("ALTER TABLE users ADD COLUMN email VARCHAR(150) DEFAULT NULL AFTER username");
      }
    } catch (colErr) {
      console.warn("Notice checking/adding email column in users table:", colErr.message);
    }

    // 2. Fetch users from npcjob (Direct DB query or fallback to local SQL backup file)
    let npcJobUsers = [];
    try {
      const [rows] = await db.query(
        'SELECT id, prefix, firstname, lastname, username AS email, staff_type, line_user_id FROM npcjob.users WHERE username LIKE "%@%"'
      );
      npcJobUsers = rows;
    } catch (dbErr) {
      console.warn('Could not query npcjob DB directly, trying SQL backup file fallback:', dbErr.message);
      const backupPath = path.join('C:', 'xampp', 'htdocs', 'npcjob', 'database_backup_closed_20260628_151124.sql');
      if (fs.existsSync(backupPath)) {
        const fileData = fs.readFileSync(backupPath, 'utf8');
        const regex = /\('(\d+)',\s*'([^']*)',\s*'([^']*)',\s*'([^']*)',\s*'([^']*)',\s*'([^']*)',\s*'([^']*)',\s*'([^']*)',\s*'([^']*)',\s*([^,]*),\s*([^,]*),\s*([^,]*),\s*([^,]*),\s*(?:'([^']*)'|NULL)\)/g;
        let match;
        while ((match = regex.exec(fileData)) !== null) {
          if (match[5] && match[5].includes('@')) {
            npcJobUsers.push({
              id: match[1],
              prefix: match[2],
              firstname: match[3],
              lastname: match[4],
              email: match[5],
              staff_type: match[8],
              line_user_id: match[14] || null
            });
          }
        }
      }
      if (npcJobUsers.length === 0) {
        return res.status(500).json({
          success: false,
          message: 'ไม่สามารถดึงข้อมูลจากระบบ npcjob ได้: ' + dbErr.message
        });
      }
    }

    // 3. Fetch all current users in eleve_db
    const [eleveUsers] = await db.query(
      'SELECT userId, fullName, position, username, email, lineUserId, staffType FROM users'
    );

    const matchedList = [];
    const unmatchedNpcJob = [];
    const usedEleveUserIds = new Set();

    // 4. Match npcJobUsers with eleveUsers
    for (const npc of npcJobUsers) {
      const npcFirst = (npc.firstname || '').trim();
      const npcLast = (npc.lastname || '').trim();
      const npcPrefix = (npc.prefix || '').trim();
      const npcFull = `${npcPrefix}${npcFirst} ${npcLast}`.trim();
      const npcEmail = (npc.email || '').trim().toLowerCase();

      const npcFirstNorm = normalizeThaiNameForSync(npcFirst);
      const npcLastNorm = normalizeThaiNameForSync(npcLast);
      const npcFullNorm = normalizeThaiNameForSync(`${npcFirst}${npcLast}`);

      let matchedUser = null;

      // Find match in eleveUsers
      for (const eu of eleveUsers) {
        const euNorm = normalizeThaiNameForSync(eu.fullName);
        const euEmail = (eu.email || '').trim().toLowerCase();
        const euUser = (eu.username || '').trim().toLowerCase();

        // Check 1: Normalized full name exact match
        if (npcFullNorm && euNorm === npcFullNorm) {
          matchedUser = eu;
          break;
        }

        // Check 2: Firstname and Lastname both contained in euNorm
        if (npcFirstNorm && npcLastNorm && npcFirstNorm.length >= 2 && npcLastNorm.length >= 2) {
          if (euNorm.includes(npcFirstNorm) && euNorm.includes(npcLastNorm)) {
            matchedUser = eu;
            break;
          }
        }

        // Check 3: Email exact match with username or existing email
        if (npcEmail && (euEmail === npcEmail || euUser === npcEmail)) {
          matchedUser = eu;
          break;
        }
      }

      if (matchedUser) {
        usedEleveUserIds.add(matchedUser.userId);
        // Direct DB update for matched user
        await db.query(
          `UPDATE users SET 
             email = ?,
             lineUserId = CASE WHEN (lineUserId IS NULL OR lineUserId = '') AND ? IS NOT NULL THEN ? ELSE lineUserId END
           WHERE userId = ?`,
          [npc.email.trim(), npc.line_user_id || null, npc.line_user_id || null, matchedUser.userId]
        );

        matchedList.push({
          userId: matchedUser.userId,
          eleveFullName: matchedUser.fullName,
          npcFullName: npcFull,
          email: npc.email.trim(),
          lineSynced: !matchedUser.lineUserId && !!npc.line_user_id
        });
      } else {
        // Collect unmatched users in npcjob so system can alert the admin
        unmatchedNpcJob.push({
          id: npc.id,
          prefix: npcPrefix,
          firstname: npcFirst,
          lastname: npcLast,
          fullName: npcFull,
          email: npc.email.trim(),
          staffType: npc.staff_type || '-',
          reason: 'ไม่พบชื่อและนามสกุลนี้ในฐานข้อมูลระบบการลา'
        });
      }
    }

    // 5. Query eleve users that still have no email
    const [unmatchedEleveRows] = await db.query(
      'SELECT userId, fullName, username, position, staffType FROM users WHERE email IS NULL OR email = ""'
    );

    res.json({
      success: true,
      message: 'ตรวจสอบและซิงค์ข้อมูลอีเมลเรียบร้อยแล้ว',
      totalNpcJob: npcJobUsers.length,
      matchedCount: matchedList.length,
      matchedList: matchedList,
      unmatchedNpcJob: unmatchedNpcJob,
      unmatchedEleve: unmatchedEleveRows
    });
  } catch (err) {
    console.error('Error syncing emails from npcjob:', err);
    res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาดในการซิงค์ข้อมูล: ' + err.message });
  }
});

// Import users from Excel
app.post('/api/users/import', async (req, res) => {
  const usersArray = req.body;
  if (!Array.isArray(usersArray)) {
    return res.status(400).json({ success: false, message: 'ข้อมูลไม่ถูกต้อง' });
  }

  try {
    const [existingRows] = await db.query('SELECT username FROM users');
    const existingUsers = existingRows.map(r => r.username);
    
    let addedCount = 0;
    let skippedCount = 0;

    for (const u of usersArray) {
      if (u.username && !existingUsers.includes(u.username)) {
        const userId = crypto.randomUUID();
        const hashedPassword = bcrypt.hashSync(String(u.password || '123456'), 10);
        await db.query(
          'INSERT INTO users (userId, fullName, position, username, password, role, status, lineUserId, staffType) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [userId, u.fullName || '', u.position || '', u.username, hashedPassword, 'user', 'approved', '', u.staffType || u.ประเภท || u.type || null]
        );
        addedCount++;
      } else {
        skippedCount++;
      }
    }
    res.json({ success: true, message: `นำเข้าสำเร็จ! เพิ่ม ${addedCount}, ข้าม ${skippedCount}` });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 3. Leave Requests Routes

// Submit Leave Request
app.post('/api/leaves', async (req, res) => {
  const leaveData = req.body;
  try {
    const leaveId = crypto.randomUUID();
    const signatureUrl = saveSignature(leaveData.signatureDataUrl, `sig_${leaveId}`);
    
    const todayThai = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
    const requestDate = (leaveData.submittedByAdmin && leaveData.requestDate)
      ? normalizeDateToAD(leaveData.requestDate)
      : todayThai;
    const startDate = normalizeDateToAD(leaveData.startDate);
    const endDate = normalizeDateToAD(leaveData.endDate);
    const lastLeaveStartDate = normalizeDateToAD(leaveData.lastLeaveStartDate) || null;
    const lastLeaveEndDate = normalizeDateToAD(leaveData.lastLeaveEndDate) || null;
    
    await db.query(
      `INSERT INTO leave_data (
        leaveId, userId, fullName, position, schoolName, requestDate, leaveType, reason,
        startDate, endDate, totalDays, lastLeaveType, lastLeaveStartDate, lastLeaveEndDate,
        lastLeaveTotalDays, contactAddress, contactPhone, signatureUrl, status,
        teacherName, subject
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        leaveId,
        leaveData.currentUser.userId,
        leaveData.currentUser.fullName,
        leaveData.currentUser.position,
        leaveData.schoolName,
        requestDate,
        leaveData.leaveType,
        leaveData.reason,
        startDate,
        endDate,
        leaveData.totalDays,
        leaveData.lastLeaveType || '',
        lastLeaveStartDate,
        lastLeaveEndDate,
        leaveData.lastLeaveTotalDays || 0,
        leaveData.contactAddress,
        leaveData.contactPhone,
        signatureUrl,
        'รอการอนุมัติ',
        leaveData.teacherName,
        leaveData.subject
      ]
    );

    // Notify LINE Admin Group if configured
    const adminGroupId = await getSettingValue('adminGroupId');
    if (adminGroupId) {
      let finalFrontendUrl = leaveData.frontendUrl || 'https://service.npc.ac.th/npc_hr/';
      if (!finalFrontendUrl.endsWith('/')) {
        finalFrontendUrl += '/';
      }
      const flexMessage = {
        "type": "bubble",
        "header": { "type": "box", "layout": "vertical", "contents": [{ "type": "text", "text": "🔔 มีคำขอลาใหม่", "weight": "bold", "size": "lg", "color": "#1DB446" }] },
        "body": {
          "type": "box", "layout": "vertical", "contents": [
            { "type": "box", "layout": "baseline", "margin": "md", "contents": [{ "type": "text", "text": "ผู้ขอ:", "color": "#aaaaaa", "size": "sm", "flex": 2 }, { "type": "text", "text": leaveData.currentUser.fullName + (leaveData.submittedByAdmin ? ` (แอดมินยื่นแทนโดย ${leaveData.submittedByAdmin})` : ''), "wrap": true, "color": "#666666", "size": "sm", "flex": 5 }] },
            { "type": "box", "layout": "baseline", "margin": "md", "contents": [{ "type": "text", "text": "ประเภท:", "color": "#aaaaaa", "size": "sm", "flex": 2 }, { "type": "text", "text": leaveData.leaveType, "wrap": true, "color": "#666666", "size": "sm", "flex": 5 }] },
            { "type": "box", "layout": "baseline", "margin": "md", "contents": [{ "type": "text", "text": "วันที่:", "color": "#aaaaaa", "size": "sm", "flex": 2 }, { "type": "text", "text": `${leaveData.startDate} ถึง ${leaveData.endDate}`, "wrap": true, "color": "#666666", "size": "sm", "flex": 5 }] },
            { "type": "box", "layout": "baseline", "margin": "md", "contents": [{ "type": "text", "text": "รวม:", "color": "#aaaaaa", "size": "sm", "flex": 2 }, { "type": "text", "text": `${leaveData.totalDays} วัน`, "wrap": true, "color": "#666666", "size": "sm", "flex": 5 }] }
          ]
        },
        "footer": {
          "type": "box", "layout": "vertical", "contents": [
            { "type": "button", "style": "primary", "color": "#2E3A59", "action": { "type": "uri", "label": "ตรวจสอบ / อนุมัติ", "uri": `${finalFrontendUrl}index.html?page=approval-page` } }
          ]
        }
      };
      await sendLineFlexMessage(adminGroupId, flexMessage, "มีคำขอลาใหม่รออนุมัติ");
    }

    res.json({ success: true, message: 'ยื่นใบลาสำเร็จ' });
  } catch (error) {
    console.error('Submit leave error:', error.message);
    res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาด: ' + error.message });
  }
});

// Get Leave History
app.post('/api/leaves/history', async (req, res) => {
  const { role, userId, filterUserId, filterStartDate, filterEndDate, fiscalYear } = req.body;
  try {
    let query = 'SELECT * FROM leave_data WHERE 1=1';
    const params = [];

    if (role !== 'admin') {
      const userIds = await getUserIdsForUser(userId);
      query += ` AND userId IN (${userIds.map(() => '?').join(', ')})`;
      params.push(...userIds);
    } else if (filterUserId && filterUserId !== 'all') {
      const userIds = await getUserIdsForUser(filterUserId);
      query += ` AND userId IN (${userIds.map(() => '?').join(', ')})`;
      params.push(...userIds);
    }

    let startLimit = filterStartDate;
    let endLimit = filterEndDate;

    if (!startLimit && !endLimit && fiscalYear && !isNaN(parseInt(fiscalYear))) {
      const targetFY_BE = parseInt(fiscalYear);
      const targetFY_AD = targetFY_BE - 543;
      startLimit = `${targetFY_AD - 1}-10-01`;
      endLimit = `${targetFY_AD}-09-30`;
    }

    if (startLimit) {
      query += ' AND startDate >= ?';
      params.push(normalizeDateToAD(startLimit));
    }
    if (endLimit) {
      query += ' AND startDate <= ?';
      params.push(normalizeDateToAD(endLimit));
    }

    query += ' ORDER BY requestDate DESC, createdAt DESC, startDate DESC';
    const [rows] = await db.query(query, params);
    
    // Normalize date outputs
    rows.forEach(r => {
      if (r.requestDate) r.requestDate = normalizeDateToAD(r.requestDate);
      if (r.startDate) r.startDate = normalizeDateToAD(r.startDate);
      if (r.endDate) r.endDate = normalizeDateToAD(r.endDate);
      if (r.lastLeaveStartDate) r.lastLeaveStartDate = normalizeDateToAD(r.lastLeaveStartDate);
      if (r.lastLeaveEndDate) r.lastLeaveEndDate = normalizeDateToAD(r.lastLeaveEndDate);
    });
    
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Parse Google Visualization Date format: Date(year, month, day) or string
function parseGoogleSheetDate(val) {
  if (!val) return null;
  if (typeof val === 'string' && val.startsWith('Date(')) {
    const parts = val.replace('Date(', '').replace(')', '').split(',');
    let year = parseInt(parts[0]);
    if (year > 2400) year -= 543; // Convert BE year to AD
    const month = parseInt(parts[1]) + 1; // 0-indexed to 1-indexed
    const day = parseInt(parts[2]);
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  const d = new Date(val);
  if (!isNaN(d.getTime())) {
    return d.toISOString().split('T')[0];
  }
  return null;
}

// Sync missing leave data from Google Sheets into MySQL
let isSheetsSyncing = false;
async function syncLeaveDataFromSheets() {
  if (isSheetsSyncing) {
    console.log('[SheetsSync] Skipping overlapping sync run.');
    return { success: true, skipped: true, insertedLeaves: 0, updatedLeaves: 0 };
  }
  isSheetsSyncing = true;
  try {
  const SPREADSHEET_ID = '1umPxyEeETaaZH35OqRSpJYv215ku1RhI7hZc82_O8sA';
  const url = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:json&sheet=LeaveData&headers=1`;
  console.log('[SheetsSync] Fetching LeaveData from Google Sheet...');
  const response = await fetchWithTimeout(url, {}, 20000);
  if (!response.ok) throw new Error(`Google Sheets fetch failed: ${response.statusText}`);
  const text = await response.text();
  const jsonStart = text.indexOf('google.visualization.Query.setResponse(');
  if (jsonStart === -1) throw new Error('Invalid Google Sheets response');
  const jsonStr = text.substring(jsonStart + 'google.visualization.Query.setResponse('.length, text.length - 2);
  const data = JSON.parse(jsonStr);
  const rows = data.table.rows.map(r => r.c.map(c => c ? (c.v !== undefined ? c.v : null) : null));

  let insertedCount = 0;
  let updatedCount = 0;
  const insertedItems = [];

  for (const row of rows) {
    const leaveId = row[0] ? String(row[0]) : null;
    const userId = row[1] ? String(row[1]) : null;
    if (!leaveId || !userId) continue;

    const fullName = row[2] ? String(row[2]) : '';
    const position = row[3] ? String(row[3]) : '';
    const schoolName = row[4] ? String(row[4]) : 'วิทยาลัยสารพัดช่างน่าน';
    const requestDate = parseGoogleSheetDate(row[5]);
    const leaveType = row[6] ? String(row[6]) : '';
    const reason = row[7] ? String(row[7]) : '';
    const startDate = parseGoogleSheetDate(row[8]);
    const endDate = parseGoogleSheetDate(row[9]);
    const totalDays = row[10] !== null ? parseFloat(row[10]) : 0;
    const lastLeaveType = row[11] ? String(row[11]) : null;
    const lastLeaveStartDate = parseGoogleSheetDate(row[12]);
    const lastLeaveEndDate = parseGoogleSheetDate(row[13]);
    const lastLeaveTotalDays = row[14] !== null ? parseFloat(row[14]) : 0;
    const contactAddress = row[15] ? String(row[15]) : '';
    const contactPhone = row[16] ? String(row[16]) : '';
    const signatureUrl = row[17] ? String(row[17]) : '';
    const status = row[18] ? String(row[18]) : 'รอการอนุมัติ';
    const approverComment = row[19] ? String(row[19]) : null;
    const approverSignatureUrl = row[20] ? String(row[20]) : null;
    const approverName = row[21] ? String(row[21]) : null;
    const approverPosition = row[22] ? String(row[22]) : null;
    const approvalDate = row[23] ? String(row[23]) : null;
    const pdfUrl = row[24] ? String(row[24]) : null;
    const teacherName = row[25] ? String(row[25]) : '';
    const subject = row[26] ? String(row[26]) : '';

    const [exists] = await db.query('SELECT leaveId, status FROM leave_data WHERE leaveId = ?', [leaveId]);
    if (exists.length === 0) {
      await db.query(
        `INSERT INTO leave_data (
          leaveId, userId, fullName, position, schoolName, requestDate, leaveType, reason,
          startDate, endDate, totalDays, lastLeaveType, lastLeaveStartDate, lastLeaveEndDate,
          lastLeaveTotalDays, contactAddress, contactPhone, signatureUrl, status,
          approverComment, approverSignatureUrl, approverName, approverPosition, approvalDate, pdfUrl,
          teacherName, subject
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          leaveId, userId, fullName, position, schoolName, requestDate, leaveType, reason,
          startDate, endDate, totalDays, lastLeaveType, lastLeaveStartDate, lastLeaveEndDate,
          lastLeaveTotalDays, contactAddress, contactPhone, signatureUrl, status,
          approverComment, approverSignatureUrl, approverName, approverPosition, approvalDate, pdfUrl,
          teacherName, subject
        ]
      );
      insertedCount++;
      insertedItems.push({ leaveId, fullName, startDate, leaveType, status });
    } else if (exists[0].status !== status && (status === 'อนุมัติ' || status === 'ไม่อนุมัติ')) {
      await db.query(
        `UPDATE leave_data SET status = ?, approverName = ?, approverPosition = ?, approvalDate = ?, pdfUrl = ? WHERE leaveId = ?`,
        [status, approverName, approverPosition, approvalDate, pdfUrl, leaveId]
      );
      updatedCount++;
    }
  }

  console.log(`[SheetsSync] Completed. Inserted: ${insertedCount}, Updated: ${updatedCount}`);
  return { success: true, insertedLeaves: insertedCount, updatedLeaves: updatedCount, totalRows: rows.length, insertedItems };
  } finally {
    isSheetsSyncing = false;
  }
}

// Endpoint: Manual trigger sync leave data from Google Sheets
app.all('/api/admin/sync-sheets', async (req, res) => {
  try {
    const result = await syncLeaveDataFromSheets();
    res.json(result);
  } catch (err) {
    console.error('[SheetsSync] Error:', err.message);
    res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาดในการซิงค์: ' + err.message });
  }
});

// Get Last Approved Leave for a User in the Fiscal Year
app.get('/api/leaves/last-approved/:userId', async (req, res) => {
  const { userId } = req.params;
  const rawBeforeDate = req.query.beforeDate || req.query.date || new Date().toISOString().split('T')[0];
  const excludeLeaveId = req.query.excludeLeaveId || req.query.leaveId;
  const reqFiscalYear = req.query.fiscalYear;

  try {
    const fyRange = reqFiscalYear ? getFiscalYearRange(reqFiscalYear) : getFiscalYearRange(rawBeforeDate);
    const adBeforeDate = normalizeDateToAD(rawBeforeDate);

    let maxDateAD = fyRange.fiscalEndAD;
    if (adBeforeDate && adBeforeDate <= fyRange.fiscalEndAD) {
      maxDateAD = adBeforeDate;
    }

    let maxDateBE = fyRange.fiscalEndBE;
    const matchBE = maxDateAD.match(/^(\d{4})-(.*)$/);
    if (matchBE) {
      maxDateBE = `${parseInt(matchBE[1]) + 543}-${matchBE[2]}`;
    }

    const userIds = await getUserIdsForUser(userId);
    let query = `
      SELECT leaveId, leaveType, startDate, endDate, totalDays 
      FROM leave_data 
      WHERE userId IN (${userIds.map(() => '?').join(', ')}) 
        AND status = 'อนุมัติ' 
        AND (
          (startDate >= ? AND startDate <= ?) OR
          (startDate >= ? AND startDate <= ?)
        )
    `;
    const params = [...userIds, fyRange.fiscalStartAD, maxDateAD, fyRange.fiscalStartBE, maxDateBE];

    if (excludeLeaveId) {
      query += ' AND leaveId != ?';
      params.push(excludeLeaveId);
    }

    query += ' ORDER BY startDate DESC, createdAt DESC LIMIT 1';

    const [rows] = await db.query(query, params);
    if (rows.length > 0) {
      const leave = rows[0];
      if (leave.startDate) leave.startDate = normalizeDateToAD(leave.startDate);
      if (leave.endDate) leave.endDate = normalizeDateToAD(leave.endDate);
      res.json(leave);
    } else {
      res.json(null);
    }
  } catch (err) {
    console.error('Error fetching last approved leave:', err);
    res.status(500).json({ error: err.message });
  }
});

// Get Leave Statistics for a User in the Fiscal Year
app.get('/api/leaves/stats/:userId', async (req, res) => {
  const { userId } = req.params;
  const rawBeforeDate = req.query.beforeDate || new Date().toISOString().split('T')[0];
  const excludeLeaveId = req.query.excludeLeaveId || req.query.leaveId;
  const reqFiscalYear = req.query.fiscalYear;
  
  try {
    // Determine the fiscal year range from either explicit fiscalYear or beforeDate
    const fyRange = reqFiscalYear ? getFiscalYearRange(reqFiscalYear) : getFiscalYearRange(rawBeforeDate);
    const adBeforeDate = normalizeDateToAD(rawBeforeDate);

    // Filter up to beforeDate (or fiscal year end date, whichever comes first)
    let maxDateAD = fyRange.fiscalEndAD;
    if (adBeforeDate && adBeforeDate <= fyRange.fiscalEndAD) {
      maxDateAD = adBeforeDate;
    }

    let maxDateBE = fyRange.fiscalEndBE;
    const matchBE = maxDateAD.match(/^(\d{4})-(.*)$/);
    if (matchBE) {
      maxDateBE = `${parseInt(matchBE[1]) + 543}-${matchBE[2]}`;
    }

    // Fetch all approved leaves for the user in this fiscal year up to beforeDate (excluding this leave if specified)
    const userIds = await getUserIdsForUser(userId);
    let query = `
      SELECT leaveId, leaveType, totalDays, startDate 
      FROM leave_data 
      WHERE userId IN (${userIds.map(() => '?').join(', ')}) 
        AND status = 'อนุมัติ' 
        AND (
          (startDate >= ? AND startDate <= ?) OR
          (startDate >= ? AND startDate <= ?)
        )
    `;
    const params = [...userIds, fyRange.fiscalStartAD, maxDateAD, fyRange.fiscalStartBE, maxDateBE];

    if (excludeLeaveId) {
      query += ' AND leaveId != ?';
      params.push(excludeLeaveId);
    }

    const [rows] = await db.query(query, params);

    const stats = {
      "ป่วย": { count: 0, days: 0 },
      "กิจ": { count: 0, days: 0 },
      "คลอด": { count: 0, days: 0 },
      "fiscalYear": fyRange.fiscalYearBE,
      "fiscalStart": fyRange.fiscalStartAD,
      "fiscalEnd": fyRange.fiscalEndAD
    };

    rows.forEach(row => {
      const type = (row.leaveType || '').trim();
      const days = parseFloat(row.totalDays) || 0;
      if (type === 'ลาป่วย') {
        stats["ป่วย"].count += 1;
        stats["ป่วย"].days += days;
      } else if (type === 'ลากิจส่วนตัว' || type === 'ลากิจ') {
        stats["กิจ"].count += 1;
        stats["กิจ"].days += days;
      } else if (type === 'ลาคลอดบุตร' || type === 'ลาคลอด') {
        stats["คลอด"].count += 1;
        stats["คลอด"].days += days;
      }
    });

    res.json(stats);
  } catch (err) {
    console.error('Error fetching leave stats:', err);
    res.status(500).json({ error: err.message });
  }
});

// Get Pending Leaves (Admin)
app.get('/api/leaves/pending', async (req, res) => {
  try {
    const [rows] = await db.query("SELECT * FROM leave_data WHERE status = 'รอการอนุมัติ' ORDER BY createdAt ASC");
    rows.forEach(r => {
      if (r.requestDate) r.requestDate = normalizeDateToAD(r.requestDate);
      if (r.startDate) r.startDate = normalizeDateToAD(r.startDate);
      if (r.endDate) r.endDate = normalizeDateToAD(r.endDate);
      if (r.lastLeaveStartDate) r.lastLeaveStartDate = normalizeDateToAD(r.lastLeaveStartDate);
      if (r.lastLeaveEndDate) r.lastLeaveEndDate = normalizeDateToAD(r.lastLeaveEndDate);
    });
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get Specific Leave Request
app.get('/api/leaves/:leaveId', async (req, res) => {
  const { leaveId } = req.params;
  try {
    const [rows] = await db.query("SELECT * FROM leave_data WHERE leaveId = ?", [leaveId]);
    if (rows.length > 0) {
      const leave = rows[0];
      if (leave.requestDate) leave.requestDate = normalizeDateToAD(leave.requestDate);
      if (leave.startDate) leave.startDate = normalizeDateToAD(leave.startDate);
      if (leave.endDate) leave.endDate = normalizeDateToAD(leave.endDate);
      if (leave.lastLeaveStartDate) leave.lastLeaveStartDate = normalizeDateToAD(leave.lastLeaveStartDate);
      if (leave.lastLeaveEndDate) leave.lastLeaveEndDate = normalizeDateToAD(leave.lastLeaveEndDate);
      res.json(leave);
    } else {
      res.status(404).json({ message: 'ไม่พบใบลา' });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Process/Approve Leave Request
app.post('/api/leaves/approve', async (req, res) => {
  const { leaveId, status, comment, adminSignature, adminUser, frontendUrl } = req.body;
  try {
    const [leaveRows] = await db.query('SELECT * FROM leave_data WHERE leaveId = ?', [leaveId]);
    if (leaveRows.length === 0) {
      return res.json({ success: false, message: 'ไม่พบข้อมูลใบลา' });
    }

    const leave = leaveRows[0];
    const adminSignatureUrl = saveSignature(adminSignature, `adminsig_${leaveId}`);
    const approvalDate = new Date().toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric' });
    
    // In our system, the pdfUrl is a printable template served by the frontend.
    // e.g. https://service.npc.ac.th/npc_hr/print_template.html?leaveId=xxxx
    const finalFrontendUrl = frontendUrl || 'https://service.npc.ac.th/npc_hr/';
    const pdfPrintUrl = `${finalFrontendUrl}print_template.html?leaveId=${leaveId}`;

    await db.query(
      `UPDATE leave_data SET 
        status = ?, 
        approverComment = ?, 
        approverSignatureUrl = ?, 
        approverName = ?, 
        approverPosition = ?, 
        approvalDate = ?,
        pdfUrl = ?
      WHERE leaveId = ?`,
      [status, comment || '', adminSignatureUrl, adminUser.fullName, adminUser.position, approvalDate, pdfPrintUrl, leaveId]
    );

    // Notify user via LINE bot
    const [userRows] = await db.query('SELECT lineUserId FROM users WHERE userId = ?', [leave.userId]);
    if (userRows.length > 0 && userRows[0].lineUserId) {
      const lineUserId = userRows[0].lineUserId;
      const emoji = status === 'อนุมัติ' ? '✅' : '❌';
      let msg = `${emoji} ผลการพิจารณาใบลา\nประเภท: ${leave.leaveType}\nผลลัพธ์: ${status}\nโดย: ${adminUser.fullName}`;
      if (status === 'อนุมัติ') {
        msg += `\n\n📄 พิมพ์เอกสารใบลาได้ที่นี่: ${pdfPrintUrl}`;
      } else if (comment) {
        msg += `\nเหตุผล: ${comment}`;
      }
      await sendLinePushMessage(lineUserId, msg);
    }

    res.json({ success: true, message: `ดำเนินการ '${status}' เรียบร้อย`, pdfUrl: pdfPrintUrl });
  } catch (error) {
    console.error('Approve error:', error.message);
    res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาด: ' + error.message });
  }
});

// Cancel Leave Request (by User)
app.post('/api/leaves/cancel', async (req, res) => {
  const { leaveId, userId } = req.body;
  try {
    const [rows] = await db.query('SELECT * FROM leave_data WHERE leaveId = ?', [leaveId]);
    if (rows.length === 0) {
      return res.json({ success: false, message: 'ไม่พบข้อมูลใบลา' });
    }

    const leave = rows[0];
    if (String(leave.userId) !== String(userId)) {
      return res.json({ success: false, message: 'คุณไม่มีสิทธิ์ยกเลิกใบลาของคนอื่น' });
    }

    const [result] = await db.query(
      "UPDATE leave_data SET status = 'ยกเลิกโดยผู้ใช้' WHERE leaveId = ? AND status = 'รอการอนุมัติ'",
      [leaveId]
    );

    if (result.affectedRows === 0) {
      return res.json({ success: false, message: 'ไม่สามารถยกเลิกได้ เนื่องจากสถานะถูกเปลี่ยนไปแล้วหรือไม่มีสิทธิ์' });
    }

    // Notify LINE Admin
    const adminGroupId = await getSettingValue('adminGroupId');
    if (adminGroupId) {
      await sendLinePushMessage(adminGroupId, `⚠️ มีการยกเลิกใบลา\n👤 ${leave.fullName}\n❌ ยกเลิกการลา: ${leave.leaveType}`);
    }

    res.json({ success: true, message: 'ยกเลิกรายการสำเร็จ' });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// Delete Leave History (Admin)
app.delete('/api/leaves/:leaveId', async (req, res) => {
  const { leaveId } = req.params;
  try {
    const [rows] = await db.query('SELECT signatureUrl, approverSignatureUrl FROM leave_data WHERE leaveId = ?', [leaveId]);
    if (rows.length === 0) {
      return res.json({ success: false, message: 'ไม่พบรายการที่ต้องการลบ' });
    }

    const leave = rows[0];
    // Delete files locally
    deleteFile(leave.signatureUrl);
    deleteFile(leave.approverSignatureUrl);

    // Delete row
    await db.query('DELETE FROM leave_data WHERE leaveId = ?', [leaveId]);
    res.json({ success: true, message: 'ลบข้อมูลสำเร็จ' });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// 4. Dashboard Stats Route
app.get('/api/dashboard', async (req, res) => {
  const { userId, role } = req.query;
  const isAdmin = role === 'admin';

  try {
    let fiscalStartAD, fiscalEndAD, fiscalStartBE, fiscalEndBE;

    const reqFiscalYear = req.query.fiscalYear;
    if (reqFiscalYear && !isNaN(parseInt(reqFiscalYear))) {
      const targetFY_BE = parseInt(reqFiscalYear);
      const targetFY_AD = targetFY_BE - 543;
      fiscalStartAD = `${targetFY_AD - 1}-10-01`;
      fiscalEndAD = `${targetFY_AD}-09-30`;
      fiscalStartBE = `${targetFY_BE - 1}-10-01`;
      fiscalEndBE = `${targetFY_BE}-09-30`;
    } else {
      const [defaultSetting] = await db.query('SELECT settingValue FROM settings WHERE settingKey = "default_fiscal_year"');
      if (defaultSetting && defaultSetting.length > 0 && defaultSetting[0].settingValue) {
        const targetFY_BE = parseInt(defaultSetting[0].settingValue);
        const targetFY_AD = targetFY_BE - 543;
        fiscalStartAD = `${targetFY_AD - 1}-10-01`;
        fiscalEndAD = `${targetFY_AD}-09-30`;
        fiscalStartBE = `${targetFY_BE - 1}-10-01`;
        fiscalEndBE = `${targetFY_BE}-09-30`;
      } else {
        const today = new Date();
        const formatter = new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Asia/Bangkok',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit'
        });
        const cleanTodayStr = formatter.format(today);
        const [tYearStr, tMonthStr] = cleanTodayStr.split('-');
        const tYear = parseInt(tYearStr);
        const tMonth = parseInt(tMonthStr);

        let fiscalStartYear;
        if (tMonth >= 10) {
          fiscalStartYear = tYear;
        } else {
          fiscalStartYear = tYear - 1;
        }

        fiscalStartAD = `${fiscalStartYear}-10-01`;
        fiscalEndAD = `${fiscalStartYear + 1}-09-30`;
        fiscalStartBE = `${fiscalStartYear + 543}-10-01`;
        fiscalEndBE = `${fiscalStartYear + 544}-09-30`;
      }
    }

    let totalStaffVal = 0;
    let totalTravelsVal = 0;
    let totalLoanBudgetVal = 0;
    let clearedLoanBudgetVal = 0;
    let pendingLoanBudgetVal = 0;
    let statusCountsVal = { approved: 0, pending: 0, rejected: 0 };
    let leaveTypesVal = [];
    let monthlyCountsVal = Array(12).fill(0);
    let recentLeavesVal = [];
    let recentTravelsVal = [];
    let recentActivitiesVal = [];
    let recentAttendanceVal = [];

    // Sub-Dashboards Stats Declarations
    let travelStatsVal = { approved: 0, pending: 0, rejected: 0 };
    let travelVehicleDataVal = { labels: ['รถราชการ/วิทยาลัย', 'รถส่วนตัว', 'รถโดยสาร/อื่นๆ'], data: [0, 0, 0] };
    let monthlyTravelCountsVal = Array(12).fill(0);
    let activityStatsVal = { total: 0, registered: 0, thisMonth: 0 };
    let monthlyActCountsVal = Array(12).fill(0);
    let monthlyRegCountsVal = Array(12).fill(0);
    let attendanceStatsVal = { present: 0, late: 0, absent: 0, unknown: 0 };
    let monthlyLateCountsVal = Array(12).fill(0);
    let monthlyAbsentCountsVal = Array(12).fill(0);
    const fiscalMonths = [10, 11, 12, 1, 2, 3, 4, 5, 6, 7, 8, 9];

    const dateFilterSql = `((startDate >= ? AND startDate <= ?) OR (startDate >= ? AND startDate <= ?))`;
    const dateFilterSqlTd = `((td.startDate >= ? AND td.startDate <= ?) OR (td.startDate >= ? AND td.startDate <= ?))`;

    if (isAdmin || !userId) {
      // Admin: Aggregate stats for all staff in the current fiscal year
      const [[{ totalStaff }]] = await db.query('SELECT COUNT(*) as totalStaff FROM users WHERE role = "user" AND status = "approved"');
      totalStaffVal = totalStaff || 0;

      const [[{ totalTravels }]] = await db.query(
        `SELECT COUNT(*) as totalTravels FROM travel_data WHERE status IN ('อนุมัติ', 'รับทราบ') AND ${dateFilterSql}`,
        [fiscalStartAD, fiscalEndAD, fiscalStartBE, fiscalEndBE]
      );
      totalTravelsVal = totalTravels || 0;

      const [statusCounts] = await db.query(
        `SELECT 
          SUM(CASE WHEN status = 'อนุมัติ' THEN 1 ELSE 0 END) as approved,
          SUM(CASE WHEN status = 'รอการอนุมัติ' THEN 1 ELSE 0 END) as pending,
          SUM(CASE WHEN status = 'ไม่อนุมัติ' THEN 1 ELSE 0 END) as rejected
         FROM leave_data
         WHERE ${dateFilterSql}`,
        [fiscalStartAD, fiscalEndAD, fiscalStartBE, fiscalEndBE]
      );
      if (statusCounts && statusCounts[0]) {
        statusCountsVal = {
          approved: statusCounts[0].approved || 0,
          pending: statusCounts[0].pending || 0,
          rejected: statusCounts[0].rejected || 0
        };
      }

      // Doughnut Chart: sum of approved leave days per type in the current fiscal year
      const [leaveTypes] = await db.query(
        `SELECT leaveType, COALESCE(SUM(totalDays), 0) as count 
         FROM leave_data 
         WHERE status = 'อนุมัติ' AND ${dateFilterSql}
         GROUP BY leaveType`,
        [fiscalStartAD, fiscalEndAD, fiscalStartBE, fiscalEndBE]
      );
      leaveTypesVal = leaveTypes;

      // Monthly Chart: sum of approved leave days per month in the current fiscal year
      const [monthlyStats] = await db.query(
        `SELECT MONTH(startDate) as month, COALESCE(SUM(totalDays), 0) as count 
         FROM leave_data 
         WHERE status = 'อนุมัติ' AND ${dateFilterSql}
         GROUP BY MONTH(startDate)`,
        [fiscalStartAD, fiscalEndAD, fiscalStartBE, fiscalEndBE]
      );
      
      const fiscalMonths = [10, 11, 12, 1, 2, 3, 4, 5, 6, 7, 8, 9];
      monthlyStats.forEach(item => {
        const idx = fiscalMonths.indexOf(item.month);
        if (idx !== -1) {
          monthlyCountsVal[idx] = parseFloat(item.count) || 0;
        }
      });

      const [recentLeaves] = await db.query(
        `SELECT leaveId, fullName, leaveType, startDate, endDate, totalDays, status, pdfUrl 
         FROM leave_data 
         WHERE ${dateFilterSql}
         ORDER BY requestDate DESC, createdAt DESC, startDate DESC LIMIT 30`,
        [fiscalStartAD, fiscalEndAD, fiscalStartBE, fiscalEndBE]
      );
      recentLeavesVal = recentLeaves;

      const [adminTravels] = await db.query(
        `SELECT td.travelId, td.fullName, td.subject, td.destination, td.startDate, td.endDate, td.totalDays, td.budget, td.vehicleType, td.status,
                COALESCE(SUM(tc.totalSpent), 0) as clearedSpent, COUNT(tc.clearanceId) as clearanceCount
         FROM travel_data td
         LEFT JOIN travel_clearances tc ON td.travelId = tc.travelId
         WHERE ((td.startDate >= ? AND td.startDate <= ?) OR (td.startDate >= ? AND td.startDate <= ?))
         GROUP BY td.travelId
         ORDER BY td.startDate DESC, td.createdAt DESC LIMIT 30`,
        [fiscalStartAD, fiscalEndAD, fiscalStartBE, fiscalEndBE]
      );
      recentTravelsVal = adminTravels;

      const [adminActs] = await db.query(
        `SELECT a.activityId, a.activityName, a.activityDate, a.location, COUNT(ap.id) as participantCount
         FROM activities a
         LEFT JOIN activity_participants ap ON a.activityId = ap.activityId
         WHERE ((a.activityDate >= ? AND a.activityDate <= ?) OR (a.activityDate >= ? AND a.activityDate <= ?))
         GROUP BY a.activityId
         ORDER BY a.activityDate DESC LIMIT 30`,
        [fiscalStartAD, fiscalEndAD, fiscalStartBE, fiscalEndBE]
      );
      recentActivitiesVal = adminActs;

      const [adminAttRows] = await db.query(
        `SELECT a.attendanceDate, u.fullName, u.position, a.status, a.memoNo
         FROM attendance a
         LEFT JOIN users u ON a.userId = u.userId
         WHERE a.attendanceDate >= ? AND a.attendanceDate <= ?
           AND a.status IN ('มาสาย', 'ขาด', 'ไม่ทราบสาเหตุ', 'ลา', 'ไปราชการ')
         ORDER BY a.attendanceDate DESC, u.fullName ASC LIMIT 40`,
        [fiscalStartAD, fiscalEndAD]
      );
      recentAttendanceVal = adminAttRows;

      // Loan budget stats: total approved loans vs cleared loans in fiscal year
      const [[adminLoanRow]] = await db.query(
        `SELECT 
          COALESCE(SUM(budget), 0) as totalBudget
         FROM travel_data 
         WHERE budget > 0 AND status IN ('อนุมัติ', 'รับทราบ') AND ${dateFilterSql}`,
        [fiscalStartAD, fiscalEndAD, fiscalStartBE, fiscalEndBE]
      );
      totalLoanBudgetVal = parseFloat(adminLoanRow.totalBudget) || 0;

      const [[adminClearedRow]] = await db.query(
        `SELECT COALESCE(SUM(tc.totalSpent), 0) as clearedTotal
         FROM travel_clearances tc
         JOIN travel_data td ON tc.travelId = td.travelId
         WHERE tc.status = 'อนุมัติแล้ว' AND ${dateFilterSqlTd}`,
        [fiscalStartAD, fiscalEndAD, fiscalStartBE, fiscalEndBE]
      );
      clearedLoanBudgetVal = parseFloat(adminClearedRow.clearedTotal) || 0;
      pendingLoanBudgetVal = Math.max(0, totalLoanBudgetVal - clearedLoanBudgetVal);

      // --- Admin: Sub-Dashboards Queries ---
      // 1. Travel Stats
      const [[travelCounts]] = await db.query(
        `SELECT 
          SUM(CASE WHEN status IN ('อนุมัติ', 'รับทราบ') THEN 1 ELSE 0 END) as approved,
          SUM(CASE WHEN status = 'รอการอนุมัติ' THEN 1 ELSE 0 END) as pending,
          SUM(CASE WHEN status = 'ไม่อนุมัติ' THEN 1 ELSE 0 END) as rejected
         FROM travel_data
         WHERE ${dateFilterSql}`,
        [fiscalStartAD, fiscalEndAD, fiscalStartBE, fiscalEndBE]
      );
      travelStatsVal = {
        approved: travelCounts.approved || 0,
        pending: travelCounts.pending || 0,
        rejected: travelCounts.rejected || 0
      };

      // Travel vehicles doughnut
      const [vehicleStats] = await db.query(
        `SELECT vehicleType, COUNT(*) as count 
         FROM travel_data 
         WHERE status IN ('อนุมัติ', 'รับทราบ') AND ${dateFilterSql}
         GROUP BY vehicleType`,
        [fiscalStartAD, fiscalEndAD, fiscalStartBE, fiscalEndBE]
      );
      let govCount = 0, personalCount = 0, publicCount = 0;
      vehicleStats.forEach(item => {
        const type = item.vehicleType || '';
        const isGov = type.includes('gov') || type.includes('ราชการ');
        const isPersonal = type.includes('personal') || type.includes('ส่วนตัว');
        if (isGov) govCount += item.count;
        if (isPersonal) personalCount += item.count;
        if (!isGov && !isPersonal) publicCount += item.count;
      });
      travelVehicleDataVal = {
        labels: ['รถราชการ/วิทยาลัย', 'รถส่วนตัว', 'รถโดยสาร/อื่นๆ'],
        data: [govCount, personalCount, publicCount]
      };

      // Monthly travel count
      const [monthlyTravels] = await db.query(
        `SELECT MONTH(startDate) as month, COUNT(*) as count 
         FROM travel_data 
         WHERE status IN ('อนุมัติ', 'รับทราบ') AND ${dateFilterSql}
         GROUP BY MONTH(startDate)`,
        [fiscalStartAD, fiscalEndAD, fiscalStartBE, fiscalEndBE]
      );
      monthlyTravels.forEach(item => {
        const idx = fiscalMonths.indexOf(item.month);
        if (idx !== -1) {
          monthlyTravelCountsVal[idx] = parseInt(item.count) || 0;
        }
      });

      // 2. Activity Stats
      const dateFilterSqlAct = `((activityDate >= ? AND activityDate <= ?) OR (activityDate >= ? AND activityDate <= ?))`;
      const dateFilterSqlActJoined = `((a.activityDate >= ? AND a.activityDate <= ?) OR (a.activityDate >= ? AND a.activityDate <= ?))`;

      const [[actTotal]] = await db.query(
        `SELECT COUNT(*) as total FROM activities WHERE ${dateFilterSqlAct}`,
        [fiscalStartAD, fiscalEndAD, fiscalStartBE, fiscalEndBE]
      );
      const [[actReg]] = await db.query(
        `SELECT COUNT(*) as total FROM activity_participants ap JOIN activities a ON ap.activityId = a.activityId WHERE ${dateFilterSqlActJoined}`,
        [fiscalStartAD, fiscalEndAD, fiscalStartBE, fiscalEndBE]
      );
      const [[actThisMonth]] = await db.query(
        `SELECT COUNT(*) as total FROM activities WHERE MONTH(activityDate) = MONTH(CURRENT_DATE) AND YEAR(activityDate) = YEAR(CURRENT_DATE)`
      );
      activityStatsVal = {
        total: actTotal.total || 0,
        registered: actReg.total || 0,
        thisMonth: actThisMonth.total || 0
      };

      // Monthly Activity counts (activities vs registrations)
      const [monthlyActs] = await db.query(
        `SELECT MONTH(activityDate) as month, COUNT(*) as count FROM activities WHERE ${dateFilterSqlAct} GROUP BY MONTH(activityDate)`,
        [fiscalStartAD, fiscalEndAD, fiscalStartBE, fiscalEndBE]
      );
      const [monthlyRegs] = await db.query(
        `SELECT MONTH(a.activityDate) as month, COUNT(*) as count FROM activity_participants ap JOIN activities a ON ap.activityId = a.activityId WHERE ${dateFilterSqlActJoined} GROUP BY MONTH(a.activityDate)`,
        [fiscalStartAD, fiscalEndAD, fiscalStartBE, fiscalEndBE]
      );
      monthlyActs.forEach(item => {
        const idx = fiscalMonths.indexOf(item.month);
        if (idx !== -1) monthlyActCountsVal[idx] = parseInt(item.count) || 0;
      });
      monthlyRegs.forEach(item => {
        const idx = fiscalMonths.indexOf(item.month);
        if (idx !== -1) monthlyRegCountsVal[idx] = parseInt(item.count) || 0;
      });

      // 3. Attendance Stats
      const [[attPresent]] = await db.query(
        `SELECT COUNT(*) as total FROM attendance WHERE status = 'มาปฏิบัติงาน' AND attendanceDate >= ? AND attendanceDate <= ?`,
        [fiscalStartAD, fiscalEndAD]
      );
      const [[attLate]] = await db.query(
        `SELECT COUNT(*) as total FROM attendance WHERE status = 'มาสาย' AND attendanceDate >= ? AND attendanceDate <= ?`,
        [fiscalStartAD, fiscalEndAD]
      );
      const [[attAbsent]] = await db.query(
        `SELECT COUNT(*) as total FROM attendance WHERE status = 'ขาด' AND attendanceDate >= ? AND attendanceDate <= ?`,
        [fiscalStartAD, fiscalEndAD]
      );
      const [[attUnknown]] = await db.query(
        `SELECT COUNT(*) as total FROM attendance WHERE status = 'ไม่ทราบสาเหตุ' AND attendanceDate >= ? AND attendanceDate <= ?`,
        [fiscalStartAD, fiscalEndAD]
      );
      attendanceStatsVal = {
        present: attPresent.total || 0,
        late: attLate.total || 0,
        absent: attAbsent.total || 0,
        unknown: attUnknown.total || 0
      };

      // Monthly attendance stats (late, absent)
      const [monthlyAtt] = await db.query(
        `SELECT MONTH(attendanceDate) as month, 
                SUM(CASE WHEN status = 'มาสาย' THEN 1 ELSE 0 END) as late,
                SUM(CASE WHEN status = 'ขาด' THEN 1 ELSE 0 END) as absent
         FROM attendance 
         WHERE attendanceDate >= ? AND attendanceDate <= ? 
         GROUP BY MONTH(attendanceDate)`,
        [fiscalStartAD, fiscalEndAD]
      );
      monthlyAtt.forEach(item => {
        const idx = fiscalMonths.indexOf(item.month);
        if (idx !== -1) {
          monthlyLateCountsVal[idx] = parseInt(item.late) || 0;
          monthlyAbsentCountsVal[idx] = parseInt(item.absent) || 0;
        }
      });
    } else {
      // Teacher: Stats for this specific user (including duplicates) in the current fiscal year
      const userIds = await getUserIdsForUser(userId);

      const [[{ totalTravels }]] = await db.query(
        `SELECT COALESCE(SUM(totalDays), 0) as totalTravels 
         FROM travel_data 
         WHERE userId IN (${userIds.map(() => '?').join(', ')}) 
           AND status IN ('อนุมัติ', 'รับทราบ') 
           AND ${dateFilterSql}`,
        [...userIds, fiscalStartAD, fiscalEndAD, fiscalStartBE, fiscalEndBE]
      );
      totalTravelsVal = parseFloat(totalTravels) || 0;
      
      // Card 1: Total accumulated approved leave days in the current fiscal year
      const [[{ totalStaff }]] = await db.query(
        `SELECT COALESCE(SUM(totalDays), 0) as totalStaff 
         FROM leave_data 
         WHERE userId IN (${userIds.map(() => '?').join(', ')}) 
           AND status = 'อนุมัติ' 
           AND ${dateFilterSql}`,
        [...userIds, fiscalStartAD, fiscalEndAD, fiscalStartBE, fiscalEndBE]
      );
      totalStaffVal = parseFloat(totalStaff) || 0;

      // Cards 2, 3, 4: Sum of days for approved, pending, and rejected leaves in the current fiscal year
      const [statusCounts] = await db.query(
        `SELECT 
          SUM(CASE WHEN status = 'อนุมัติ' THEN totalDays ELSE 0 END) as approved,
          SUM(CASE WHEN status = 'รอการอนุมัติ' THEN totalDays ELSE 0 END) as pending,
          SUM(CASE WHEN status = 'ไม่อนุมัติ' THEN totalDays ELSE 0 END) as rejected
         FROM leave_data
         WHERE userId IN (${userIds.map(() => '?').join(', ')})
           AND ${dateFilterSql}`,
        [...userIds, fiscalStartAD, fiscalEndAD, fiscalStartBE, fiscalEndBE]
      );
      if (statusCounts && statusCounts[0]) {
        statusCountsVal = {
          approved: parseFloat(statusCounts[0].approved) || 0,
          pending: parseFloat(statusCounts[0].pending) || 0,
          rejected: parseFloat(statusCounts[0].rejected) || 0
        };
      }

      // Doughnut Chart: sum of approved leave days per type for the teacher in the current fiscal year
      const [leaveTypes] = await db.query(
        `SELECT leaveType, COALESCE(SUM(totalDays), 0) as count 
         FROM leave_data 
         WHERE userId IN (${userIds.map(() => '?').join(', ')}) 
           AND status = 'อนุมัติ' 
           AND ${dateFilterSql}
         GROUP BY leaveType`,
        [...userIds, fiscalStartAD, fiscalEndAD, fiscalStartBE, fiscalEndBE]
      );
      leaveTypesVal = leaveTypes;

      // Monthly Chart: sum of approved leave days per month for the teacher in the current fiscal year
      const [monthlyStats] = await db.query(
        `SELECT MONTH(startDate) as month, COALESCE(SUM(totalDays), 0) as count 
         FROM leave_data 
         WHERE userId IN (${userIds.map(() => '?').join(', ')})
           AND status = 'อนุมัติ' 
           AND ${dateFilterSql}
         GROUP BY MONTH(startDate)`,
        [...userIds, fiscalStartAD, fiscalEndAD, fiscalStartBE, fiscalEndBE]
      );
      
      const fiscalMonths = [10, 11, 12, 1, 2, 3, 4, 5, 6, 7, 8, 9];
      monthlyStats.forEach(item => {
        const idx = fiscalMonths.indexOf(item.month);
        if (idx !== -1) {
          monthlyCountsVal[idx] = parseFloat(item.count) || 0;
        }
      });

      const [recentLeaves] = await db.query(
        `SELECT leaveId, fullName, leaveType, startDate, endDate, totalDays, status, pdfUrl 
         FROM leave_data 
         WHERE userId IN (${userIds.map(() => '?').join(', ')})
           AND ${dateFilterSql}
         ORDER BY requestDate DESC, createdAt DESC, startDate DESC LIMIT 30`,
        [...userIds, fiscalStartAD, fiscalEndAD, fiscalStartBE, fiscalEndBE]
      );
      recentLeavesVal = recentLeaves;

      const [userTravels] = await db.query(
        `SELECT td.travelId, td.fullName, td.subject, td.destination, td.startDate, td.endDate, td.totalDays, td.budget, td.vehicleType, td.status,
                COALESCE(SUM(tc.totalSpent), 0) as clearedSpent, COUNT(tc.clearanceId) as clearanceCount
         FROM travel_data td
         LEFT JOIN travel_clearances tc ON td.travelId = tc.travelId
         WHERE td.userId IN (${userIds.map(() => '?').join(', ')})
           AND ((td.startDate >= ? AND td.startDate <= ?) OR (td.startDate >= ? AND td.startDate <= ?))
         GROUP BY td.travelId
         ORDER BY td.startDate DESC, td.createdAt DESC LIMIT 30`,
        [...userIds, fiscalStartAD, fiscalEndAD, fiscalStartBE, fiscalEndBE]
      );
      recentTravelsVal = userTravels;

      const [userActs] = await db.query(
        `SELECT a.activityId, a.activityName, a.activityDate, a.location,
                (SELECT COUNT(*) FROM activity_participants ap2 WHERE ap2.activityId = a.activityId) as participantCount,
                MAX(CASE WHEN ap.userId IN (${userIds.map(() => '?').join(', ')}) THEN 1 ELSE 0 END) as isJoined
         FROM activities a
         LEFT JOIN activity_participants ap ON a.activityId = ap.activityId
         WHERE ((a.activityDate >= ? AND a.activityDate <= ?) OR (a.activityDate >= ? AND a.activityDate <= ?))
         GROUP BY a.activityId
         ORDER BY a.activityDate DESC LIMIT 30`,
        [...userIds, fiscalStartAD, fiscalEndAD, fiscalStartBE, fiscalEndBE]
      );
      recentActivitiesVal = userActs;

      const [userAttRows] = await db.query(
        `SELECT a.attendanceDate, u.fullName, u.position, a.status, a.memoNo
         FROM attendance a
         LEFT JOIN users u ON a.userId = u.userId
         WHERE a.userId IN (${userIds.map(() => '?').join(', ')})
           AND a.attendanceDate >= ? AND a.attendanceDate <= ?
         ORDER BY a.attendanceDate DESC LIMIT 40`,
        [...userIds, fiscalStartAD, fiscalEndAD]
      );
      recentAttendanceVal = userAttRows;

      // Loan budget stats for the user
      const userIds2 = userIds;
      const [[userLoanRow]] = await db.query(
        `SELECT COALESCE(SUM(budget), 0) as totalBudget
         FROM travel_data 
         WHERE userId IN (${userIds2.map(() => '?').join(', ')}) 
           AND budget > 0 AND status IN ('อนุมัติ', 'รับทราบ') AND ${dateFilterSql}`,
        [...userIds2, fiscalStartAD, fiscalEndAD, fiscalStartBE, fiscalEndBE]
      );
      totalLoanBudgetVal = parseFloat(userLoanRow.totalBudget) || 0;

      const [[userClearedRow]] = await db.query(
        `SELECT COALESCE(SUM(tc.totalSpent), 0) as clearedTotal
         FROM travel_clearances tc
         JOIN travel_data td ON tc.travelId = td.travelId
         WHERE tc.userId IN (${userIds2.map(() => '?').join(', ')}) AND tc.status = 'อนุมัติแล้ว'
           AND ${dateFilterSqlTd}`,
        [...userIds2, fiscalStartAD, fiscalEndAD, fiscalStartBE, fiscalEndBE]
      );
      clearedLoanBudgetVal = parseFloat(userClearedRow.clearedTotal) || 0;
      pendingLoanBudgetVal = Math.max(0, totalLoanBudgetVal - clearedLoanBudgetVal);

      // --- User: Sub-Dashboards Queries ---
      // 1. Travel Stats
      const [[travelCounts]] = await db.query(
        `SELECT 
          COALESCE(SUM(CASE WHEN status IN ('อนุมัติ', 'รับทราบ') THEN totalDays ELSE 0 END), 0) as approved,
          COALESCE(SUM(CASE WHEN status = 'รอการอนุมัติ' THEN totalDays ELSE 0 END), 0) as pending,
          COALESCE(SUM(CASE WHEN status = 'ไม่อนุมัติ' THEN totalDays ELSE 0 END), 0) as rejected
         FROM travel_data
         WHERE userId IN (${userIds.map(() => '?').join(', ')}) AND ${dateFilterSql}`,
        [...userIds, fiscalStartAD, fiscalEndAD, fiscalStartBE, fiscalEndBE]
      );
      travelStatsVal = {
        approved: parseFloat(travelCounts.approved) || 0,
        pending: parseFloat(travelCounts.pending) || 0,
        rejected: parseFloat(travelCounts.rejected) || 0
      };

      // Travel vehicles doughnut
      const [vehicleStats] = await db.query(
        `SELECT vehicleType, COALESCE(SUM(totalDays), 0) as count 
         FROM travel_data 
         WHERE userId IN (${userIds.map(() => '?').join(', ')}) AND status IN ('อนุมัติ', 'รับทราบ') AND ${dateFilterSql}
         GROUP BY vehicleType`,
        [...userIds, fiscalStartAD, fiscalEndAD, fiscalStartBE, fiscalEndBE]
      );
      let govCount = 0, personalCount = 0, publicCount = 0;
      vehicleStats.forEach(item => {
        const type = item.vehicleType || '';
        const isGov = type.includes('gov') || type.includes('ราชการ');
        const isPersonal = type.includes('personal') || type.includes('ส่วนตัว');
        if (isGov) govCount += parseFloat(item.count) || 0;
        if (isPersonal) personalCount += parseFloat(item.count) || 0;
        if (!isGov && !isPersonal) publicCount += parseFloat(item.count) || 0;
      });
      travelVehicleDataVal = {
        labels: ['รถราชการ/วิทยาลัย', 'รถส่วนตัว', 'รถโดยสาร/อื่นๆ'],
        data: [govCount, personalCount, publicCount]
      };

      // Monthly travel counts
      const [monthlyTravels] = await db.query(
        `SELECT MONTH(startDate) as month, COALESCE(SUM(totalDays), 0) as count 
         FROM travel_data 
         WHERE userId IN (${userIds.map(() => '?').join(', ')}) AND status IN ('อนุมัติ', 'รับทราบ') AND ${dateFilterSql}
         GROUP BY MONTH(startDate)`,
        [...userIds, fiscalStartAD, fiscalEndAD, fiscalStartBE, fiscalEndBE]
      );
      monthlyTravels.forEach(item => {
        const idx = fiscalMonths.indexOf(item.month);
        if (idx !== -1) {
          monthlyTravelCountsVal[idx] = parseFloat(item.count) || 0;
        }
      });

      // 2. Activity Stats
      const dateFilterSqlAct = `((activityDate >= ? AND activityDate <= ?) OR (activityDate >= ? AND activityDate <= ?))`;
      const dateFilterSqlActJoined = `((a.activityDate >= ? AND a.activityDate <= ?) OR (a.activityDate >= ? AND a.activityDate <= ?))`;

      const [[actTotal]] = await db.query(
        `SELECT COUNT(*) as total FROM activities WHERE ${dateFilterSqlAct}`,
        [fiscalStartAD, fiscalEndAD, fiscalStartBE, fiscalEndBE]
      );
      const [[actReg]] = await db.query(
        `SELECT COUNT(*) as total FROM activity_participants ap JOIN activities a ON ap.activityId = a.activityId WHERE ap.userId IN (${userIds.map(() => '?').join(', ')}) AND ${dateFilterSqlActJoined}`,
        [...userIds, fiscalStartAD, fiscalEndAD, fiscalStartBE, fiscalEndBE]
      );
      const [[actThisMonth]] = await db.query(
        `SELECT COUNT(*) as total FROM activities WHERE MONTH(activityDate) = MONTH(CURRENT_DATE) AND YEAR(activityDate) = YEAR(CURRENT_DATE)`
      );
      activityStatsVal = {
        total: actTotal.total || 0,
        registered: actReg.total || 0,
        thisMonth: actThisMonth.total || 0
      };

      // Monthly Activity counts
      const [monthlyActs] = await db.query(
        `SELECT MONTH(activityDate) as month, COUNT(*) as count FROM activities WHERE ${dateFilterSqlAct} GROUP BY MONTH(activityDate)`,
        [fiscalStartAD, fiscalEndAD, fiscalStartBE, fiscalEndBE]
      );
      const [monthlyRegs] = await db.query(
        `SELECT MONTH(a.activityDate) as month, COUNT(*) as count FROM activity_participants ap JOIN activities a ON ap.activityId = a.activityId WHERE ap.userId IN (${userIds.map(() => '?').join(', ')}) AND ${dateFilterSqlActJoined} GROUP BY MONTH(a.activityDate)`,
        [...userIds, fiscalStartAD, fiscalEndAD, fiscalStartBE, fiscalEndBE]
      );
      monthlyActs.forEach(item => {
        const idx = fiscalMonths.indexOf(item.month);
        if (idx !== -1) monthlyActCountsVal[idx] = parseInt(item.count) || 0;
      });
      monthlyRegs.forEach(item => {
        const idx = fiscalMonths.indexOf(item.month);
        if (idx !== -1) monthlyRegCountsVal[idx] = parseInt(item.count) || 0;
      });

      // 3. Attendance Stats
      const [[attPresent]] = await db.query(
        `SELECT COUNT(*) as total FROM attendance WHERE userId IN (${userIds.map(() => '?').join(', ')}) AND status = 'มาปฏิบัติงาน' AND attendanceDate >= ? AND attendanceDate <= ?`,
        [...userIds, fiscalStartAD, fiscalEndAD]
      );
      const [[attLate]] = await db.query(
        `SELECT COUNT(*) as total FROM attendance WHERE userId IN (${userIds.map(() => '?').join(', ')}) AND status = 'มาสาย' AND attendanceDate >= ? AND attendanceDate <= ?`,
        [...userIds, fiscalStartAD, fiscalEndAD]
      );
      const [[attAbsent]] = await db.query(
        `SELECT COUNT(*) as total FROM attendance WHERE userId IN (${userIds.map(() => '?').join(', ')}) AND status = 'ขาด' AND attendanceDate >= ? AND attendanceDate <= ?`,
        [...userIds, fiscalStartAD, fiscalEndAD]
      );
      const [[attUnknown]] = await db.query(
        `SELECT COUNT(*) as total FROM attendance WHERE userId IN (${userIds.map(() => '?').join(', ')}) AND status = 'ไม่ทราบสาเหตุ' AND attendanceDate >= ? AND attendanceDate <= ?`,
        [...userIds, fiscalStartAD, fiscalEndAD]
      );
      attendanceStatsVal = {
        present: attPresent.total || 0,
        late: attLate.total || 0,
        absent: attAbsent.total || 0,
        unknown: attUnknown.total || 0
      };

      // Monthly attendance stats (late, absent)
      const [monthlyAtt] = await db.query(
        `SELECT MONTH(attendanceDate) as month, 
                SUM(CASE WHEN status = 'มาสาย' THEN 1 ELSE 0 END) as late,
                SUM(CASE WHEN status = 'ขาด' THEN 1 ELSE 0 END) as absent
         FROM attendance 
         WHERE userId IN (${userIds.map(() => '?').join(', ')}) AND attendanceDate >= ? AND attendanceDate <= ? 
         GROUP BY MONTH(attendanceDate)`,
        [...userIds, fiscalStartAD, fiscalEndAD]
      );
      monthlyAtt.forEach(item => {
        const idx = fiscalMonths.indexOf(item.month);
        if (idx !== -1) {
          monthlyLateCountsVal[idx] = parseInt(item.late) || 0;
          monthlyAbsentCountsVal[idx] = parseInt(item.absent) || 0;
        }
      });
    }

    res.json({
      stats: {
        totalStaff: totalStaffVal,
        approved: statusCountsVal.approved,
        pending: statusCountsVal.pending,
        rejected: statusCountsVal.rejected,
        totalTravels: totalTravelsVal,
        totalLoanBudget: totalLoanBudgetVal,
        clearedLoanBudget: clearedLoanBudgetVal,
        pendingLoanBudget: pendingLoanBudgetVal
      },
      travelStats: travelStatsVal,
      activityStats: activityStatsVal,
      attendanceStats: attendanceStatsVal,
      charts: {
        leaveTypeData: {
          labels: leaveTypesVal.map(lt => lt.leaveType),
          data: leaveTypesVal.map(lt => lt.count)
        },
        monthlyLeaveData: {
          labels: ['ต.ค.', 'พ.ย.', 'ธ.ค.', 'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.'],
          data: monthlyCountsVal
        },
        travelVehicleData: travelVehicleDataVal,
        monthlyTravelData: {
          labels: ['ต.ค.', 'พ.ย.', 'ธ.ค.', 'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.'],
          data: monthlyTravelCountsVal
        },
        monthlyActivityData: {
          labels: ['ต.ค.', 'พ.ย.', 'ธ.ค.', 'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.'],
          activities: monthlyActCountsVal,
          registrations: monthlyRegCountsVal
        },
        attendanceRatioData: {
          labels: ['มาปฏิบัติงาน', 'มาสาย', 'ขาด', 'ไม่ทราบสาเหตุ'],
          data: [attendanceStatsVal.present, attendanceStatsVal.late, attendanceStatsVal.absent, attendanceStatsVal.unknown]
        },
        monthlyAttendanceData: {
          labels: ['ต.ค.', 'พ.ย.', 'ธ.ค.', 'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.'],
          late: monthlyLateCountsVal,
          absent: monthlyAbsentCountsVal
        }
      },
      recentLeaves: recentLeavesVal,
      recentTravels: recentTravelsVal,
      recentActivities: recentActivitiesVal,
      recentAttendance: recentAttendanceVal
    });
  } catch (error) {
    console.error('Dashboard query error:', error.message);
    res.status(500).json({ error: error.message });
  }
});

// Default Travel Expense Rates by Position Category
const DEFAULT_TRAVEL_EXPENSE_RATES = {
  executive: { label: 'ผู้บริหาร', allowanceRate: 270, lodgingLumpSum: 1200, lodgingActualMax: 2200 },
  teacher: { label: 'ข้าราชการครู/พนักงานราชการครู/ครูพิเศษสอน', allowanceRate: 240, lodgingLumpSum: 800, lodgingActualMax: 1500 },
  student: { label: 'นักเรียน/นักศึกษา', allowanceRate: 150, lodgingLumpSum: 500, lodgingActualMax: 600 },
  driver: { label: 'พนักงานขับรถ', allowanceRate: 240, lodgingLumpSum: 800, lodgingActualMax: 1500 },
  staff: { label: 'เจ้าหน้าที่', allowanceRate: 240, lodgingLumpSum: 800, lodgingActualMax: 1500 }
};

const DEFAULT_EXECUTIVE_SIGNERS = {
  effective_date: '2026-12-01',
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

// 5. Settings Routes
app.get('/api/settings', async (req, res) => {
  try {
    const [rows] = await db.query('SELECT * FROM settings');
    const settingsObj = {};
    rows.forEach(r => settingsObj[r.settingKey] = r.settingValue);
    if (!settingsObj.travel_expense_rates) {
      settingsObj.travel_expense_rates = JSON.stringify(DEFAULT_TRAVEL_EXPENSE_RATES);
    }
    if (!settingsObj.personal_car_rate_per_km) {
      settingsObj.personal_car_rate_per_km = '4';
    }
    if (!settingsObj.executive_signers) {
      settingsObj.executive_signers = JSON.stringify(DEFAULT_EXECUTIVE_SIGNERS);
    } else {
      try {
        const parsedSigners = JSON.parse(settingsObj.executive_signers);
        settingsObj.executive_signers = JSON.stringify({ ...DEFAULT_EXECUTIVE_SIGNERS, ...parsedSigners });
      } catch (_) {}
    }
    res.json(settingsObj);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/settings', async (req, res) => {
  const settingsData = req.body; // Key-Value pair object
  try {
    for (const [key, val] of Object.entries(settingsData)) {
      const strVal = (val !== null && typeof val === 'object') ? JSON.stringify(val) : String(val);
      await db.query(
        'INSERT INTO settings (settingKey, settingValue) VALUES (?, ?) ON DUPLICATE KEY UPDATE settingValue = ?',
        [key, strVal, strVal]
      );
    }
    res.json({ success: true, message: 'บันทึกการตั้งค่าสำเร็จ' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// --- Official Thai Government Public Holidays (2025 - 2027) ---
const OFFICIAL_THAI_HOLIDAYS = [
  // 2025
  { date: '2025-01-01', desc: 'วันขึ้นปีใหม่' },
  { date: '2025-02-12', desc: 'วันมาฆบูชา' },
  { date: '2025-04-06', desc: 'วันจักรี' },
  { date: '2025-04-07', desc: 'วันหยุดชดเชยวันจักรี' },
  { date: '2025-04-13', desc: 'วันสงกรานต์' },
  { date: '2025-04-14', desc: 'วันสงกรานต์' },
  { date: '2025-04-15', desc: 'วันสงกรานต์' },
  { date: '2025-04-16', desc: 'วันหยุดชดเชยวันสงกรานต์' },
  { date: '2025-05-01', desc: 'วันแรงงานแห่งชาติ' },
  { date: '2025-05-04', desc: 'วันฉัตรมงคล' },
  { date: '2025-05-05', desc: 'วันหยุดชดเชยวันฉัตรมงคล' },
  { date: '2025-05-11', desc: 'วันวิสาขบูชา' },
  { date: '2025-05-12', desc: 'วันหยุดชดเชยวันวิสาขบูชา' },
  { date: '2025-06-03', desc: 'วันเฉลิมพระชนมพรรษาสมเด็จพระนางเจ้าฯ พระบรมราชินี' },
  { date: '2025-07-10', desc: 'วันอาสาฬหบูชา' },
  { date: '2025-07-11', desc: 'วันเข้าพรรษา' },
  { date: '2025-07-28', desc: 'วันเฉลิมพระชนมพรรษาพระบาทสมเด็จพระวชิรเกล้าเจ้าอยู่หัว' },
  { date: '2025-08-12', desc: 'วันแม่แห่งชาติ' },
  { date: '2025-10-13', desc: 'วันนวมินทรมหาราช' },
  { date: '2025-10-23', desc: 'วันปิยมหาราช' },
  { date: '2025-12-05', desc: 'วันพ่อแห่งชาติ' },
  { date: '2025-12-10', desc: 'วันรัฐธรรมนูญ' },
  { date: '2025-12-31', desc: 'วันสิ้นปี' },

  // 2026
  { date: '2026-01-01', desc: 'วันขึ้นปีใหม่' },
  { date: '2026-01-02', desc: 'วันหยุดราชการกรณีพิเศษ' },
  { date: '2026-03-03', desc: 'วันมาฆบูชา' },
  { date: '2026-04-06', desc: 'วันจักรี' },
  { date: '2026-04-13', desc: 'วันสงกรานต์' },
  { date: '2026-04-14', desc: 'วันสงกรานต์' },
  { date: '2026-04-15', desc: 'วันสงกรานต์' },
  { date: '2026-05-01', desc: 'วันแรงงานแห่งชาติ' },
  { date: '2026-05-04', desc: 'วันฉัตรมงคล' },
  { date: '2026-05-31', desc: 'วันวิสาขบูชา' },
  { date: '2026-06-01', desc: 'วันหยุดชดเชยวันวิสาขบูชา' },
  { date: '2026-06-03', desc: 'วันเฉลิมพระชนมพรรษาสมเด็จพระนางเจ้าฯ พระบรมราชินี' },
  { date: '2026-07-28', desc: 'วันเฉลิมพระชนมพรรษาพระบาทสมเด็จพระวชิรเกล้าเจ้าอยู่หัว' },
  { date: '2026-07-29', desc: 'วันอาสาฬหบูชา' },
  { date: '2026-07-30', desc: 'วันเข้าพรรษา' },
  { date: '2026-08-12', desc: 'วันแม่แห่งชาติ' },
  { date: '2026-10-13', desc: 'วันนวมินทรมหาราช' },
  { date: '2026-10-23', desc: 'วันปิยมหาราช' },
  { date: '2026-12-05', desc: 'วันพ่อแห่งชาติ' },
  { date: '2026-12-07', desc: 'วันหยุดชดเชยวันพ่อแห่งชาติ' },
  { date: '2026-12-10', desc: 'วันรัฐธรรมนูญ' },
  { date: '2026-12-31', desc: 'วันสิ้นปี' },

  // 2027
  { date: '2027-01-01', desc: 'วันขึ้นปีใหม่' },
  { date: '2027-02-21', desc: 'วันมาฆบูชา' },
  { date: '2027-02-22', desc: 'วันหยุดชดเชยวันมาฆบูชา' },
  { date: '2027-04-06', desc: 'วันจักรี' },
  { date: '2027-04-13', desc: 'วันสงกรานต์' },
  { date: '2027-04-14', desc: 'วันสงกรานต์' },
  { date: '2027-04-15', desc: 'วันสงกรานต์' },
  { date: '2027-05-01', desc: 'วันแรงงานแห่งชาติ' },
  { date: '2027-05-04', desc: 'วันฉัตรมงคล' },
  { date: '2027-05-20', desc: 'วันวิสาขบูชา' },
  { date: '2027-06-03', desc: 'วันเฉลิมพระชนมพรรษาสมเด็จพระนางเจ้าฯ พระบรมราชินี' },
  { date: '2027-07-18', desc: 'วันอาสาฬหบูชา' },
  { date: '2027-07-19', desc: 'วันเข้าพรรษา' },
  { date: '2027-07-28', desc: 'วันเฉลิมพระชนมพรรษาพระบาทสมเด็จพระวชิรเกล้าเจ้าอยู่หัว' },
  { date: '2027-08-12', desc: 'วันแม่แห่งชาติ' },
  { date: '2027-10-13', desc: 'วันนวมินทรมหาราช' },
  { date: '2027-10-23', desc: 'วันปิยมหาราช' },
  { date: '2027-10-25', desc: 'วันหยุดชดเชยวันปิยมหาราช' },
  { date: '2027-12-05', desc: 'วันพ่อแห่งชาติ' },
  { date: '2027-12-06', desc: 'วันหยุดชดเชยวันพ่อแห่งชาติ' },
  { date: '2027-12-10', desc: 'วันรัฐธรรมนูญ' },
  { date: '2027-12-31', desc: 'วันสิ้นปี' }
];

async function syncOfficialThaiHolidays() {
  try {
    for (const h of OFFICIAL_THAI_HOLIDAYS) {
      await db.query(
        'INSERT INTO holidays (holidayDate, description) VALUES (?, ?) ON DUPLICATE KEY UPDATE description = VALUES(description)',
        [h.date, h.desc]
      );
      await db.query(
        'INSERT IGNORE INTO special_days (dateKey, dayType, description) VALUES (?, ?, ?)',
        [h.date, 'holiday', h.desc]
      );
    }

    // Specific fix: Ensure 2026-10-23 (วันปิยมหาราช) is holiday and delete any mistaken attendance records
    await db.query(
      "INSERT INTO special_days (dateKey, dayType, description) VALUES ('2026-10-23', 'holiday', 'วันปิยมหาราช') ON DUPLICATE KEY UPDATE dayType = 'holiday', description = 'วันปิยมหาราช'"
    );
    await db.query(
      "INSERT INTO holidays (holidayDate, description) VALUES ('2026-10-23', 'วันปิยมหาราช') ON DUPLICATE KEY UPDATE description = 'วันปิยมหาราช'"
    );
    const [delAtt] = await db.query("DELETE FROM attendance WHERE attendanceDate = '2026-10-23'");
    if (delAtt.affectedRows > 0) {
      console.log(`[Holidays Sync] Cleared ${delAtt.affectedRows} attendance records for 2026-10-23 (วันปิยมหาราช)`);
    }

    console.log('✅ Official Thai holidays synced successfully.');
  } catch (err) {
    console.error('Error syncing official Thai holidays:', err.message);
  }
}

// 5.5 Special Days / Compensatory Workday Routes
app.get('/api/special-days', async (req, res) => {
  try {
    const [rows] = await db.query('SELECT dateKey, dayType, description FROM special_days ORDER BY dateKey DESC');
    rows.forEach(r => {
      if (r.dateKey) r.dateKey = normalizeDateToAD(r.dateKey);
    });
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/special-days', async (req, res) => {
  const { dateKey, dayType, description } = req.body;
  if (!dateKey || !dayType || !description) {
    return res.status(400).json({ success: false, message: 'กรุณากรอกข้อมูลให้ครบถ้วน' });
  }
  const adDate = normalizeDateToAD(dateKey);
  try {
    await db.query(
      'INSERT INTO special_days (dateKey, dayType, description) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE dayType = ?, description = ?',
      [adDate, dayType, description, dayType, description]
    );
    if (dayType === 'holiday') {
      await db.query(
        'INSERT INTO holidays (holidayDate, description) VALUES (?, ?) ON DUPLICATE KEY UPDATE description = ?',
        [adDate, description, description]
      );
    } else {
      await db.query('DELETE FROM holidays WHERE holidayDate = ?', [adDate]);
    }
    res.json({ success: true, message: 'บันทึกข้อมูลสำเร็จ' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.delete('/api/special-days/:dateKey', async (req, res) => {
  const { dateKey } = req.params;
  const adDate = normalizeDateToAD(dateKey);
  try {
    await db.query('DELETE FROM special_days WHERE dateKey = ?', [adDate]);
    await db.query('DELETE FROM holidays WHERE holidayDate = ?', [adDate]);
    res.json({ success: true, message: 'ลบข้อมูลสำเร็จ' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Clear/Delete attendance records for a specific date
app.delete('/api/attendance', async (req, res) => {
  const rawDate = req.query.date;
  if (!rawDate) {
    return res.status(400).json({ success: false, message: 'กรุณาระบุวันที่ต้องการลบข้อมูล' });
  }
  const adDate = normalizeDateToAD(rawDate);
  try {
    const [result] = await db.query('DELETE FROM attendance WHERE attendanceDate = ?', [adDate]);
    res.json({
      success: true,
      deletedCount: result.affectedRows,
      message: `นำข้อมูลการเช็คชื่อวันที่ ${formatDateThai(adDate)} ออกเรียบร้อยแล้ว (${result.affectedRows} คน)`
    });
  } catch (err) {
    console.error('Error deleting attendance for date:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

// 6. Holidays Routes
app.get('/api/holidays', async (req, res) => {
  try {
    const [rows] = await db.query('SELECT holidayDate, description FROM holidays ORDER BY holidayDate ASC');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/holidays', async (req, res) => {
  const { holidayDate, description } = req.body;
  try {
    await db.query(
      'INSERT INTO holidays (holidayDate, description) VALUES (?, ?) ON DUPLICATE KEY UPDATE description = ?',
      [holidayDate, description, description]
    );
    res.json({ success: true, message: 'บันทึกวันหยุดสำเร็จ' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.delete('/api/holidays/:holidayDate', async (req, res) => {
  const { holidayDate } = req.params;
  try {
    await db.query('DELETE FROM holidays WHERE holidayDate = ?', [holidayDate]);
    res.json({ success: true, message: 'ลบวันหยุดสำเร็จ' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Get Leave Summary Report
app.post('/api/reports/summary', async (req, res) => {
  const { startDate, endDate, fiscalYear } = req.body;
  try {
    let sDate = startDate;
    let eDate = endDate;
    if (!sDate && !eDate && fiscalYear && !isNaN(parseInt(fiscalYear))) {
      const targetFY_BE = parseInt(fiscalYear);
      sDate = `${targetFY_BE - 544}-10-01`;
      eDate = `${targetFY_BE - 543}-09-30`;
    }

    let query = `
      SELECT 
        userId, fullName, position,
        COUNT(CASE WHEN status = 'อนุมัติ' THEN 1 END) as totalLeaves,
        SUM(CASE WHEN status = 'อนุมัติ' THEN totalDays ELSE 0 END) as totalDays
      FROM leave_data
      WHERE 1=1
    `;
    const params = [];

    if (sDate) {
      query += ' AND startDate >= ?';
      params.push(normalizeDateToAD(sDate));
    }
    if (eDate) {
      query += ' AND startDate <= ?';
      params.push(normalizeDateToAD(eDate));
    }

    query += ' GROUP BY userId, fullName, position ORDER BY totalDays DESC, totalLeaves DESC';
    const [rows] = await db.query(query, params);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get All Leave Report Data for Excel export and table view (supports filtering)
app.get('/api/reports/all', async (req, res) => {
  const { startDate, endDate, fiscalYear } = req.query;
  try {
    let sDate = startDate;
    let eDate = endDate;
    if (!sDate && !eDate && fiscalYear && !isNaN(parseInt(fiscalYear))) {
      const targetFY_BE = parseInt(fiscalYear);
      sDate = `${targetFY_BE - 544}-10-01`;
      eDate = `${targetFY_BE - 543}-09-30`;
    }

    let query = 'SELECT fullName, position, requestDate, leaveType, startDate, endDate, totalDays, status, pdfUrl FROM leave_data WHERE 1=1';
    const params = [];

    if (sDate) {
      query += ' AND startDate >= ?';
      params.push(normalizeDateToAD(sDate));
    }
    if (eDate) {
      query += ' AND startDate <= ?';
      params.push(normalizeDateToAD(eDate));
    }

    query += ' ORDER BY requestDate DESC, createdAt DESC, startDate DESC';
    const [rows] = await db.query(query, params);
    rows.forEach(r => {
      if (r.requestDate) r.requestDate = normalizeDateToAD(r.requestDate);
      if (r.startDate) r.startDate = normalizeDateToAD(r.startDate);
      if (r.endDate) r.endDate = normalizeDateToAD(r.endDate);
    });
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Calculate official leave days (excluding weekends & holidays)
app.post('/api/leaves/calculate-days', async (req, res) => {
  const { startDate, endDate, leaveType, isHalfDay } = req.body;
  
  if (isHalfDay) return res.json({ days: 0.5 });
  if (!startDate || !endDate) return res.json({ days: 0 });

  const adStartDate = normalizeDateToAD(startDate);
  const adEndDate = normalizeDateToAD(endDate);

  const start = new Date(adStartDate + 'T00:00:00Z');
  const end = new Date(adEndDate + 'T00:00:00Z');

  if (end < start) return res.json({ days: 0 });

  const workDayTypes = ['ลาป่วย', 'ลากิจส่วนตัว', 'ลาพักผ่อน', 'ลาไปช่วยเหลือภริยาที่คลอดบุตร'];
  let count = 0;

  if (workDayTypes.includes(leaveType)) {
    try {
      const [specialRows] = await db.query('SELECT dateKey, dayType FROM special_days');
      const specialMap = {};
      specialRows.forEach(row => {
        specialMap[normalizeDateToAD(row.dateKey)] = row.dayType;
      });

      let loopDate = new Date(start);
      while (loopDate <= end) {
        const dayOfWeek = loopDate.getUTCDay();
        const dateString = loopDate.toISOString().split('T')[0];
        const customType = specialMap[dateString];
        
        if (customType === 'workday') {
          count++; // Explicit compensatory workday
        } else if (customType === 'holiday') {
          // Explicit holiday (skipped)
        } else {
          // Default: exclude Sunday (0) and Saturday (6)
          if (dayOfWeek !== 0 && dayOfWeek !== 6) {
            count++;
          }
        }
        loopDate.setUTCDate(loopDate.getUTCDate() + 1);
      }
    } catch (e) {
      console.error('Holiday calculation error:', e);
      // Fallback: exclude weekends only
      let loopDate = new Date(start);
      while (loopDate <= end) {
        const dayOfWeek = loopDate.getUTCDay();
        if (dayOfWeek !== 0 && dayOfWeek !== 6) {
          count++;
        }
        loopDate.setUTCDate(loopDate.getUTCDate() + 1);
      }
    }
  } else {
    // Other leaves calculate all calendar days
    const diffTime = Math.abs(end - start);
    count = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;
  }

  // Fallback: If count is 0 because the requested date range falls on weekends/holidays,
  // count the actual calendar days so approved leave requests never display 0 days.
  if (count === 0) {
    const diffTime = Math.abs(end - start);
    count = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;
  }

  res.json({ days: count });
});

// Thai Date Formatting Helper
function formatDateThai(dateStr) {
  if (!dateStr) return '......';
  const months = [
    'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
    'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
  ];
  try {
    const adDateStr = normalizeDateToAD(dateStr);
    const d = new Date(adDateStr);
    if (isNaN(d.getTime())) return dateStr;
    return `${d.getUTCDate()} ${months[d.getUTCMonth()]} ${d.getUTCFullYear() + 543}`;
  } catch (e) {
    return dateStr;
  }
}

// Get Attendance list for a specific date
app.get('/api/attendance', async (req, res) => {
  const rawDate = req.query.date;
  if (!rawDate) {
    return res.status(400).json({ error: 'กรุณาระบุวันที่' });
  }
  const date = normalizeDateToAD(rawDate);

  try {
    // 1. Fetch all active approved users
    const [users] = await db.query(
      "SELECT userId, fullName, position, role, staffType FROM users WHERE status = 'approved' ORDER BY fullName ASC"
    );

    // 2. Fetch saved attendance records for this date
    const [attendanceRecords] = await db.query(
      "SELECT userId, status, memoNo FROM attendance WHERE attendanceDate = ?", 
      [date]
    );
    const attendanceMap = new Map(attendanceRecords.map(r => [r.userId, { status: r.status, memoNo: r.memoNo }]));

    // 3. Fetch overlapping leaves (approved only) for this date
    const [leaves] = await db.query(
      `SELECT leaveId, userId, leaveType, status 
       FROM leave_data 
       WHERE ? BETWEEN startDate AND endDate 
         AND status = 'อนุมัติ'`,
      [date]
    );
    const leavesMap = new Map(leaves.map(l => [l.userId, l]));

    // 3b. Fetch overlapping travel requests (approved only) for this date
    const [travels] = await db.query(
      `SELECT travelId, userId, subject, status 
       FROM travel_data 
       WHERE ? BETWEEN startDate AND endDate 
         AND status IN ('อนุมัติ', 'รับทราบ')`,
      [date]
    );
    const travelsMap = new Map(travels.map(t => [t.userId, t]));

    // 3c. Fetch unsubmitted sick leaves (past 120 days up to today)
    const nowUtc = new Date();
    const thaiNow = new Date(nowUtc.getTime() + (7 * 60 * 60 * 1000));
    const todayStr = thaiNow.toISOString().split('T')[0];

    const [allSickAtt] = await db.query(
      `SELECT userId, attendanceDate 
       FROM attendance 
       WHERE status = 'ลาป่วย' 
         AND attendanceDate >= DATE_SUB(CURDATE(), INTERVAL 45 DAY)
         AND attendanceDate <= CURDATE()
       ORDER BY attendanceDate DESC`
    );

    const [allSickLeaves] = await db.query(
      `SELECT userId, startDate, endDate, status 
       FROM leave_data 
       WHERE leaveType = 'ลาป่วย' 
         AND status IN ('อนุมัติ', 'รอการอนุมัติ')
         AND endDate >= DATE_SUB(CURDATE(), INTERVAL 60 DAY)`
    );

    const userSickLeavesMap = new Map();
    allSickLeaves.forEach(l => {
      const uId = l.userId;
      if (!userSickLeavesMap.has(uId)) userSickLeavesMap.set(uId, []);
      const s = normalizeDateToAD(l.startDate);
      const e = normalizeDateToAD(l.endDate);
      if (s && e) {
        userSickLeavesMap.get(uId).push({ start: s, end: e, status: l.status });
      }
    });

    const userUnsubmittedSickMap = new Map();
    allSickAtt.forEach(att => {
      const uId = att.userId;
      const attDate = normalizeDateToAD(att.attendanceDate);
      if (!attDate) return;

      const leavesList = userSickLeavesMap.get(uId) || [];
      const isCovered = leavesList.some(l => attDate >= l.start && attDate <= l.end);

      if (!isCovered) {
        if (!userUnsubmittedSickMap.has(uId)) {
          userUnsubmittedSickMap.set(uId, []);
        }
        userUnsubmittedSickMap.get(uId).push(attDate);
      }
    });

    // 4. Combine data
    const result = users.map(user => {
      const savedRecord = attendanceMap.get(user.userId);
      const savedStatus = savedRecord ? savedRecord.status : null;
      const savedMemoNo = savedRecord ? savedRecord.memoNo : null;
      const activeLeave = leavesMap.get(user.userId);
      const activeTravel = travelsMap.get(user.userId);

      const unsubmittedDates = userUnsubmittedSickMap.get(user.userId) || [];
      let unsubmittedSickInfo = null;
      if (unsubmittedDates.length > 0) {
        unsubmittedDates.sort((a, b) => b.localeCompare(a));
        const latestDate = unsubmittedDates[0];
        const dObj = new Date(latestDate + 'T00:00:00Z');
        const tObj = new Date(todayStr + 'T00:00:00Z');
        const diffMs = tObj.getTime() - dObj.getTime();
        const daysElapsed = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));

        unsubmittedSickInfo = {
          count: unsubmittedDates.length,
          dates: unsubmittedDates,
          datesFormatted: unsubmittedDates.map(d => formatDateThai(d)),
          latestDate: latestDate,
          latestDateFormatted: formatDateThai(latestDate),
          daysElapsed: daysElapsed
        };
      }
      
      let defaultStatus = 'มาปฏิบัติงาน';
      if (savedStatus) {
        defaultStatus = savedStatus;
      } else if (activeLeave) {
        // Auto map leave type to status
        const lt = activeLeave.leaveType;
        if (lt === 'ลาป่วย') defaultStatus = 'ลาป่วย';
        else if (lt === 'ลากิจส่วนตัว') defaultStatus = 'ลากิจ';
        else if (lt === 'ลาคลอดบุตร' || lt === 'ลาคลอด') defaultStatus = 'ลาคลอด';
        else if (lt === 'ลาพักผ่อน') defaultStatus = 'ลาพักผ่อน';
        else defaultStatus = lt; // Fallback to raw leave type
      } else if (activeTravel) {
        defaultStatus = 'เดินทางไปราชการ';
      }

      return {
        userId: user.userId,
        fullName: user.fullName,
        position: user.position,
        role: user.role,
        staffType: user.staffType,
        status: defaultStatus,
        hasSavedRecord: !!savedStatus,
        savedStatus: savedStatus,
        memoNo: savedMemoNo,
        activeLeave: activeLeave ? {
          leaveId: activeLeave.leaveId,
          leaveType: activeLeave.leaveType,
          status: activeLeave.status
        } : null,
        activeTravel: activeTravel ? {
          travelId: activeTravel.travelId,
          subject: activeTravel.subject,
          status: activeTravel.status
        } : null,
        unsubmittedSickInfo: unsubmittedSickInfo
      };
    });

    res.json(result);
  } catch (err) {
    console.error('Error fetching attendance:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Get Attendance Status / Audit for a specific date
app.get('/api/attendance/status', async (req, res) => {
  const rawDate = req.query.date;
  if (!rawDate) {
    return res.status(400).json({ error: 'กรุณาระบุวันที่' });
  }
  const date = normalizeDateToAD(rawDate);

  try {
    const [attStats] = await db.query(
      `SELECT 
         COUNT(*) as totalRecorded,
         SUM(CASE WHEN status = 'มาปฏิบัติงาน' THEN 1 ELSE 0 END) as presentCount,
         SUM(CASE WHEN status LIKE 'ลา%' THEN 1 ELSE 0 END) as leaveCount,
         SUM(CASE WHEN status = 'เดินทางไปราชการ' THEN 1 ELSE 0 END) as travelCount,
         SUM(CASE WHEN status = 'ขาด' THEN 1 ELSE 0 END) as absentCount,
         SUM(CASE WHEN status = 'มาสาย' THEN 1 ELSE 0 END) as lateCount,
         SUM(CASE WHEN status = 'ไม่ทราบสาเหตุ' THEN 1 ELSE 0 END) as unknownCount,
         MAX(updatedAt) as lastUpdated,
         MAX(updatedBy) as lastUpdatedBy
       FROM attendance 
       WHERE attendanceDate = ?`,
      [date]
    );

    const stat = attStats[0] || {};
    const totalRecorded = stat.totalRecorded || 0;
    const isRecorded = totalRecorded > 0;

    let updaterName = stat.lastUpdatedBy || null;
    if (stat.lastUpdatedBy) {
      const [u] = await db.query('SELECT fullName FROM users WHERE userId = ?', [stat.lastUpdatedBy]);
      if (u.length > 0) updaterName = u[0].fullName;
    }

    // Check holiday or weekend
    const [hols] = await db.query('SELECT description FROM holidays WHERE holidayDate = ?', [date]);
    const dObj = new Date(date + 'T00:00:00Z');
    const dayOfWeek = isNaN(dObj.getTime()) ? null : dObj.getUTCDay();
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
    const isHoliday = hols.length > 0;
    const holidayDesc = isHoliday ? hols[0].description : null;

    res.json({
      success: true,
      date,
      isRecorded,
      totalRecorded,
      counts: {
        present: stat.presentCount || 0,
        leave: stat.leaveCount || 0,
        travel: stat.travelCount || 0,
        absent: stat.absentCount || 0,
        late: stat.lateCount || 0,
        unknown: stat.unknownCount || 0
      },
      lastUpdated: stat.lastUpdated || null,
      updatedBy: updaterName,
      isWeekend,
      isHoliday,
      holidayDesc
    });
  } catch (err) {
    console.error('Error fetching attendance status:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Get Monthly Attendance Recording Status Report
app.get('/api/attendance/summary-report', async (req, res) => {
  try {
    let { month, year, startDate, endDate } = req.query;

    const now = new Date();
    let targetYear = year ? parseInt(year) : (now.getFullYear() > 2400 ? now.getFullYear() - 543 : now.getFullYear());
    if (targetYear > 2400) targetYear -= 543;
    let targetMonth = month ? parseInt(month) : (now.getMonth() + 1);

    let startStr, endStr;
    if (startDate && endDate) {
      startStr = normalizeDateToAD(startDate);
      endStr = normalizeDateToAD(endDate);
    } else {
      const padM = String(targetMonth).padStart(2, '0');
      const daysInMonth = new Date(targetYear, targetMonth, 0).getDate();
      startStr = `${targetYear}-${padM}-01`;
      endStr = `${targetYear}-${padM}-${String(daysInMonth).padStart(2, '0')}`;
    }

    // 1. Fetch total active approved users
    const [[activeUserRow]] = await db.query(
      "SELECT COUNT(*) as activeCount FROM users WHERE status = 'approved'"
    );
    const activeUsers = activeUserRow ? activeUserRow.activeCount : 0;

    // 2. Fetch holidays in range
    const [holidaysList] = await db.query(
      'SELECT holidayDate, description FROM holidays WHERE holidayDate BETWEEN ? AND ?',
      [startStr, endStr]
    );
    const holidayMap = new Map();
    holidaysList.forEach(h => {
      const hd = normalizeDateToAD(h.holidayDate);
      holidayMap.set(hd, h.description || 'วันหยุดราชการ');
    });

    // 3. Fetch attendance stats aggregated by date
    const [attRows] = await db.query(
      `SELECT 
         attendanceDate,
         COUNT(*) as totalRecorded,
         SUM(CASE WHEN status = 'มาปฏิบัติงาน' THEN 1 ELSE 0 END) as presentCount,
         SUM(CASE WHEN status LIKE 'ลา%' THEN 1 ELSE 0 END) as leaveCount,
         SUM(CASE WHEN status = 'เดินทางไปราชการ' THEN 1 ELSE 0 END) as travelCount,
         SUM(CASE WHEN status = 'ขาด' THEN 1 ELSE 0 END) as absentCount,
         SUM(CASE WHEN status = 'มาสาย' THEN 1 ELSE 0 END) as lateCount,
         SUM(CASE WHEN status = 'ไม่ทราบสาเหตุ' THEN 1 ELSE 0 END) as unknownCount,
         MAX(updatedAt) as lastUpdated,
         MAX(updatedBy) as lastUpdatedBy
       FROM attendance 
       WHERE attendanceDate BETWEEN ? AND ?
       GROUP BY attendanceDate`,
      [startStr, endStr]
    );

    // Map updaters to names
    const userIdsToFetch = [...new Set(attRows.map(r => r.lastUpdatedBy).filter(Boolean))];
    const updaterMap = new Map();
    if (userIdsToFetch.length > 0) {
      const [uRows] = await db.query(
        `SELECT userId, fullName FROM users WHERE userId IN (${userIdsToFetch.map(() => '?').join(',')})`,
        userIdsToFetch
      );
      uRows.forEach(u => updaterMap.set(u.userId, u.fullName));
    }

    const attMap = new Map();
    attRows.forEach(r => {
      const ad = normalizeDateToAD(r.attendanceDate);
      attMap.set(ad, {
        totalRecorded: r.totalRecorded || 0,
        presentCount: r.presentCount || 0,
        leaveCount: r.leaveCount || 0,
        travelCount: r.travelCount || 0,
        absentCount: r.absentCount || 0,
        lateCount: r.lateCount || 0,
        unknownCount: r.unknownCount || 0,
        lastUpdated: r.lastUpdated,
        updaterName: updaterMap.get(r.lastUpdatedBy) || r.lastUpdatedBy || '-'
      });
    });

    // Current date in Thailand (GMT+7)
    const nowUtc = new Date();
    const thaiTime = new Date(nowUtc.getTime() + (7 * 60 * 60 * 1000));
    const todayStr = thaiTime.toISOString().split('T')[0];

    const thaiDays = ['วันอาทิตย์', 'วันจันทร์', 'วันอังคาร', 'วันพุธ', 'วันพฤหัสบดี', 'วันศุกร์', 'วันเสาร์'];
    const thaiMonths = ['', 'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];

    const days = [];
    let cur = new Date(startStr + 'T00:00:00Z');
    const endLimit = new Date(endStr + 'T00:00:00Z');

    let totalDaysCount = 0;
    let workDaysCount = 0;
    let recordedDaysCount = 0;
    let missingDaysCount = 0;
    let holidayDaysCount = 0;
    let pendingDaysCount = 0;

    while (cur <= endLimit) {
      totalDaysCount++;
      const y = cur.getUTCFullYear();
      const m = String(cur.getUTCMonth() + 1).padStart(2, '0');
      const d = String(cur.getUTCDate()).padStart(2, '0');
      const dateStr = `${y}-${m}-${d}`;
      const dayOfWeek = cur.getUTCDay();
      const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
      const holidayDesc = holidayMap.get(dateStr) || null;
      const isWorkDay = !isWeekend && !holidayDesc;

      const att = attMap.get(dateStr);
      const isRecorded = att && att.totalRecorded > 0;

      let status = 'recorded';
      let statusLabel = 'บันทึกแล้ว';

      if (isRecorded) {
        status = 'recorded';
        statusLabel = 'บันทึกแล้ว';
        recordedDaysCount++;
        if (isWorkDay) workDaysCount++;
      } else if (isWeekend || holidayDesc) {
        status = 'holiday';
        statusLabel = holidayDesc ? `วันหยุด (${holidayDesc})` : 'วันหยุดสุดสัปดาห์';
        holidayDaysCount++;
      } else {
        workDaysCount++;
        if (dateStr <= todayStr) {
          status = 'missing';
          statusLabel = 'ยังไม่ได้บันทึก';
          missingDaysCount++;
        } else {
          status = 'pending';
          statusLabel = 'รอการบันทึก';
          pendingDaysCount++;
        }
      }

      const dayNum = cur.getUTCDate();
      const monthNum = cur.getUTCMonth() + 1;
      const yearBE = y + 543;
      const thaiFormatted = `${dayNum} ${thaiMonths[monthNum]} ${yearBE}`;

      days.push({
        date: dateStr,
        dayOfWeek,
        dayName: thaiDays[dayOfWeek],
        dateFormattedThai: thaiFormatted,
        isWeekend,
        isHoliday: !!holidayDesc,
        holidayDesc,
        isWorkDay,
        isRecorded,
        status,
        statusLabel,
        totalRecorded: att ? att.totalRecorded : 0,
        presentCount: att ? att.presentCount : 0,
        leaveCount: att ? att.leaveCount : 0,
        travelCount: att ? att.travelCount : 0,
        absentCount: att ? att.absentCount : 0,
        lateCount: att ? att.lateCount : 0,
        unknownCount: att ? att.unknownCount : 0,
        lastUpdated: att ? att.lastUpdated : null,
        updaterName: att ? att.updaterName : null
      });

      cur.setUTCDate(cur.getUTCDate() + 1);
    }

    const completionRate = workDaysCount > 0 ? Math.round((recordedDaysCount / workDaysCount) * 100) : 0;

    res.json({
      success: true,
      month: targetMonth,
      monthName: thaiMonths[targetMonth] || '',
      year: targetYear + 543,
      yearAD: targetYear,
      startDate: startStr,
      endDate: endStr,
      activeUsers,
      today: todayStr,
      stats: {
        totalDays: totalDaysCount,
        workDays: workDaysCount,
        recordedDays: recordedDaysCount,
        missingDays: missingDaysCount,
        holidayDays: holidayDaysCount,
        pendingDays: pendingDaysCount,
        completionRate
      },
      days
    });
  } catch (err) {
    console.error('Error in attendance summary report:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Save/Update Attendance records
app.post('/api/attendance', async (req, res) => {
  const { date, records, adminUserId } = req.body;

  if (!date || !records || !Array.isArray(records)) {
    return res.status(400).json({ success: false, message: 'ข้อมูลไม่ถูกต้อง' });
  }

  const adDate = normalizeDateToAD(date);
  const updater = adminUserId || 'admin';

  try {
    // Check if the updater is an admin
    const [adminUser] = await db.query("SELECT role FROM users WHERE userId = ?", [updater]);
    const updaterRole = adminUser.length > 0 ? adminUser[0].role : 'user';

    // 1. Fetch current status map for this date
    const [existing] = await db.query(
      "SELECT userId, status, memoNo FROM attendance WHERE attendanceDate = ?", 
      [adDate]
    );
    const existingMap = new Map(existing.map(r => [r.userId, { status: r.status, memoNo: r.memoNo }]));

    // 2. Loop to save and collect notification list
    const notifications = [];

    for (const record of records) {
      const { userId, status, memoNo } = record;
      if (!userId || !status) continue;

      const prev = existingMap.get(userId);
      const prevStatus = prev ? prev.status : null;

      // VALIDATION: If previous status was "ขาด" or "ไม่ทราบสาเหตุ" and status changes, require admin role & memoNo
      if (prevStatus === 'ขาด' || prevStatus === 'ไม่ทราบสาเหตุ') {
        if (status !== prevStatus) {
          if (updaterRole !== 'admin') {
            return res.status(403).json({ success: false, message: 'ไม่มีสิทธิ์ในการแก้ไขสถานะ ขาด/ไม่ทราบสาเหตุ' });
          }
          if (!memoNo || !memoNo.trim()) {
            return res.status(400).json({ success: false, message: 'กรุณากรอกเลขที่บันทึกข้อความชี้แจงเพื่อเปลี่ยนสถานะ' });
          }
        }
      }

      // Insert or update including memoNo
      await db.query(
        `INSERT INTO attendance (userId, attendanceDate, status, updatedBy, memoNo) 
         VALUES (?, ?, ?, ?, ?) 
         ON DUPLICATE KEY UPDATE 
           status = VALUES(status), 
           updatedBy = VALUES(updatedBy),
           memoNo = VALUES(memoNo)`,
        [userId, adDate, status, updater, memoNo ? memoNo.trim() : (prev ? prev.memoNo : null)]
      );

      // Automatically change previous "ไม่ทราบสาเหตุ" to "ขาด" when user returns to work ("มาปฏิบัติงาน")
      if (status === 'มาปฏิบัติงาน') {
        try {
          const [updateResult] = await db.query(
            `UPDATE attendance 
             SET status = 'ขาด', updatedBy = ? 
             WHERE userId = ? 
               AND attendanceDate < ? 
               AND status = 'ไม่ทราบสาเหตุ' 
               AND (memoNo IS NULL OR memoNo = '')`,
            [updater, userId, adDate]
          );
          if (updateResult.affectedRows > 0) {
            console.log(`✅ Automatically changed ${updateResult.affectedRows} 'ไม่ทราบสาเหตุ' records to 'ขาด' for user ${userId} (returned to work)`);
          }
        } catch (dbErr) {
          console.error(`Error auto-updating 'ไม่ทราบสาเหตุ' to 'ขาด' for user ${userId}:`, dbErr.message);
        }
      }
      
      // Check for notifications on change/new status
      if (status !== prevStatus) {
        // Special condition: "ขาด", "มาสาย", "ไม่ทราบสาเหตุ" (notify immediately)
        if (['ขาด', 'มาสาย', 'ไม่ทราบสาเหตุ'].includes(status)) {
          notifications.push({
            userId,
            type: 'warning',
            message: `📢 แจ้งเตือนการปฏิบัติงาน\nตรวจพบสถานะ "${status}" ของคุณในวันที่ ${formatDateThai(adDate)}\n\nกรุณาทำบันทึกข้อความเพื่อขอเซ็นชื่อปฏิบัติหน้าที่ย้อนหลังเท่านั้นครับ`
          });
        } 
        // Special condition: "มาปฏิบัติงาน" (notify if returning from sick leave)
        else if (status === 'มาปฏิบัติงาน') {
          // Find the user's most recent attendance status before this date
          const [lastRecord] = await db.query(
            `SELECT status, attendanceDate 
             FROM attendance 
             WHERE userId = ? AND attendanceDate < ? 
             ORDER BY attendanceDate DESC LIMIT 1`,
            [userId, adDate]
          );
          if (lastRecord.length > 0 && lastRecord[0].status === 'ลาป่วย') {
            const lastSickDate = lastRecord[0].attendanceDate;

            // Check if there is already an approved/pending sick leave request covering this lastSickDate
            const [leaves] = await db.query(
              `SELECT leaveId 
               FROM leave_data 
               WHERE userId = ? AND leaveType = 'ลาป่วย' 
                 AND ? BETWEEN startDate AND endDate 
                 AND status IN ('อนุมัติ', 'รอการอนุมัติ')`,
              [userId, lastSickDate]
            );

            if (leaves.length === 0) {
              const todayDateObj = new Date(adDate);
              const tomorrowObj = new Date(todayDateObj.getTime() + 24 * 60 * 60 * 1000);
              const tomorrowStr = tomorrowObj.toISOString().split('T')[0];

              notifications.push({
                userId,
                type: 'sick_return',
                message: `📢 แจ้งเตือนการยื่นใบลาย้อนหลัง\nเนื่องจากคุณได้กลับมาปฏิบัติหน้าที่ในวันที่ ${formatDateThai(adDate)} หลังจากลาป่วย\n\nกรุณาดำเนินการยื่นใบลาย้อนหลังในระบบให้เรียบร้อยภายใน 1 วัน (กำหนดส่งภายในวันที่ ${formatDateThai(tomorrowStr)})`
              });
            }
          }
        }
      }
    }

    // 3. Send notifications asynchronously
    if (notifications.length > 0) {
      const userIds = notifications.map(n => n.userId);
      const [users] = await db.query(
        "SELECT userId, lineUserId FROM users WHERE userId IN (?)", 
        [userIds]
      );
      const lineUserMap = new Map(users.map(u => [u.userId, u.lineUserId]));

      for (const n of notifications) {
        const lineUserId = lineUserMap.get(n.userId);
        if (lineUserId) {
          try {
            await sendLinePushMessage(lineUserId, n.message);
            console.log(`LINE Notification sent to user ${n.userId} for ${n.type}`);
          } catch (err) {
            console.error(`Error sending LINE notification to user ${n.userId}:`, err.message);
          }
        }
      }
    }

    res.json({ success: true, message: 'บันทึกข้อมูลการเข้าปฏิบัติงานเรียบร้อยแล้ว' });
  } catch (err) {
    console.error('Error saving attendance:', err.message);
    res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาดในการบันทึกข้อมูล: ' + err.message });
  }
});

// --- 1. Travel Permission APIs ---
app.post('/api/travel', async (req, res) => {
  const { userId, fullName, subject, destination, totalDays, budget, vehicleType, details, frontendUrl } = req.body;
  const startDate = normalizeDateToAD(req.body.startDate);
  const endDate = normalizeDateToAD(req.body.endDate);
  
  if (!userId || !fullName || !subject || !destination || !startDate || !endDate || !totalDays || !vehicleType) {
    return res.status(400).json({ success: false, message: 'กรุณากรอกข้อมูลให้ครบถ้วน' });
  }

  const travelId = require('crypto').randomUUID();
  try {
    await db.query(
      `INSERT INTO travel_data (travelId, userId, fullName, subject, destination, startDate, endDate, totalDays, budget, vehicleType, details, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'รับทราบ')`,
      [travelId, userId, fullName, subject, destination, startDate, endDate, totalDays, budget || 0, vehicleType, details || null]
    );

    // Notify LINE Admin Group if configured
    const adminGroupId = await getSettingValue('adminGroupId');
    if (adminGroupId) {
      let finalFrontendUrl = frontendUrl || 'https://service.npc.ac.th/npc_hr/';
      if (!finalFrontendUrl.endsWith('/')) {
        finalFrontendUrl += '/';
      }
      const flexMessage = {
        "type": "bubble",
        "header": { "type": "box", "layout": "vertical", "contents": [{ "type": "text", "text": "✈️ มีคำขอไปราชการใหม่", "weight": "bold", "size": "lg", "color": "#7c3aed" }] },
        "body": {
          "type": "box", "layout": "vertical", "contents": [
            { "type": "box", "layout": "baseline", "margin": "md", "contents": [{ "type": "text", "text": "ผู้ขอ:", "color": "#aaaaaa", "size": "sm", "flex": 2 }, { "type": "text", "text": fullName, "wrap": true, "color": "#666666", "size": "sm", "flex": 5 }] },
            { "type": "box", "layout": "baseline", "margin": "md", "contents": [{ "type": "text", "text": "เรื่อง:", "color": "#aaaaaa", "size": "sm", "flex": 2 }, { "type": "text", "text": subject, "wrap": true, "color": "#666666", "size": "sm", "flex": 5 }] },
            { "type": "box", "layout": "baseline", "margin": "md", "contents": [{ "type": "text", "text": "สถานที่:", "color": "#aaaaaa", "size": "sm", "flex": 2 }, { "type": "text", "text": destination, "wrap": true, "color": "#666666", "size": "sm", "flex": 5 }] },
            { "type": "box", "layout": "baseline", "margin": "md", "contents": [{ "type": "text", "text": "วันที่:", "color": "#aaaaaa", "size": "sm", "flex": 2 }, { "type": "text", "text": `${formatDateThai(startDate)} ถึง ${formatDateThai(endDate)}`, "wrap": true, "color": "#666666", "size": "sm", "flex": 5 }] },
            { "type": "box", "layout": "baseline", "margin": "md", "contents": [{ "type": "text", "text": "งบยืม:", "color": "#aaaaaa", "size": "sm", "flex": 2 }, { "type": "text", "text": `${parseFloat(budget || 0).toLocaleString()} บาท`, "wrap": true, "color": "#666666", "size": "sm", "flex": 5 }] }
          ]
        },
        "footer": {
          "type": "box", "layout": "vertical", "spacing": "sm", "contents": [
            { "type": "button", "style": "primary", "color": "#7c3aed", "action": { "type": "uri", "label": "กดเพื่อรับทราบ", "uri": `${finalFrontendUrl}index.html?page=travel-page` } },
            { "type": "button", "style": "primary", "color": "#0d9488", "action": { "type": "uri", "label": "📜 ออกคำสั่งไปราชการ", "uri": `${finalFrontendUrl}index.html?page=travel-order-page&travelId=${travelId}` } }
          ]
        }
      };
      await sendLineFlexMessage(adminGroupId, flexMessage, "มีคำขอไปราชการใหม่");
    }

    // Auto sync loan contract to SmartFlow immediately upon saving/writing (no need to wait for approval)
    syncTravelLoanToSmartFlow(travelId).catch(err => {
      console.error('Auto sync loan to SmartFlow on create error:', err);
    });

    res.json({ success: true, message: 'ยื่นคำขอไปราชการสำเร็จ' });
  } catch (err) {
    console.error('Error submitting travel:', err.message);
    res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาด: ' + err.message });
  }
});

app.get('/api/travel', async (req, res) => {
  const { userId, travelId } = req.query;
  try {
    let rows;
    const selectSql = `
      SELECT td.*, u.position as requesterPosition, u.staffType as requesterStaffType,
             (SELECT COUNT(*) FROM travel_clearances tc WHERE tc.travelId = td.travelId) as clearanceCount,
             (SELECT tc2.status FROM travel_clearances tc2 WHERE tc2.travelId = td.travelId ORDER BY tc2.createdAt DESC LIMIT 1) as clearanceStatus
      FROM travel_data td
      LEFT JOIN users u ON td.userId = u.userId
    `;
    if (travelId) {
      [rows] = await db.query(`${selectSql} WHERE td.travelId = ?`, [travelId]);
    } else if (userId) {
      [rows] = await db.query(`${selectSql} WHERE td.userId = ? ORDER BY td.createdAt DESC`, [userId]);
    } else {
      [rows] = await db.query(`${selectSql} ORDER BY td.createdAt DESC`);
    }
    rows.forEach(r => {
      if (r.startDate) r.startDate = normalizeDateToAD(r.startDate);
      if (r.endDate) r.endDate = normalizeDateToAD(r.endDate);
    });
    res.json(rows);
  } catch (err) {
    console.error('Error fetching travel data:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Update Travel Request (Admin/Owner)
app.put('/api/travel/:travelId', async (req, res) => {
  const { travelId } = req.params;
  const { subject, destination, startDate, endDate, totalDays, budget, vehicleType, details, status } = req.body;
  try {
    const [currentRows] = await db.query('SELECT status, details FROM travel_data WHERE travelId = ?', [travelId]);
    let newStatus = status || 'รับทราบ';
    if (newStatus === 'ส่งกลับแก้ไข' || newStatus === 'รอการอนุมัติ' || !status) {
      newStatus = 'รับทราบ';
    }

    const [result] = await db.query(
      `UPDATE travel_data 
       SET subject = ?, destination = ?, startDate = ?, endDate = ?, totalDays = ?, budget = ?, vehicleType = ?, details = ?, status = ?
       WHERE travelId = ?`,
      [subject, destination, startDate, endDate, totalDays, budget, vehicleType, details, newStatus, travelId]
    );
    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: 'ไม่พบข้อมูลคำขอเดินทางที่ต้องการแก้ไข' });
    }

    // Auto sync updated loan contract to SmartFlow immediately
    syncTravelLoanToSmartFlow(travelId).catch(err => {
      console.error('Auto sync loan to SmartFlow on update error:', err);
    });

    res.json({ success: true, message: 'แก้ไขข้อมูลคำขอเดินทางเรียบร้อยแล้ว' });
  } catch (err) {
    console.error('Error updating travel request:', err);
    res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาดในการแก้ไขข้อมูล: ' + err.message });
  }
});

// Delete Travel Request (Admin Only)
app.delete('/api/travel/:travelId', async (req, res) => {
  const { travelId } = req.params;
  try {
    await db.query('DELETE FROM travel_clearances WHERE travelId = ?', [travelId]);
    await db.query('DELETE FROM travel_reports WHERE travelId = ?', [travelId]);
    const [result] = await db.query('DELETE FROM travel_data WHERE travelId = ?', [travelId]);
    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: 'ไม่พบข้อมูลคำขอเดินทางไปราชการที่ต้องการลบ' });
    }
    res.json({ success: true, message: 'ลบข้อมูลคำขอเดินทางไปราชการเรียบร้อยแล้ว' });
  } catch (err) {
    console.error('Error deleting travel request:', err);
    res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาดในการลบข้อมูล: ' + err.message });
  }
});

// ==========================================
// --- SmartFlow API Integration Service ---
// ==========================================
const SMARTFLOW_API_URL = process.env.SMARTFLOW_API_URL || 'http://localhost:8001/api/v1';
const SMARTFLOW_PUBLIC_URL = 'https://service.npc.ac.th/npc_smartflow/api/v1';
const SMARTFLOW_API_TOKEN = process.env.SMARTFLOW_API_TOKEN || 'npc_smartflow_secret_token_2026';

async function fetchSmartFlow(subPath, options = {}, timeoutMs = 10000) {
  const candidates = [SMARTFLOW_API_URL];
  if (SMARTFLOW_API_URL.includes('localhost')) {
    candidates.push(SMARTFLOW_API_URL.replace('localhost', '127.0.0.1'));
  }
  if (!candidates.includes(SMARTFLOW_PUBLIC_URL)) {
    candidates.push(SMARTFLOW_PUBLIC_URL);
  }
  let lastErr = null;
  for (const base of candidates) {
    try {
      const res = await fetchWithTimeout(`${base}${subPath}`, options, timeoutMs);
      return { res, usedUrl: base };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('SmartFlow unreachable');
}

async function syncTravelLoanToSmartFlow(travelId) {
  try {
    const [travelRows] = await db.query(
      `SELECT td.*, u.position, u.staffType, u.lineUserId 
       FROM travel_data td 
       LEFT JOIN users u ON td.userId = u.userId 
       WHERE td.travelId = ?`,
      [travelId]
    );
    if (!travelRows || travelRows.length === 0) return { success: false, message: 'Travel record not found' };
    const travel = travelRows[0];

    let details = {};
    if (travel.details) {
      try { details = typeof travel.details === 'string' ? JSON.parse(travel.details) : travel.details; } catch(e) {}
    }

    // Check if this travel has an active loan request
    const hasLoan = details.hasLoan || parseFloat(travel.budget) > 0;
    if (!hasLoan) {
      return { success: false, message: 'No loan attached to this travel request' };
    }

    const payload = {
      systemSource: 'npc_hr',
      travelId: travel.travelId,
      contractNo: details.loan?.contractNo || `สย-${travel.travelId.substring(0, 8).toUpperCase()}`,
      docDate: details.docDate || travel.startDate,
      dueDate: details.loan?.dueDate || null,
      returnDays: parseInt(details.loan?.returnDays || 30),
      borrower: {
        userId: travel.userId,
        fullName: travel.fullName,
        position: travel.position || 'ครู',
        department: details.department || 'วิทยาลัยสารพัดช่างน่าน',
        staffType: travel.staffType || 'ครู',
        lineUserId: travel.lineUserId || null
      },
      travelDetails: {
        subject: travel.subject,
        destination: travel.destination,
        startDate: travel.startDate,
        endDate: travel.endDate,
        totalDays: parseFloat(travel.totalDays) || 0,
        projectId: details.projectId || null,
        expenseType: details.expenseType || 'claim'
      },
      loanBreakdown: {
        allowance: {
          amount: parseFloat(details.loan?.allowance || details.allowance?.total || 0),
          detail: details.allowance ? `${details.allowance.days || 1} วัน @ ${details.allowance.rate || 240} บ.` : ''
        },
        rent: {
          amount: parseFloat(details.loan?.rent || details.rent?.total || 0),
          detail: details.rent ? `${details.rent.days || 1} วัน @ ${details.rent.rate || 800} บ.` : ''
        },
        vehicle: {
          amount: parseFloat(details.loan?.fuel || details.vehicleData?.routeTotal || 0),
          detail: details.routes ? details.routes.map(r => `${r.from}->${r.to}`).join(', ') : ''
        },
        otherCost: {
          amount: parseFloat(details.loan?.other || details.otherCost || 0),
          detail: details.otherDetail || ''
        },
        totalLoanAmount: (parseFloat(details.loan?.allowance || details.allowance?.total || 0) +
                          parseFloat(details.loan?.rent || details.rent?.total || 0) +
                          parseFloat(details.loan?.fuel || details.vehicleData?.routeTotal || 0) +
                          parseFloat(details.loan?.other || details.otherCost || 0)) || parseFloat(details.loan?.loanAmount || travel.budget || 0),
        thaiBahtText: details.loan?.thaiBathText || ''
      },
      approvalInfo: await (async () => {
        let signers = { ...DEFAULT_EXECUTIVE_SIGNERS };
        try {
          const rawSigners = await getSettingValue('executive_signers');
          if (rawSigners) {
            const parsed = typeof rawSigners === 'string' ? JSON.parse(rawSigners) : rawSigners;
            const effDate = (parsed && parsed.effective_date) || '2026-12-01';
            const docDateAD = normalizeDateToAD(String(details.docDate || travel.startDate || '').substring(0, 10));
            if (!docDateAD || docDateAD >= effDate) {
              signers = { ...signers, ...parsed };
            }
          }
        } catch (_) {}
        return {
          approvedAt: new Date().toISOString(),
          directorName: signers.director || DEFAULT_EXECUTIVE_SIGNERS.director,
          directorTitle: signers.director_title || DEFAULT_EXECUTIVE_SIGNERS.director_title,
          deputyName: details.deputyName || signers.deputy_resources || DEFAULT_EXECUTIVE_SIGNERS.deputy_resources,
          deputyTitle: signers.deputy_resources_title || DEFAULT_EXECUTIVE_SIGNERS.deputy_resources_title,
          financeHeadName: 'นางสาวดวงดาว ไชยเขียว'
        };
      })()
    };

    console.log(`[SmartFlow Sync] Sending travel loan for ${travelId}...`);
    const { res, usedUrl } = await fetchSmartFlow('/travel-loans', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${SMARTFLOW_API_TOKEN}`,
        'X-API-Key': SMARTFLOW_API_TOKEN
      },
      body: JSON.stringify(payload)
    }, 10000);
    const targetUrl = `${usedUrl}/travel-loans`;

    const resJson = await res.json().catch(() => ({}));
    if (res.ok && resJson.success) {
      console.log(`[SmartFlow Sync] Success for ${travelId}:`, resJson.message);
      return { success: true, data: resJson };
    } else {
      console.warn(`[SmartFlow Sync] Response from ${targetUrl}:`, res.status, resJson);
      return { success: false, status: res.status, error: resJson };
    }
  } catch (err) {
    console.error(`[SmartFlow Sync] Connection error:`, err.message);
    return { success: false, error: err.message };
  }
}

async function syncTravelClearanceToSmartFlow(clearanceId) {
  try {
    const [clRows] = await db.query('SELECT * FROM travel_clearances WHERE clearanceId = ?', [clearanceId]);
    if (!clRows || clRows.length === 0) return { success: false, message: 'Clearance not found' };
    const cl = clRows[0];

    const spent = parseFloat(cl.totalSpent) || 0;
    const borrowed = parseFloat(cl.totalBorrowed) || 0;
    const refund = Math.max(0, borrowed - spent);

    const payload = {
      travelId: cl.travelId,
      clearanceId: cl.clearanceId,
      actualExpense: spent,
      refundAmount: refund,
      clearedAt: new Date().toISOString()
    };

    console.log(`[SmartFlow Sync] Sending clearance for ${clearanceId}...`);
    const { res, usedUrl } = await fetchSmartFlow('/travel-loans/clearance', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${SMARTFLOW_API_TOKEN}`,
        'X-API-Key': SMARTFLOW_API_TOKEN
      },
      body: JSON.stringify(payload)
    }, 10000);
    const targetUrl = `${usedUrl}/travel-loans/clearance`;

    const resJson = await res.json().catch(() => ({}));
    if (res.ok && resJson.success) {
      console.log(`[SmartFlow Sync] Clearance success for ${clearanceId}:`, resJson.message);
      return { success: true, data: resJson };
    } else {
      console.warn(`[SmartFlow Sync] Clearance response from ${targetUrl}:`, res.status, resJson);
      return { success: false, status: res.status, error: resJson };
    }
  } catch (err) {
    console.error(`[SmartFlow Sync] Clearance connection error:`, err.message);
    return { success: false, error: err.message };
  }
}

app.post('/api/travel/approve', async (req, res) => {
  const { travelId, status, comment } = req.body; // status: 'อนุมัติ', 'ไม่อนุมัติ', or 'ส่งกลับแก้ไข'
  if (!travelId || !status) {
    return res.status(400).json({ success: false, message: 'ข้อมูลไม่ครบถ้วน' });
  }
  try {
    const [current] = await db.query('SELECT details FROM travel_data WHERE travelId = ?', [travelId]);
    let detailsObj = {};
    if (current.length > 0 && current[0].details) {
      try { detailsObj = JSON.parse(current[0].details); } catch(e) {}
    }
    if (comment !== undefined) {
      detailsObj.returnComment = comment;
      detailsObj.returnDate = new Date().toISOString();
    } else if (status === 'อนุมัติ') {
      detailsObj.returnComment = ''; // Clear return comment on approval
    }

    await db.query('UPDATE travel_data SET status = ?, details = ? WHERE travelId = ?', [status, JSON.stringify(detailsObj), travelId]);

    if (status === 'ส่งกลับแก้ไข') {
      await db.query("UPDATE travel_clearances SET status = 'ส่งกลับแก้ไข' WHERE travelId = ?", [travelId]);
    }

    // Auto sync loan contract to SmartFlow when approved
    if (status === 'อนุมัติ') {
      syncTravelLoanToSmartFlow(travelId).catch(err => {
        console.error('Auto sync to SmartFlow error:', err);
      });
    }

    // Notify user via LINE bot
    const [travelRows] = await db.query('SELECT userId, subject, destination FROM travel_data WHERE travelId = ?', [travelId]);
    if (travelRows.length > 0) {
      const travel = travelRows[0];
      const [userRows] = await db.query('SELECT lineUserId FROM users WHERE userId = ?', [travel.userId]);
      if (userRows.length > 0 && userRows[0].lineUserId) {
        const lineUserId = userRows[0].lineUserId;
        let emoji = '📋';
        let msg = '';
        if (status === 'อนุมัติ') {
          emoji = '✅';
          msg = `${emoji} แจ้งเตือนการขออนุมัติเดินทางไปราชการ\n\nคำขอของคุณได้รับการพิจารณาเรียบร้อยแล้ว\n\nเรื่อง: ${travel.subject}\nปลายทาง: ${travel.destination}\nผลการพิจารณา: อนุมัติ`;
        } else if (status === 'ส่งกลับแก้ไข') {
          emoji = '↩️';
          msg = `${emoji} แจ้งเตือนการขออนุมัติเดินทางไปราชการ\n\nคำขอของคุณถูกส่งกลับเพื่อแก้ไข\n\nเรื่อง: ${travel.subject}\nปลายทาง: ${travel.destination}\nสถานะ: ส่งกลับแก้ไข`;
          if (comment && comment.trim()) {
            msg += `\nหมายเหตุจากแอดมิน: ${comment.trim()}`;
          }
          msg += `\n\nกรุณาเข้าสู่ระบบเพื่อแก้ไขและยื่นคำขออีกครั้ง`;
        } else {
          emoji = '❌';
          msg = `${emoji} แจ้งเตือนการขออนุมัติเดินทางไปราชการ\n\nคำขอของคุณได้รับการพิจารณาเรียบร้อยแล้ว\n\nเรื่อง: ${travel.subject}\nปลายทาง: ${travel.destination}\nผลการพิจารณา: ${status}`;
          if (comment && comment.trim()) {
            msg += `\nหมายเหตุ: ${comment.trim()}`;
          }
        }
        await sendLinePushMessage(lineUserId, msg);
      }
    }

    res.json({ success: true, message: `ดำเนินการ '${status}' เรียบร้อย` });
  } catch (err) {
    console.error('Error approving travel:', err.message);
    res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาด: ' + err.message });
  }
});

// Manual trigger for SmartFlow Travel Loan Sync
app.post('/api/travel/:travelId/smartflow-sync', async (req, res) => {
  try {
    const { travelId } = req.params;
    const result = await syncTravelLoanToSmartFlow(travelId);
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Check SmartFlow Connectivity Status
app.get('/api/smartflow/status', async (req, res) => {
  try {
    const { res: pingRes, usedUrl } = await fetchSmartFlow('/travel-loans/ping', {
      headers: { 'Authorization': `Bearer ${SMARTFLOW_API_TOKEN}` }
    }, 5000);
    const data = await pingRes.json().catch(() => ({}));
    res.json({ online: pingRes.ok, smartflowUrl: SMARTFLOW_PUBLIC_URL, internalUrl: usedUrl, response: data });
  } catch (err) {
    res.json({ online: false, smartflowUrl: SMARTFLOW_PUBLIC_URL, internalUrl: SMARTFLOW_API_URL, error: err.message });
  }
});

// Sync single user Line User ID to SmartFlow
async function syncUserLineIdToSmartFlow(fullName, lineUserId) {
  if (!fullName || !lineUserId) return { success: false, message: 'Missing fullName or lineUserId' };
  try {
    console.log(`[SmartFlow LineSync] Syncing Line ID for ${fullName}...`);
    const { res, usedUrl } = await fetchSmartFlow('/users/sync-line-user', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${SMARTFLOW_API_TOKEN}`,
        'X-API-Key': SMARTFLOW_API_TOKEN
      },
      body: JSON.stringify({ fullName, lineUserId })
    }, 10000);
    const targetUrl = `${usedUrl}/users/sync-line-user`;

    const resJson = await res.json().catch(() => ({}));
    if (res.ok && resJson.success) {
      console.log(`[SmartFlow LineSync] Linked ${fullName} -> ${lineUserId}:`, resJson.message);
      return { success: true, data: resJson };
    } else {
      console.warn(`[SmartFlow LineSync] Response for ${fullName}:`, res.status, resJson);
      return { success: false, status: res.status, error: resJson };
    }
  } catch (err) {
    console.error(`[SmartFlow LineSync] Error:`, err.message);
    return { success: false, error: err.message };
  }
}

// Bulk sync all users with Line User ID to SmartFlow
async function syncAllUsersLineIdToSmartFlow() {
  try {
    const [users] = await db.query('SELECT fullName, lineUserId FROM users WHERE lineUserId IS NOT NULL AND lineUserId != ""');
    if (!users || users.length === 0) return { success: true, message: 'ไม่พบผู้ใช้ที่ผูก Line User ID เพื่อซิงค์', count: 0 };

    console.log(`[SmartFlow LineSync] Bulk syncing ${users.length} users...`);
    const { res } = await fetchSmartFlow('/users/bulk-sync-line-users', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${SMARTFLOW_API_TOKEN}`,
        'X-API-Key': SMARTFLOW_API_TOKEN
      },
      body: JSON.stringify({ users })
    }, 10000);

    const resJson = await res.json().catch(() => ({}));
    return { success: res.ok && resJson.success, count: users.length, data: resJson };
  } catch (err) {
    console.error(`[SmartFlow LineSync] Bulk error:`, err.message);
    return { success: false, error: err.message };
  }
}

// Endpoint: Manual trigger single user Line ID sync
app.post('/api/smartflow/sync-user-line', async (req, res) => {
  try {
    const { fullName, lineUserId } = req.body || {};
    const result = await syncUserLineIdToSmartFlow(fullName, lineUserId);
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Endpoint: Lookup single user Line ID by name or username from npc_eleve
app.get('/api/users/lookup-line', async (req, res) => {
  const nameQuery = req.query.name || req.query.fullName || '';
  const usernameQuery = req.query.username || '';

  if (!nameQuery && !usernameQuery) {
    return res.status(400).json({ success: false, message: 'กรุณาระบุ name หรือ username เพื่อค้นหา' });
  }

  try {
    const normalize = (n) => {
      if (!n) return '';
      return String(n)
        .replace(/[\u200B-\u200D\uFEFF]/g, '')
        .replace(/\s+/g, '')
        .replace(/^(ว่าที่ร้อยตรีหญิง|ว่าที่ร้อยตรี|ว่าที่ร\.ต\.หญิง|ว่าที่ร\.ต\.|ศาสตราจารย์ดร\.|ศ\.ดร\.|รองศาสตราจารย์ดร\.|รศ\.ดร\.|ผู้ช่วยศาสตราจารย์ดร\.|ผศ\.ดร\.|ศาสตราจารย์|ศ\.|รองศาสตราจารย์|รศ\.|ผู้ช่วยศาสตราจารย์|ผศ\.|นางสาว|น\.ส\.|นาง|นาย|ดร\.|อาจารย์|อ\.)/u, '');
    };

    const targetNorm = normalize(nameQuery);

    const [rows] = await db.query(
      'SELECT userId, fullName, username, position, lineUserId, staffType FROM users WHERE lineUserId IS NOT NULL AND lineUserId != ""'
    );

    let matched = null;

    if (usernameQuery) {
      matched = rows.find(u => u.username && u.username.toLowerCase() === usernameQuery.toLowerCase());
    }

    if (!matched && targetNorm) {
      matched = rows.find(u => normalize(u.fullName) === targetNorm);
    }

    if (matched) {
      return res.json({
        success: true,
        user: {
          userId: matched.userId,
          fullName: matched.fullName,
          username: matched.username,
          position: matched.position,
          lineUserId: matched.lineUserId,
          staffType: matched.staffType
        }
      });
    }

    return res.status(404).json({
      success: false,
      message: 'ไม่พบผู้ใช้หรือยังไม่ได้ผูก Line User ID ในระบบ npc_eleve',
      searchedName: nameQuery,
      searchedUsername: usernameQuery
    });
  } catch (err) {
    console.error('Error in /api/users/lookup-line:', err.message);
    res.status(500).json({ success: false, message: err.message });
  }
});

// Endpoint: Bulk sync all users with Line ID to SmartFlow (supports both POST and GET)
app.all('/api/smartflow/sync-all-line-users', async (req, res) => {
  try {
    const result = await syncAllUsersLineIdToSmartFlow();
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// --- 2. Travel Report APIs ---
app.post('/api/travel-report', async (req, res) => {
  const { travelId, userId, fullName, reportDetail, benefits, organizer, budget, details } = req.body;
  if (!travelId || !userId || !fullName || !reportDetail || !benefits) {
    return res.status(400).json({ success: false, message: 'กรุณากรอกข้อมูลให้ครบถ้วน' });
  }

  const reportId = require('crypto').randomUUID();
  try {
    await db.query(
      `INSERT INTO travel_reports (reportId, travelId, userId, fullName, reportDetail, benefits, organizer, budget, details)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [reportId, travelId, userId, fullName, reportDetail, benefits, organizer || null, budget || 0.00, details || null]
    );
    res.json({ success: true, message: 'ส่งรายงานสรุปผลไปราชการสำเร็จ' });
  } catch (err) {
    console.error('Error submitting travel report:', err.message);
    res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาด: ' + err.message });
  }
});

app.get('/api/travel-report', async (req, res) => {
  const { userId, reportId } = req.query;
  try {
    let rows;
    if (reportId) {
      [rows] = await db.query(
        `SELECT r.*, t.subject, t.destination, t.startDate, t.endDate, t.details AS travelRequestDetails,
                u.position AS requesterPosition, u.staffType AS requesterStaffType
         FROM travel_reports r 
         JOIN travel_data t ON r.travelId = t.travelId 
         LEFT JOIN users u ON r.userId = u.userId
         WHERE r.reportId = ?`,
        [reportId]
      );
    } else if (userId) {
      [rows] = await db.query(
        `SELECT r.*, t.subject, t.destination, t.startDate, t.endDate, t.details AS travelRequestDetails,
                u.position AS requesterPosition, u.staffType AS requesterStaffType
         FROM travel_reports r 
         JOIN travel_data t ON r.travelId = t.travelId 
         LEFT JOIN users u ON r.userId = u.userId
         WHERE r.userId = ? ORDER BY r.createdAt DESC`,
        [userId]
      );
    } else {
      [rows] = await db.query(
        `SELECT r.*, t.subject, t.destination, t.startDate, t.endDate, t.details AS travelRequestDetails,
                u.position AS requesterPosition, u.staffType AS requesterStaffType
         FROM travel_reports r 
         JOIN travel_data t ON r.travelId = t.travelId 
         LEFT JOIN users u ON r.userId = u.userId
         ORDER BY r.createdAt DESC`
      );
    }
    rows.forEach(r => {
      if (r.startDate) r.startDate = normalizeDateToAD(r.startDate);
      if (r.endDate) r.endDate = normalizeDateToAD(r.endDate);
    });
    res.json(rows);
  } catch (err) {
    console.error('Error fetching travel reports:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// --- 2.5 Travel Clearance APIs ---
app.post('/api/travel-clearance', async (req, res) => {
  const { reportId, travelId, userId, fullName, totalSpent, totalBorrowed, details } = req.body;
  if (!reportId || !travelId || !userId || !fullName || details === undefined) {
    return res.status(400).json({ success: false, message: 'กรุณากรอกข้อมูลให้ครบถ้วน' });
  }

  const clearanceId = require('crypto').randomUUID();
  try {
    // Delete any existing clearance for this report to overwrite/update
    await db.query('DELETE FROM travel_clearances WHERE reportId = ?', [reportId]);

    await db.query(
      `INSERT INTO travel_clearances (clearanceId, reportId, travelId, userId, fullName, totalSpent, totalBorrowed, details, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'อนุมัติแล้ว')`,
      [clearanceId, reportId, travelId, userId, fullName, totalSpent || 0.00, totalBorrowed || 0.00, details]
    );

    // Auto-sync clearance to SmartFlow
    syncTravelClearanceToSmartFlow(clearanceId).catch(err => {
      console.error('Auto sync clearance to SmartFlow error:', err);
    });

    res.json({ success: true, message: 'ส่งเอกสารเคลียร์เงินยืมและอนุมัติเรียบร้อย' });
  } catch (err) {
    console.error('Error submitting travel clearance:', err.message);
    res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาด: ' + err.message });
  }
});

app.get('/api/travel-clearance', async (req, res) => {
  const { userId, reportId, clearanceId } = req.query;
  try {
    let rows;
    if (clearanceId) {
      [rows] = await db.query('SELECT * FROM travel_clearances WHERE clearanceId = ?', [clearanceId]);
    } else if (reportId) {
      [rows] = await db.query('SELECT * FROM travel_clearances WHERE reportId = ?', [reportId]);
    } else if (userId) {
      [rows] = await db.query('SELECT * FROM travel_clearances WHERE userId = ? ORDER BY createdAt DESC', [userId]);
    } else {
      [rows] = await db.query('SELECT * FROM travel_clearances ORDER BY createdAt DESC');
    }
    res.json(rows);
  } catch (err) {
    console.error('Error fetching travel clearances:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/travel-clearance/approve', async (req, res) => {
  const { clearanceId, status } = req.body; // status: 'อนุมัติแล้ว', 'ปฏิเสธ'
  if (!clearanceId || !status) {
    return res.status(400).json({ success: false, message: 'ข้อมูลไม่ครบถ้วน' });
  }
  try {
    await db.query('UPDATE travel_clearances SET status = ? WHERE clearanceId = ?', [status, clearanceId]);

    // Auto sync clearance to SmartFlow when approved
    if (status === 'อนุมัติแล้ว') {
      syncTravelClearanceToSmartFlow(clearanceId).catch(err => {
        console.error('Auto sync clearance to SmartFlow error:', err);
      });
    }

    res.json({ success: true, message: `ดำเนินการ '${status}' เรียบร้อย` });
  } catch (err) {
    console.error('Error approving travel clearance:', err.message);
    res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาด: ' + err.message });
  }
});

// Manual trigger for SmartFlow Clearance Sync
app.post('/api/travel-clearance/:clearanceId/smartflow-sync', async (req, res) => {
  try {
    const { clearanceId } = req.params;
    const result = await syncTravelClearanceToSmartFlow(clearanceId);
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/training', async (req, res) => {
  const { userId, fullName, courseName, organizer, hours, location } = req.body;
  const startDate = normalizeDateToAD(req.body.startDate);
  const endDate = normalizeDateToAD(req.body.endDate);
  
  if (!userId || !fullName || !courseName || !organizer || !startDate || !endDate || !hours || !location) {
    return res.status(400).json({ success: false, message: 'กรุณากรอกข้อมูลให้ครบถ้วน' });
  }

  const trainingId = require('crypto').randomUUID();
  try {
    await db.query(
      `INSERT INTO training_data (trainingId, userId, fullName, courseName, organizer, startDate, endDate, hours, location)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [trainingId, userId, fullName, courseName, organizer, startDate, endDate, hours, location]
    );
    res.json({ success: true, message: 'บันทึกประวัติการอบรมสำเร็จ' });
  } catch (err) {
    console.error('Error submitting training record:', err.message);
    res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาด: ' + err.message });
  }
});

app.get('/api/training', async (req, res) => {
  const { userId } = req.query;
  try {
    let rows;
    if (userId) {
      [rows] = await db.query('SELECT * FROM training_data WHERE userId = ? ORDER BY createdAt DESC', [userId]);
    } else {
      [rows] = await db.query('SELECT * FROM training_data ORDER BY createdAt DESC');
    }
    rows.forEach(r => {
      if (r.startDate) r.startDate = normalizeDateToAD(r.startDate);
      if (r.endDate) r.endDate = normalizeDateToAD(r.endDate);
    });
    res.json(rows);
  } catch (err) {
    console.error('Error fetching training records:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// --- 4. College Activities APIs ---
app.get('/api/activities', async (req, res) => {
  const { userId } = req.query;
  try {
    const [acts] = await db.query('SELECT * FROM activities ORDER BY activityDate DESC');
    
    // If userId provided, check which activities they have registered for
    let registrations = [];
    if (userId) {
      const [regs] = await db.query('SELECT activityId FROM activity_participants WHERE userId = ?', [userId]);
      registrations = regs.map(r => r.activityId);
    }

    const result = acts.map(act => ({
      ...act,
      isRegistered: registrations.includes(act.activityId)
    }));

    result.forEach(act => {
      if (act.activityDate) act.activityDate = normalizeDateToAD(act.activityDate);
    });

    res.json(result);
  } catch (err) {
    console.error('Error fetching activities:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/activities', async (req, res) => {
  const { activityName, location } = req.body;
  const activityDate = normalizeDateToAD(req.body.activityDate);
  
  if (!activityName || !activityDate || !location) {
    return res.status(400).json({ success: false, message: 'ข้อมูลไม่ครบถ้วน' });
  }

  const activityId = require('crypto').randomUUID();
  try {
    await db.query(
      'INSERT INTO activities (activityId, activityName, activityDate, location) VALUES (?, ?, ?, ?)',
      [activityId, activityName, activityDate, location]
    );
    res.json({ success: true, message: 'สร้างกิจกรรมใหม่สำเร็จ' });
  } catch (err) {
    console.error('Error creating activity:', err.message);
    res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาด: ' + err.message });
  }
});

app.post('/api/activities/register', async (req, res) => {
  const { activityId, userId, fullName, position } = req.body;
  if (!activityId || !userId || !fullName || !position) {
    return res.status(400).json({ success: false, message: 'ข้อมูลไม่ครบถ้วน' });
  }
  try {
    await db.query(
      'INSERT INTO activity_participants (activityId, userId, fullName, position) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE registeredAt = CURRENT_TIMESTAMP',
      [activityId, userId, fullName, position]
    );
    res.json({ success: true, message: 'ยืนยันการเข้าร่วมกิจกรรมสำเร็จ' });
  } catch (err) {
    console.error('Error registering for activity:', err.message);
    res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาด: ' + err.message });
  }
});

app.get('/api/activities/participants/:activityId', async (req, res) => {
  const { activityId } = req.params;
  try {
    const [rows] = await db.query(
      'SELECT fullName, position, registeredAt FROM activity_participants WHERE activityId = ? ORDER BY registeredAt ASC',
      [activityId]
    );
    res.json(rows);
  } catch (err) {
    console.error('Error fetching activity participants:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Initialize database tables
(async () => {
  try {
    // 1. attendance
    await db.query(`
      CREATE TABLE IF NOT EXISTS attendance (
        attendanceId INT AUTO_INCREMENT PRIMARY KEY,
        userId VARCHAR(50) NOT NULL,
        attendanceDate DATE NOT NULL,
        status VARCHAR(50) NOT NULL,
        updatedBy VARCHAR(50) NOT NULL,
        updatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        memoNo VARCHAR(100) DEFAULT NULL,
        UNIQUE KEY unique_user_date (userId, attendanceDate)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // Alter table to add memoNo if it exists but is missing the column
    try {
      const [cols] = await db.query("SHOW COLUMNS FROM attendance LIKE 'memoNo'");
      if (cols.length === 0) {
        await db.query("ALTER TABLE attendance ADD COLUMN memoNo VARCHAR(100) DEFAULT NULL");
        console.log("✅ Added column 'memoNo' to 'attendance' table successfully.");
      }
    } catch (colErr) {
      console.error("⚠️ Error checking/adding column 'memoNo':", colErr.message);
    }

    // Alter table to add email in users table if missing
    try {
      const [uCols] = await db.query("SHOW COLUMNS FROM users LIKE 'email'");
      if (uCols.length === 0) {
        await db.query("ALTER TABLE users ADD COLUMN email VARCHAR(150) DEFAULT NULL AFTER username");
        console.log("✅ Added column 'email' to 'users' table successfully.");
      }
    } catch (colErr) {
      console.error("⚠️ Error checking/adding column 'email' in users:", colErr.message);
    }

    // 2. travel_data
    await db.query(`
      CREATE TABLE IF NOT EXISTS travel_data (
        travelId VARCHAR(50) PRIMARY KEY,
        userId VARCHAR(50) NOT NULL,
        fullName VARCHAR(100) NOT NULL,
        subject VARCHAR(255) NOT NULL,
        destination VARCHAR(255) NOT NULL,
        startDate DATE NOT NULL,
        endDate DATE NOT NULL,
        totalDays DECIMAL(5, 2) NOT NULL,
        budget DECIMAL(10, 2) DEFAULT 0.00,
        vehicleType VARCHAR(100) NOT NULL,
        status VARCHAR(50) DEFAULT 'รอการอนุมัติ',
        createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 3. travel_reports
    await db.query(`
      CREATE TABLE IF NOT EXISTS travel_reports (
        reportId VARCHAR(50) PRIMARY KEY,
        travelId VARCHAR(50) NOT NULL,
        userId VARCHAR(50) NOT NULL,
        fullName VARCHAR(100) NOT NULL,
        reportDetail LONGTEXT NOT NULL,
        benefits LONGTEXT NOT NULL,
        organizer VARCHAR(255) NULL,
        budget DECIMAL(10, 2) DEFAULT 0.00,
        details LONGTEXT NULL,
        createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // Ensure columns support large JSON / base64 images (LONGTEXT) without acquiring unnecessary DDL locks on every restart
    try {
      const longtextTargets = [
        ['travel_reports', 'details'],
        ['travel_reports', 'reportDetail'],
        ['travel_reports', 'benefits'],
        ['travel_data', 'details'],
        ['travel_clearances', 'details']
      ];
      for (const [tbl, col] of longtextTargets) {
        const [colRows] = await db.query(
          `SELECT DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
          [tbl, col]
        );
        if (colRows.length > 0 && String(colRows[0].DATA_TYPE || '').toLowerCase() !== 'longtext') {
          await db.query(`ALTER TABLE \`${tbl}\` MODIFY COLUMN \`${col}\` LONGTEXT NULL`);
        }
      }
      await db.query(`UPDATE travel_data SET status = 'รับทราบ' WHERE status = 'รอการอนุมัติ'`);
    } catch (alterErr) {
      console.log('Notice on modifying columns to LONGTEXT:', alterErr.message);
    }

    // 4. training_data
    await db.query(`
      CREATE TABLE IF NOT EXISTS training_data (
        trainingId VARCHAR(50) PRIMARY KEY,
        userId VARCHAR(50) NOT NULL,
        fullName VARCHAR(100) NOT NULL,
        courseName VARCHAR(255) NOT NULL,
        organizer VARCHAR(255) NOT NULL,
        startDate DATE NOT NULL,
        endDate DATE NOT NULL,
        hours DECIMAL(5, 2) NOT NULL,
        location VARCHAR(255) NOT NULL,
        createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 5. activities
    await db.query(`
      CREATE TABLE IF NOT EXISTS activities (
        activityId VARCHAR(50) PRIMARY KEY,
        activityName VARCHAR(255) NOT NULL,
        activityDate DATE NOT NULL,
        location VARCHAR(255) NOT NULL,
        createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 6. activity_participants
    await db.query(`
      CREATE TABLE IF NOT EXISTS activity_participants (
        id INT AUTO_INCREMENT PRIMARY KEY,
        activityId VARCHAR(50) NOT NULL,
        userId VARCHAR(50) NOT NULL,
        fullName VARCHAR(100) NOT NULL,
        position VARCHAR(100) NOT NULL,
        registeredAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY unique_user_activity (activityId, userId)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 7. special_days
    await db.query(`
      CREATE TABLE IF NOT EXISTS special_days (
        dateKey DATE PRIMARY KEY,
        dayType VARCHAR(50) NOT NULL,
        description VARCHAR(255) NOT NULL,
        updatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS travel_orders (
        orderId VARCHAR(64) PRIMARY KEY,
        travelId VARCHAR(64) NULL,
        orderNumber VARCHAR(50) NULL,
        orderYear VARCHAR(10) NULL,
        orderSeq INT NULL,
        orderDate DATE NULL,
        subject TEXT NULL,
        introText TEXT NULL,
        authorityText TEXT NULL,
        travelersJson LONGTEXT NULL,
        closingText TEXT NULL,
        effectiveText TEXT NULL,
        signerName VARCHAR(255) NULL,
        signerTitle VARCHAR(255) NULL,
        createdBy VARCHAR(64) NULL,
        createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    try {
      const [spCount] = await db.query('SELECT COUNT(*) as cnt FROM special_days');
      if (spCount[0].cnt === 0) {
        const [hols] = await db.query('SELECT holidayDate, description FROM holidays');
        for (const h of hols) {
          await db.query('INSERT IGNORE INTO special_days (dateKey, dayType, description) VALUES (?, ?, ?)', [h.holidayDate, 'holiday', h.description || 'วันหยุดราชการ']);
        }
      }
    } catch(e) {}

    console.log('✅ All portal database tables verified/created successfully.');
  } catch (err) {
    console.error('Error creating portal tables:', err.message);
  }
})();

// --- TRAVEL ORDERS (คำสั่งไปราชการ) ---
app.get('/api/travel-orders/next-number', async (req, res) => {
  try {
    const nowYearBE = String(new Date().getFullYear() + 543);
    const year = String(req.query.year || nowYearBE).trim();
    const [rows] = await db.query(
      'SELECT COALESCE(MAX(orderSeq), 0) AS maxSeq FROM travel_orders WHERE orderYear = ?',
      [year]
    );
    const maxDbSeq = parseInt(rows[0]?.maxSeq, 10) || 0;
    const baseKey = `travel_order_next_seq_${year}`;
    const baseVal = parseInt(await getSettingValue(baseKey), 10) || 1;
    const nextSeq = Math.max(maxDbSeq + 1, baseVal);
    res.json({ success: true, year, nextSeq, orderNumber: `${nextSeq} / ${year}` });
  } catch (err) {
    console.error('Error getting next travel order number:', err.message);
    res.status(500).json({ success: false, message: err.message });
  }
});

app.get('/api/travel-orders', async (req, res) => {
  const { orderId, travelId } = req.query;
  try {
    let rows;
    if (orderId) {
      [rows] = await db.query('SELECT * FROM travel_orders WHERE orderId = ?', [orderId]);
    } else if (travelId) {
      [rows] = await db.query('SELECT * FROM travel_orders WHERE travelId = ? ORDER BY createdAt DESC', [travelId]);
    } else {
      [rows] = await db.query('SELECT * FROM travel_orders ORDER BY CAST(orderYear AS UNSIGNED) DESC, orderSeq DESC, createdAt DESC');
    }
    rows.forEach(r => {
      if (r.orderDate) r.orderDate = normalizeDateToAD(r.orderDate);
    });
    res.json(rows);
  } catch (err) {
    console.error('Error fetching travel orders:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/travel-orders', async (req, res) => {
  const {
    orderId, travelId, orderNumber, orderYear, orderSeq, orderDate,
    subject, introText, authorityText, travelersJson, closingText,
    effectiveText, signerName, signerTitle, createdBy
  } = req.body;
  try {
    const id = orderId || require('crypto').randomUUID();
    const yr = String(orderYear || (new Date().getFullYear() + 543)).trim();
    const seq = parseInt(orderSeq, 10) || 1;
    const oDate = orderDate ? normalizeDateToAD(orderDate) : normalizeDateToAD(new Date());

    const [existing] = await db.query('SELECT orderId FROM travel_orders WHERE orderId = ?', [id]);
    if (existing.length > 0) {
      await db.query(
        `UPDATE travel_orders
         SET travelId = ?, orderNumber = ?, orderYear = ?, orderSeq = ?, orderDate = ?,
             subject = ?, introText = ?, authorityText = ?, travelersJson = ?,
             closingText = ?, effectiveText = ?, signerName = ?, signerTitle = ?
         WHERE orderId = ?`,
        [travelId || null, orderNumber, yr, seq, oDate, subject, introText, authorityText, travelersJson || '[]', closingText, effectiveText, signerName, signerTitle, id]
      );
    } else {
      await db.query(
        `INSERT INTO travel_orders (orderId, travelId, orderNumber, orderYear, orderSeq, orderDate, subject, introText, authorityText, travelersJson, closingText, effectiveText, signerName, signerTitle, createdBy)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, travelId || null, orderNumber, yr, seq, oDate, subject, introText, authorityText, travelersJson || '[]', closingText, effectiveText, signerName, signerTitle, createdBy || null]
      );
    }

    // Advance next-seq setting if this order seq >= current setting
    const baseKey = `travel_order_next_seq_${yr}`;
    await db.query(
      'INSERT INTO app_settings (settingKey, settingValue) VALUES (?, ?) ON DUPLICATE KEY UPDATE settingValue = GREATEST(CAST(settingValue AS UNSIGNED), ?)',
      [baseKey, String(seq + 1), seq + 1]
    ).catch(() => {});

    res.json({ success: true, orderId: id, message: 'บันทึกคำสั่งไปราชการเรียบร้อยแล้ว' });
  } catch (err) {
    console.error('Error saving travel order:', err.message);
    res.status(500).json({ success: false, message: err.message });
  }
});

app.delete('/api/travel-orders/:orderId', async (req, res) => {
  try {
    await db.query('DELETE FROM travel_orders WHERE orderId = ?', [req.params.orderId]);
    res.json({ success: true, message: 'ลบคำสั่งไปราชการเรียบร้อยแล้ว' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// --- PERSONNEL OVERVIEW & ACADEMIC REPORT API ---
app.get('/api/reports/personnel-overview', async (req, res) => {
  try {
    const { fiscalYear, startDate, endDate, userId } = req.query;

    let fyBE = fiscalYear && fiscalYear !== 'custom' && fiscalYear !== 'all' ? parseInt(fiscalYear, 10) : null;
    if (!fyBE && !startDate && !endDate) {
      const now = new Date();
      const m = now.getMonth() + 1;
      const yAD = now.getFullYear();
      fyBE = (m >= 10 ? yAD + 1 : yAD) + 543;
    }

    let rangeStartAD = startDate ? normalizeDateToAD(startDate) : null;
    let rangeEndAD = endDate ? normalizeDateToAD(endDate) : null;
    if (fyBE && (!rangeStartAD || !rangeEndAD)) {
      const fyAD = fyBE > 2400 ? fyBE - 543 : fyBE;
      rangeStartAD = `${fyAD - 1}-10-01`;
      rangeEndAD = `${fyAD}-09-30`;
    }

    const toBEStr = (adStr) => {
      if (!adStr) return '';
      const p = adStr.split('-');
      if (p.length !== 3) return adStr;
      return `${parseInt(p[0], 10) + 543}-${p[1]}-${p[2]}`;
    };
    const rangeStartBE = toBEStr(rangeStartAD);
    const rangeEndBE = toBEStr(rangeEndAD);

    const buildDateSql = (col) => {
      if (!rangeStartAD || !rangeEndAD) return { sql: '1=1', params: [] };
      return {
        sql: `((${col} >= ? AND ${col} <= ?) OR (${col} >= ? AND ${col} <= ?))`,
        params: [rangeStartAD, rangeEndAD, rangeStartBE, rangeEndBE]
      };
    };

    const filterUser = userId && userId !== 'all' ? String(userId).trim() : null;

    // 1. Fetch users
    let usersQuery = `SELECT userId, fullName, position, staffType, role, status FROM users WHERE status = 'approved'`;
    const usersParams = [];
    if (filterUser) {
      usersQuery += ` AND userId = ?`;
      usersParams.push(filterUser);
    }
    usersQuery += ` ORDER BY fullName ASC`;
    const [usersRows] = await db.query(usersQuery, usersParams);

    const userMap = {};
    usersRows.forEach(u => {
      userMap[u.userId] = {
        userId: u.userId,
        fullName: u.fullName,
        position: u.position || '-',
        staffType: u.staffType || '-',
        leaveCounts: { sickDays: 0, personalDays: 0, vacationDays: 0, maternityDays: 0, otherDays: 0, totalLeaveDays: 0, totalLeaveTimes: 0 },
        attendanceCounts: { absentDays: 0, lateDays: 0, normalDays: 0, totalRecords: 0 },
        travelCounts: { travelTimes: 0, travelDays: 0, travelBudget: 0 },
        trainingCounts: { trainingTimes: 0, trainingHours: 0 },
        activityCounts: { activityTimes: 0 }
      };
    });

    // 2. Leaves
    const lvDate = buildDateSql('l.startDate');
    let lvSql = `SELECT l.leaveId, l.userId, l.fullName, COALESCE(u.position, l.position, '-') AS position, l.leaveType, l.startDate, l.endDate, l.totalDays, l.reason, l.status
                 FROM leave_data l
                 LEFT JOIN users u ON l.userId = u.userId
                 WHERE ${lvDate.sql} AND l.status NOT IN ('ไม่อนุมัติ', 'ยกเลิกโดยผู้ใช้', 'ยกเลิก') AND l.status NOT LIKE '%ยกเลิก%'`;
    const lvParams = [...lvDate.params];
    if (filterUser) {
      lvSql += ` AND l.userId = ?`;
      lvParams.push(filterUser);
    }
    lvSql += ` ORDER BY l.startDate DESC, l.createdAt DESC`;
    const [leaveDetails] = await db.query(lvSql, lvParams);

    leaveDetails.forEach(l => {
      l.startDate = normalizeDateToAD(l.startDate);
      l.endDate = normalizeDateToAD(l.endDate);
      const bucket = userMap[l.userId];
      if (!bucket) return;
      const days = parseFloat(l.totalDays) || 0;
      const lt = String(l.leaveType || '');
      bucket.leaveCounts.totalLeaveTimes += 1;
      bucket.leaveCounts.totalLeaveDays += days;
      if (lt.includes('ป่วย')) bucket.leaveCounts.sickDays += days;
      else if (lt.includes('กิจ')) bucket.leaveCounts.personalDays += days;
      else if (lt.includes('พักผ่อน')) bucket.leaveCounts.vacationDays += days;
      else if (lt.includes('คลอด')) bucket.leaveCounts.maternityDays += days;
      else bucket.leaveCounts.otherDays += days;
    });

    // 3. Attendance (ขาด / มาสาย / ปฏิบัติงาน)
    const attDate = buildDateSql('a.attendanceDate');
    let attSql = `SELECT a.attendanceId, a.userId, COALESCE(u.fullName, '-') AS fullName, COALESCE(u.position, '-') AS position, a.attendanceDate, a.status, a.memoNo
                  FROM attendance a
                  LEFT JOIN users u ON a.userId = u.userId
                  WHERE ${attDate.sql}`;
    const attParams = [...attDate.params];
    if (filterUser) {
      attSql += ` AND a.userId = ?`;
      attParams.push(filterUser);
    }
    attSql += ` ORDER BY a.attendanceDate DESC`;
    const [attendanceDetails] = await db.query(attSql, attParams);

    attendanceDetails.forEach(a => {
      a.attendanceDate = normalizeDateToAD(a.attendanceDate);
      const bucket = userMap[a.userId];
      if (!bucket) return;
      const st = String(a.status || '');
      bucket.attendanceCounts.totalRecords += 1;
      if (st.includes('ขาด')) bucket.attendanceCounts.absentDays += 1;
      else if (st.includes('สาย')) bucket.attendanceCounts.lateDays += 1;
      else bucket.attendanceCounts.normalDays += 1;
    });

    // 4. Travel
    const trDate = buildDateSql('t.startDate');
    let trSql = `SELECT t.travelId, t.userId, t.fullName, COALESCE(u.position, '-') AS position, t.subject, t.destination, t.startDate, t.endDate, t.totalDays, t.budget, t.vehicleType, t.status
                 FROM travel_data t
                 LEFT JOIN users u ON t.userId = u.userId
                 WHERE ${trDate.sql} AND t.status NOT IN ('ไม่อนุมัติ', 'ยกเลิกโดยผู้ใช้', 'ยกเลิก') AND t.status NOT LIKE '%ยกเลิก%'`;
    const trParams = [...trDate.params];
    if (filterUser) {
      trSql += ` AND t.userId = ?`;
      trParams.push(filterUser);
    }
    trSql += ` ORDER BY t.startDate DESC`;
    const [travelDetails] = await db.query(trSql, trParams);

    travelDetails.forEach(t => {
      t.startDate = normalizeDateToAD(t.startDate);
      t.endDate = normalizeDateToAD(t.endDate);
      const bucket = userMap[t.userId];
      if (!bucket) return;
      bucket.travelCounts.travelTimes += 1;
      bucket.travelCounts.travelDays += parseFloat(t.totalDays) || 0;
      bucket.travelCounts.travelBudget += parseFloat(t.budget) || 0;
    });

    // 5. Training
    const tnDate = buildDateSql('tn.startDate');
    let tnSql = `SELECT tn.trainingId, tn.userId, tn.fullName, COALESCE(u.position, '-') AS position, tn.courseName, tn.organizer, tn.startDate, tn.endDate, tn.hours, tn.location
                 FROM training_data tn
                 LEFT JOIN users u ON tn.userId = u.userId
                 WHERE ${tnDate.sql}`;
    const tnParams = [...tnDate.params];
    if (filterUser) {
      tnSql += ` AND tn.userId = ?`;
      tnParams.push(filterUser);
    }
    tnSql += ` ORDER BY tn.startDate DESC`;
    const [trainingDetails] = await db.query(tnSql, tnParams);

    trainingDetails.forEach(tn => {
      tn.startDate = normalizeDateToAD(tn.startDate);
      tn.endDate = normalizeDateToAD(tn.endDate);
      const bucket = userMap[tn.userId];
      if (!bucket) return;
      bucket.trainingCounts.trainingTimes += 1;
      bucket.trainingCounts.trainingHours += parseFloat(tn.hours) || 0;
    });

    // 6. Activities
    const actDate = buildDateSql('act.activityDate');
    let actSql = `SELECT ap.userId, ap.fullName, ap.position, act.activityId, act.activityName, act.activityDate, act.location
                  FROM activity_participants ap
                  JOIN activities act ON ap.activityId = act.activityId
                  WHERE ${actDate.sql}`;
    const actParams = [...actDate.params];
    if (filterUser) {
      actSql += ` AND ap.userId = ?`;
      actParams.push(filterUser);
    }
    actSql += ` ORDER BY act.activityDate DESC`;
    const [activityDetails] = await db.query(actSql, actParams);

    activityDetails.forEach(ac => {
      ac.activityDate = normalizeDateToAD(ac.activityDate);
      const bucket = userMap[ac.userId];
      if (!bucket) return;
      bucket.activityCounts.activityTimes += 1;
    });

    const getPositionSortRank = (position, staffType) => {
      const pos = String(position || '').trim();
      const st = String(staffType || '').trim();
      if (pos.includes('รองผู้อำนวยการ')) return 2;
      if (pos.includes('ผู้อำนวยการ')) return 1;
      if (st.includes('พนักงานราชการ') || pos.includes('พนักงานราชการ')) return 4;
      if (st.includes('ครูพิเศษสอน') || pos.includes('ครูพิเศษสอน')) return 5;
      if (pos.includes('ครู')) return 3;
      return 6;
    };

    const sortedSummaryRows = Object.values(userMap).sort((a, b) => {
      const ra = getPositionSortRank(a.position, a.staffType);
      const rb = getPositionSortRank(b.position, b.staffType);
      if (ra !== rb) return ra - rb;
      return String(a.fullName || '').localeCompare(String(b.fullName || ''), 'th');
    });

    res.json({
      success: true,
      period: {
        fiscalYear: fyBE ? String(fyBE) : 'custom',
        startDate: rangeStartAD,
        endDate: rangeEndAD
      },
      users: usersRows,
      summaryRows: sortedSummaryRows,
      leaveDetails,
      attendanceDetails,
      travelDetails,
      trainingDetails,
      activityDetails
    });
  } catch (err) {
    console.error('Error generating personnel overview report:', err.message);
    res.status(500).json({ success: false, message: err.message });
  }
});

// Global Express JSON error handler (prevents uncaught route errors from dropping connections)
app.use((err, req, res, next) => {
  console.error('[Express Error]', req.method, req.originalUrl, err && err.stack ? err.stack : err);
  if (res.headersSent) return next(err);
  res.status(err && err.status ? err.status : 500).json({
    success: false,
    error: err && err.message ? err.message : 'Internal Server Error'
  });
});

// Process-level stability guards so transient async/network errors do not kill the server into HTTP 502
process.on('unhandledRejection', (reason) => {
  console.error('[Process unhandledRejection]', reason && reason.stack ? reason.stack : reason);
});

process.on('uncaughtException', (err) => {
  console.error('[Process uncaughtException]', err && err.stack ? err.stack : err);
});

// Start Server
const server = app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);

  // Defer startup maintenance jobs slightly so HTTP traffic is served immediately after restart
  setTimeout(() => {
    repairZeroDaysLeaves().catch(err => console.warn('[RepairZeroDays] Warning:', err.message));
    syncOfficialThaiHolidays().catch(err => console.warn('[HolidaysSync] Warning:', err.message));
    syncLeaveDataFromSheets().then(res => {
      if (res && res.insertedLeaves > 0) {
        console.log(`[SheetsSync Auto] Imported ${res.insertedLeaves} missing leave records from Google Sheets.`);
      }
    }).catch(err => {
      console.warn('[SheetsSync Auto] Warning:', err.message);
    });
  }, 3000);

  // Periodically sync missing leave data from Google Sheets every 5 minutes
  setInterval(() => {
    syncLeaveDataFromSheets().then(res => {
      if (res && res.insertedLeaves > 0) {
        console.log(`[SheetsSync Interval] Auto-imported ${res.insertedLeaves} missing leave records from Google Sheets.`);
      }
    }).catch(err => {
      console.warn('[SheetsSync Interval] Warning:', err.message);
    });
  }, 5 * 60 * 1000);
});

// Graceful shutdown for PM2 restarts
const gracefulShutdown = (signal) => {
  console.log(`[Process] Received ${signal}, closing HTTP server gracefully...`);
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
};
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

async function repairZeroDaysLeaves() {
  try {
    // Repair mistaken future requestDate on leave c945a117-66b7-425a-9ab3-afe525a19ef5 (submitted 2026-11-30)
    await db.query(
      "UPDATE leave_data SET requestDate = '2026-11-30' WHERE leaveId = 'c945a117-66b7-425a-9ab3-afe525a19ef5' AND requestDate = '2026-12-04'"
    );
    const [rows] = await db.query('SELECT leaveId, startDate, endDate, leaveType, totalDays FROM leave_data WHERE totalDays = 0 OR totalDays IS NULL');
    if (rows && rows.length > 0) {
      console.log(`Found ${rows.length} leave records with 0 totalDays. Repairing...`);
      for (const r of rows) {
        if (!r.startDate || !r.endDate) continue;
        const adS = normalizeDateToAD(r.startDate);
        const adE = normalizeDateToAD(r.endDate);
        const s = new Date(adS + 'T00:00:00Z');
        const e = new Date(adE + 'T00:00:00Z');
        if (isNaN(s.getTime()) || isNaN(e.getTime()) || e < s) continue;
        
        const workDayTypes = ['ลาป่วย', 'ลากิจส่วนตัว', 'ลาพักผ่อน', 'ลาไปช่วยเหลือภริยาที่คลอดบุตร'];
        let count = 0;
        let curr = new Date(s);
        while (curr <= e) {
          const day = curr.getUTCDay();
          if (workDayTypes.includes(r.leaveType)) {
            if (day !== 0 && day !== 6) count++;
          } else {
            count++;
          }
          curr.setUTCDate(curr.getUTCDate() + 1);
        }
        if (count === 0) {
          const diffTime = Math.abs(e - s);
          count = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;
        }
        if (count > 0) {
          await db.query('UPDATE leave_data SET totalDays = ? WHERE leaveId = ?', [count, r.leaveId]);
          console.log(`Repaired leaveId ${r.leaveId}: totalDays set to ${count}`);
        }
      }
    }
  } catch (err) {
    console.error('Error repairing zero days leaves:', err);
  }
}

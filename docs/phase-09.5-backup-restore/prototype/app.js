(function () {
  'use strict';

  const RIBBON_TILES = [
    { id: 'dashboard', title: 'Dashboard', sub: 'Overview & KPIs', c1: '#FB6969', c2: '#F05C6C' },
    { id: 'stock-inventory', title: 'Stock & Inventory', sub: 'Flats, Heels, Wedges', c1: '#F39A40', c2: '#EB8833' },
    { id: 'carton-matrix', title: 'Carton & Size Matrix', sub: '6-Pair & 12-Pair Sets', c1: '#9C60D1', c2: '#8146BC' },
    { id: 'wholesale-bookings', title: 'Wholesale Bookings', sub: 'Orders & Drafts', c1: '#32AEB8', c2: '#27A3BB' },
    { id: 'dealers-retailers', title: 'Dealers & Retailers', sub: 'Client Ledgers', c1: '#4CBA7B', c2: '#37A671' },
    { id: 'factory-purchase', title: 'Factory Purchase', sub: 'Inward & Labor', c1: '#DF6941', c2: '#CA4D2F' },
    { id: 'cargo-bilty', title: 'Cargo & Bilty Dispatch', sub: 'Transporters', c1: '#4771D5', c2: '#365CC2' },
    { id: 'invoices-billing', title: 'Invoices & Billing', sub: 'Owner Approval', c1: '#E8B341', c2: '#DC9C30' },
    { id: 'cash-bank', title: 'Cash & Bank Accounts', sub: 'Registers & Receipts', c1: '#54BE8E', c2: '#48B58C' },
    { id: 'reports-bi', title: 'Reports & BI', sub: 'Profit & Analytics', c1: '#7281CF', c2: '#5A67BA' },
    { id: 'staff-payroll', title: 'Staff & Payroll', sub: 'Salaries & Advances', c1: '#E97296', c2: '#D9567F' },
    { id: 'system-settings', title: 'System Settings', sub: 'Auth, Backup & Audit', c1: '#6D7F95', c2: '#586A80', active: true }
  ];

  const I18N = {
    en: {
      appTitle: 'AF Shoes ERP v6.0 — System Settings · Backup & Restore',
      protoBanner: 'PHASE 09.5 PROTOTYPE · SYNTHETIC DEMO DATA ONLY · NO REAL BACKUPS OR RESTORES',
      simRole: 'Simulated Role:',
      hdrTitle: 'System Settings → Backup & Restore',
      hdrSub: 'Offline-first SQLite + product-images backup protection (simulated interactions only).',
      tabDash: 'Overview', tabHist: 'History', tabRestore: 'Restore Wizard', tabSettings: 'Auto & Retention', tabRecovery: 'Recovery',
      manualTitle: 'Manual Backup (Simulated)',
      deniedTitle: 'Access Restricted — Owner Only',
      deniedText: 'Backup, Restore, Encryption, Retention, and Recovery settings require the non-delegable Owner permission db.backup_restore. Switch Simulated Role back to Owner to review the prototype.'
    },
    ur: {
      appTitle: 'اے ایف شوز ای آر پی — سسٹم سیٹنگز · بیک اپ اور ری اسٹور',
      protoBanner: 'فیز 09.5 پروٹوٹائپ · صرف فرضی ڈیمو ڈیٹا · کوئی حقیقی بیک اپ نہیں',
      simRole: 'کردار:',
      hdrTitle: 'سسٹم سیٹنگز ← بیک اپ اور ری اسٹور',
      hdrSub: 'آف لائن ایس کیو لائٹ اور تصاویر کے تحفظ کا ڈیمو۔',
      tabDash: 'جائزہ', tabHist: 'تاریخ', tabRestore: 'ری اسٹور وزرڈ', tabSettings: 'آٹو اور برقراری', tabRecovery: 'ریکوری',
      manualTitle: 'دستی بیک اپ (ڈیمو)',
      deniedTitle: 'رسائی محدود ہے — صرف اونر',
      deniedText: 'بیک اپ اور ری اسٹور صرف اونر کے لیے ہیں۔ جائزے کے لیے کردار واپس Owner کریں۔'
    }
  };

  const state = {
    role: 'owner',
    lang: 'en',
    backups: [
      { id: 'bk-1', file: 'backup-AF-2026-12-23-daily.afbak', ts: '2026-12-23 09:05', trigger: 'daily_startup', encrypted: false, sizeMb: 42.6, schema: 6, images: 18, status: 'verified', sha: '9e74df8e...1bbe37' },
      { id: 'bk-2', file: 'backup-AF-2026-12-22-manual.afbak.enc', ts: '2026-12-22 18:40', trigger: 'manual', encrypted: true, sizeMb: 41.9, schema: 6, images: 17, status: 'verified', sha: '5a766804...01c683' },
      { id: 'bk-3', file: 'backup-AF-2026-12-20-pre-v6.bak', ts: '2026-12-20 14:12', trigger: 'pre_migration', encrypted: false, sizeMb: 38.2, schema: 5, images: 0, status: 'verified', sha: '4e1da458...5034' }
    ]
  };

  function toast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.add('hidden'), 3500);
  }

  function renderRibbon() {
    document.getElementById('ribbonBar').innerHTML = RIBBON_TILES.map((t) =>
      `<button type="button" class="ribbon-tile${t.active ? ' active' : ''}" style="background:linear-gradient(180deg,${t.c1},${t.c2});">
        <span class="t-title">${t.title}</span><span class="t-sub">${t.sub}</span>
      </button>`
    ).join('');
  }

  function renderAll() {
    const totalMb = state.backups.reduce((a, b) => a + b.sizeMb, 0).toFixed(1);
    const latest = state.backups[0];
    document.getElementById('dashStats').innerHTML = `
      <div class="stat-card"><div class="lbl">Backup Health</div><div class="val" style="color:#16a34a;">Healthy</div></div>
      <div class="stat-card"><div class="lbl">Latest Backup</div><div class="val">${latest ? latest.ts : 'None'}</div></div>
      <div class="stat-card"><div class="lbl">Stored Backups</div><div class="val">${state.backups.length}</div></div>
      <div class="stat-card"><div class="lbl">Disk Used / Cap</div><div class="val">${totalMb} / 2048 MB</div></div>`;

    document.getElementById('statusLastBackup').textContent = `Last Verified Backup: ${latest ? latest.ts : 'None'}`;

    document.getElementById('historyTableBody').innerHTML = state.backups.map((b) => `
      <tr>
        <td class="ltr-code"><strong>${b.file}</strong></td>
        <td class="ltr-code">${b.ts}</td>
        <td>${b.trigger}</td>
        <td>${b.encrypted ? '<span class="badge badge-enc">AES-256-GCM</span>' : '<span class="badge badge-ok">.afbak</span>'}</td>
        <td class="num">${b.sizeMb.toFixed(1)} MB</td>
        <td>v${b.schema}</td>
        <td><span class="badge badge-ok">${b.status}</span></td>
        <td>
          <button type="button" class="btn sm" data-detail="${b.id}">Details</button>
          <button type="button" class="btn sm" data-verify="${b.id}">Verify</button>
          <button type="button" class="btn sm" data-del="${b.id}" ${state.backups.length <= 1 ? 'disabled title="Last valid backup cannot be deleted"' : ''}>Delete</button>
        </td>
      </tr>`).join('');

    document.querySelectorAll('[data-detail]').forEach((btn) =>
      btn.addEventListener('click', () => openDetail(btn.dataset.detail))
    );
    document.querySelectorAll('[data-verify]').forEach((btn) =>
      btn.addEventListener('click', () => toast('Demo Verify PASS: Manifest, SHA-256, integrity_check & foreign_key_check OK.'))
    );
    document.querySelectorAll('[data-del]').forEach((btn) =>
      btn.addEventListener('click', () => {
        if (state.backups.length <= 1) { toast('Blocked: Never delete the last valid backup.'); return; }
        state.backups = state.backups.filter((x) => x.id !== btn.dataset.del);
        renderAll();
        toast('Demo backup removed from synthetic history.');
      })
    );

    document.getElementById('restoreSourceSelect').innerHTML = state.backups
      .map((b) => `<option value="${b.id}">${b.file} (v${b.schema}, ${b.ts})</option>`).join('');

    document.getElementById('recoveryStats').innerHTML = `
      <div class="stat-card"><div class="lbl">Interrupted Restore Marker</div><div class="val" style="color:#16a34a;">None</div></div>
      <div class="stat-card"><div class="lbl">Live DB Integrity</div><div class="val">ok (Demo)</div></div>
      <div class="stat-card"><div class="lbl">Free Disk Space</div><div class="val">42.5 GB</div></div>
      <div class="stat-card"><div class="lbl">Safety Backups</div><div class="val">1 kept</div></div>`;
  }

  function openDetail(id) {
    const b = state.backups.find((x) => x.id === id);
    if (!b) return;
    document.getElementById('detailBody').innerHTML = `
      <p><strong>File:</strong> <span class="ltr-code">${b.file}</span></p>
      <p><strong>Created:</strong> <span class="ltr-code">${b.ts}</span> | <strong>Trigger:</strong> ${b.trigger}</p>
      <p><strong>Schema Version:</strong> v${b.schema} | <strong>Attachments:</strong> ${b.images} product images</p>
      <p><strong>Encryption:</strong> ${b.encrypted ? 'AES-256-GCM (scrypt N=32768, random salt/IV)' : 'Unencrypted'}</p>
      <p><strong>SHA-256:</strong> <span class="ltr-code">${b.sha}</span></p>`;
    document.getElementById('detailModal').classList.remove('hidden');
  }

  function createManualBackup() {
    const enc = document.getElementById('bkEncryptSelect').value === 'yes';
    const p1 = document.getElementById('bkPwdInput').value;
    const p2 = document.getElementById('bkPwdConfirm').value;
    const err = document.getElementById('bkError');
    err.classList.add('hidden');
    if (enc && (p1.length < 8 || p1 !== p2)) {
      err.textContent = 'Encrypted backup requires matching password (minimum 8 characters).';
      err.classList.remove('hidden');
      return;
    }
    const ext = enc ? '.afbak.enc' : '.afbak';
    const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
    state.backups.unshift({
      id: `bk-${Date.now()}`,
      file: `backup-AF-${Date.now().toString().slice(-4)}-manual${ext}`,
      ts: stamp,
      trigger: 'manual',
      encrypted: enc,
      sizeMb: document.getElementById('bkImagesSelect').value === 'yes' ? 43.1 : 6.4,
      schema: 6,
      images: document.getElementById('bkImagesSelect').value === 'yes' ? 18 : 0,
      status: 'verified',
      sha: 'demo-sha256...verified'
    });
    document.getElementById('bkPwdInput').value = '';
    document.getElementById('bkPwdConfirm').value = '';
    document.getElementById('bkProgressText').textContent = 'Simulated: Snapshot → SHA-256 → Verify → Atomic Rename PASS';
    renderAll();
    toast('Demo manual backup created & verified (synthetic in-memory only).');
  }

  function validateRestore() {
    const scenario = document.getElementById('restoreScenarioSelect').value;
    const box = document.getElementById('validationBox');
    const list = document.getElementById('validationList');
    const confirmArea = document.getElementById('restoreConfirmArea');
    box.classList.remove('hidden');
    document.getElementById('restoreOutcomeBox').classList.add('hidden');
    document.getElementById('chkRestoreConfirm').checked = false;

    const checks = [
      { label: 'Package format & manifest.json valid', ok: scenario !== 'corrupt' },
      { label: 'SHA-256 checksum verified', ok: scenario !== 'corrupt' },
      { label: 'SQLite integrity_check === ok & foreign_key_check === 0', ok: scenario !== 'corrupt' },
      { label: 'Schema compatibility (backup <= app max version)', ok: scenario !== 'newer' }
    ];
    list.innerHTML = checks.map((c) =>
      `<div class="check-item ${c.ok ? 'check-pass' : 'check-fail'}">${c.ok ? '✓' : '✗'} ${c.label}</div>`
    ).join('');

    const allOk = checks.every((c) => c.ok);
    confirmArea.classList.toggle('hidden', !allOk);
    if (!allOk) {
      toast('Restore blocked during pre-flight validation — live DB untouched.');
    }
  }

  function executeRestore() {
    const pwd = document.getElementById('restoreOwnerPwd').value;
    const checked = document.getElementById('chkRestoreConfirm').checked;
    if (pwd.length < 4 || !checked) {
      toast('Owner password re-auth (min 4 demo chars) and confirmation checkbox are required.');
      return;
    }
    const scenario = document.getElementById('restoreScenarioSelect').value;
    const out = document.getElementById('restoreOutcomeBox');
    out.classList.remove('hidden');
    if (scenario === 'fail_swap') {
      out.className = 'warning-banner';
      out.innerHTML = '<strong>Simulated Failure → Automatic Rollback Completed:</strong> Original database &amp; images restored safely from displaced backup. Pre-restore safety backup preserved.';
    } else {
      out.className = 'info-banner';
      out.innerHTML = '<strong>Simulated Restore Complete:</strong> DB &amp; product-images swapped atomically, verified, safety backup preserved, and in-memory session invalidated (fresh login required).';
    }
  }

  // Wiring
  document.querySelectorAll('#bkTabs .subtab').forEach((btn) =>
    btn.addEventListener('click', () => {
      document.querySelectorAll('#bkTabs .subtab').forEach((b) => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.add('hidden'));
      document.getElementById(`panel-${btn.dataset.tab}`).classList.remove('hidden');
    })
  );

  document.querySelectorAll('.role-btn').forEach((btn) =>
    btn.addEventListener('click', () => {
      state.role = btn.dataset.role;
      document.querySelectorAll('.role-btn').forEach((b) => b.classList.toggle('active', b === btn));
      const isOwner = state.role === 'owner';
      document.getElementById('backupApp').classList.toggle('hidden', !isOwner);
      document.getElementById('salesmanBlocked').classList.toggle('hidden', isOwner);
    })
  );

  document.getElementById('langToggleBtn').addEventListener('click', () => {
    state.lang = state.lang === 'en' ? 'ur' : 'en';
    document.getElementById('htmlRoot').setAttribute('dir', state.lang === 'ur' ? 'rtl' : 'ltr');
    const dict = I18N[state.lang];
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      if (dict[el.dataset.i18n]) el.textContent = dict[el.dataset.i18n];
    });
  });

  document.getElementById('bkEncryptSelect').addEventListener('change', (e) => {
    document.getElementById('bkPwdRow').classList.toggle('hidden', e.target.value !== 'yes');
  });
  document.getElementById('backupNowBtn').addEventListener('click', createManualBackup);
  document.getElementById('validateRestoreBtn').addEventListener('click', validateRestore);
  document.getElementById('executeRestoreBtn').addEventListener('click', executeRestore);
  document.getElementById('saveSettingsBtn').addEventListener('click', () => toast('Demo retention & auto-backup policy saved (in-memory only).'));
  document.getElementById('previewRetentionBtn').addEventListener('click', () => {
    document.getElementById('retentionPreviewBox').textContent = 'Dry-run: 0 expired backups would be deleted. Last valid backup is always preserved.';
  });
  document.getElementById('runHealthBtn').addEventListener('click', () => {
    const h = document.getElementById('healthOutput');
    h.className = 'info-banner';
    h.classList.remove('hidden');
    h.textContent = 'Demo Health Check PASS: PRAGMA integrity_check = ok, foreign_key_check = 0 rows, product-images/ matched, no interrupted restore-in-progress.json journal.';
  });
  document.getElementById('simRecoveryBtn').addEventListener('click', () => {
    const h = document.getElementById('healthOutput');
    h.className = 'warning-banner';
    h.classList.remove('hidden');
    h.innerHTML = '<strong>Simulated Recovery-Required State:</strong> Interrupted <code>restore-in-progress.json</code> detected (<code>newDbActivated=true, newImagesActivated=false</code>). Normal business UI is halted until DB is rolled back to match previous <code>product-images/</code>. All safety backups preserved.';
  });

  document.querySelectorAll('[data-close]').forEach((b) =>
    b.addEventListener('click', () => document.getElementById(b.dataset.close).classList.add('hidden'))
  );
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') document.querySelectorAll('.modal-backdrop').forEach((m) => m.classList.add('hidden'));
  });

  renderRibbon();
  renderAll();
})();

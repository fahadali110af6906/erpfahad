/* AF Shoes ERP v6.0 — Phase 10 Clickable Prototype (Synthetic Data Only) */
(function () {
  'use strict';

  const RIBBON_TILES = [
    { id: 'dashboard', title: 'Dashboard', sub: 'Overview & KPIs', c1: '#FB6969', c2: '#F05C6C' },
    { id: 'stock-inventory', title: 'Stock & Inventory', sub: 'Flats, Heels, Wedges', c1: '#F39A40', c2: '#EB8833' },
    { id: 'carton-matrix', title: 'Carton & Size Matrix', sub: '6-Pair & 12-Pair Sets', c1: '#9C60D1', c2: '#8146BC' },
    { id: 'wholesale-bookings', title: 'Wholesale Bookings', sub: 'Orders & Drafts', c1: '#32AEB8', c2: '#27A3BB' },
    { id: 'dealers-retailers', title: 'Dealers & Retailers', sub: 'Client Ledgers', c1: '#4CBA7B', c2: '#37A671', p10: true },
    { id: 'factory-purchase', title: 'Factory Purchase', sub: 'Inward & Labor', c1: '#DF6941', c2: '#CA4D2F' },
    { id: 'cargo-bilty', title: 'Cargo & Bilty Dispatch', sub: 'Transporters', c1: '#4771D5', c2: '#365CC2' },
    { id: 'invoices-billing', title: 'Invoices & Billing', sub: 'Owner Approval', c1: '#E8B341', c2: '#DC9C30', p10: true },
    { id: 'cash-bank', title: 'Cash & Bank Accounts', sub: 'Registers & Receipts', c1: '#54BE8E', c2: '#48B58C' },
    { id: 'reports-bi', title: 'Reports & BI', sub: 'Profit & Analytics', c1: '#7281CF', c2: '#5A67BA' },
    { id: 'staff-payroll', title: 'Staff & Payroll', sub: 'Salaries & Advances', c1: '#E97296', c2: '#D9567F' },
    { id: 'system-settings', title: 'System Settings', sub: 'Auth, Users & Audit', c1: '#6D7F95', c2: '#586A80' }
  ];

  const I18N = {
    en: {
      appTitle: 'AF Shoes ERP v6.0 — Ladies Shoes Wholesale',
      protoBanner: 'PHASE 10 INTERACTIVE PROTOTYPE · SYNTHETIC DEMO DATA ONLY · NO DATABASE',
      simRole: 'Simulated Role:',
      dealersTitle: 'Dealers & Retailers — Customer Master & Client Ledgers',
      dealersSub: 'Simulated workspace for Customer Master, Customer Ledger (Model B), and Historical Import.',
      invoicesTitle: 'Invoices & Billing — Drafts, Owner Approval & Reversal',
      invoicesSub: 'Drafts use internal DRF-* numbers. Official SINV-* numbers are assigned ONLY when Owner approves.',
      tabCustomers: 'Customer Master',
      tabLedger: 'Customer Ledger',
      tabImport: 'Historical Import',
      tabDraft: 'Create Draft Invoice',
      tabQueue: 'Owner Approval Queue',
      tabApproved: 'Approved / Reversed / Rejected'
    },
    ur: {
      appTitle: 'اے ایف شوز ای آر پی — لیڈیز شوز ہول سیل',
      protoBanner: 'فیز 10 انٹرایکٹو پروٹوٹائپ · صرف فرضی ڈیمو ڈیٹا · کوئی ڈیٹا بیس نہیں',
      simRole: 'کردار:',
      dealersTitle: 'ڈیلرز اور ریٹیلرز — کسٹمر ماسٹر اور لیجر',
      dealersSub: 'کسٹمر ماسٹر، کسٹمر لیجر (ماڈل بی) اور تاریخی امپورٹ کا ڈیمو ورک اسپیس۔',
      invoicesTitle: 'انوائس اور بلنگ — ڈرافٹ، اونر منظوری اور ریورسل',
      invoicesSub: 'ڈرافٹ کو DRF-* ملتا ہے۔ سرکاری نمبر SINV-* صرف اونر کی منظوری پر جاری ہوتا ہے۔',
      tabCustomers: 'کسٹمر ماسٹر',
      tabLedger: 'کسٹمر لیجر',
      tabImport: 'تاریخی امپورٹ',
      tabDraft: 'ڈرافٹ انوائس بنائیں',
      tabQueue: 'منظوری کی قطار',
      tabApproved: 'منظور شدہ / ریورس / مسترد'
    }
  };

  // Synthetic In-Memory State (ALL Fictional Data)
  const state = {
    role: 'owner',
    lang: 'en',
    activeTile: 'dealers-retailers',
    selectedCustomerId: 1,
    editingCustomerId: null,
    reversingInvoiceId: null,
    rejectingDraftId: null,
    rejectedDrafts: [],
    importDuplicateDemo: false,
    lastImportValid: false,
    nextCustomerSeq: 4,
    nextDraftSeq: 2,
    nextSinvSeq: 2,
    nextLedgerSeq: 8,
    stockPairs: { SHOP: 480, WAREHOUSE: 960 },
    designs: [
      { id: 1, code: 'ART-101', name: 'Pearl Block Heel', ratePaisa: 120000, colors: ['Black', 'Beige'] },
      { id: 2, code: 'ART-204', name: 'Crystal Wedding Sandal', ratePaisa: 150000, colors: ['Gold', 'Maroon'] },
      { id: 3, code: 'ART-309', name: 'Comfort Wedge Flat', ratePaisa: 95000, colors: ['Tan', 'Black'] }
    ],
    customers: [
      { id: 1, code: 'CUS-0001', name: 'Al-Noor Shoes Lahore', type: 'wholesaler', city: 'Lahore', phone: '0300-5550101', address: 'Shah Alam Market, Plaza 12', status: 'active' },
      { id: 2, code: 'CUS-0002', name: 'City Walk Karachi', type: 'wholesaler', city: 'Karachi', phone: '0321-5550202', address: 'Bolton Market, Shop 7', status: 'active' },
      { id: 3, code: 'CUS-0003', name: 'Gulzar Footwear Rawalpindi', type: 'retailer', city: 'Rawalpindi', phone: '0333-5550303', address: 'Raja Bazaar, Lane 3', status: 'active' }
    ],
    ledger: [
      // Demonstrates Model B: Opening snapshot on 2026-01-01 (prio 0) applied BEFORE historical rows on same date
      { id: 1, customerId: 1, entryDate: '2026-01-01', originKind: 'opening', entryType: 'opening_balance', ref: 'OPEN-CUS-0001', desc: 'Opening Balance (Start-Boundary Snapshot)', debitPaisa: 5000000, creditPaisa: 0 },
      { id: 2, customerId: 1, entryDate: '2026-01-01', originKind: 'historical', entryType: 'historical_sale', ref: 'LEG-2026-014', desc: 'Legacy Invoice (Same date as opening — applied AFTER)', debitPaisa: 1200000, creditPaisa: 0 },
      { id: 3, customerId: 1, entryDate: '2026-01-10', originKind: 'historical', entryType: 'historical_sale', ref: 'LEG-2026-021', desc: 'Legacy Sale — January', debitPaisa: 3000000, creditPaisa: 0 },
      { id: 4, customerId: 1, entryDate: '2026-01-20', originKind: 'historical', entryType: 'historical_receipt', ref: 'LEG-RCV-008', desc: 'Legacy Receipt (Historical Import Only)', debitPaisa: 0, creditPaisa: 2000000 },
      { id: 5, customerId: 1, entryDate: '2026-02-05', originKind: 'system', entryType: 'sales_invoice', ref: 'SINV-000001', desc: 'Approved Sales Invoice (24 pairs)', debitPaisa: 2880000, creditPaisa: 0 },
      { id: 6, customerId: 2, entryDate: '2026-03-01', originKind: 'opening', entryType: 'opening_balance', ref: 'OPEN-CUS-0002', desc: 'Opening Advance Balance (Credit)', debitPaisa: 0, creditPaisa: 1000000 },
      { id: 7, customerId: 2, entryDate: '2026-03-01', originKind: 'historical', entryType: 'historical_sale', ref: 'LEG-KHI-001', desc: 'Legacy Sale on Start Date (applied AFTER opening)', debitPaisa: 4500000, creditPaisa: 0 }
    ],
    drafts: [
      {
        id: 1,
        draftNo: 'DRF-000001',
        date: '2026-04-02',
        customerId: 1,
        location: 'SHOP',
        designCode: 'ART-101',
        designName: 'Pearl Block Heel',
        color: 'Black',
        packing: '6-pair',
        packets: 3,
        pairs: 18,
        catalogRatePaisa: 120000,
        ratePaisa: 115000,
        discountPaisa: 50000,
        netPaisa: 18 * 115000 - 50000,
        createdBy: 'Salesman (Demo)'
      }
    ],
    postedInvoices: [
      {
        id: 1,
        sinvNo: 'SINV-000001',
        draftNo: 'DRF-000000',
        date: '2026-02-05',
        customerId: 1,
        location: 'SHOP',
        pairs: 24,
        netPaisa: 2880000,
        handedOver: false,
        status: 'approved',
        ledgerEntryId: 5
      },
      {
        id: 2,
        sinvNo: 'SINV-000000',
        draftNo: 'DRF-OLD-01',
        date: '2026-02-01',
        customerId: 2,
        location: 'WAREHOUSE',
        pairs: 36,
        netPaisa: 5400000,
        handedOver: true,
        status: 'approved',
        ledgerEntryId: null
      }
    ]
  };

  function originPriority(kind) {
    if (kind === 'opening') return 0;
    if (kind === 'historical') return 1;
    return 2;
  }

  function sortLedgerRows(rows) {
    return [...rows].sort((a, b) => {
      if (a.entryDate !== b.entryDate) return a.entryDate.localeCompare(b.entryDate);
      const pa = originPriority(a.originKind);
      const pb = originPriority(b.originKind);
      if (pa !== pb) return pa - pb;
      return a.id - b.id;
    });
  }

  function fmtPkr(paisa) {
    const sign = paisa < 0 ? '-' : '';
    const abs = Math.abs(Math.trunc(paisa));
    const rs = Math.floor(abs / 100).toLocaleString('en-PK');
    const rem = String(abs % 100).padStart(2, '0');
    return `${sign}PKR ${rs}.${rem}`;
  }

  function getCustomerBalancePaisa(customerId) {
    return sortLedgerRows(state.ledger.filter((r) => r.customerId === customerId))
      .reduce((acc, r) => acc + r.debitPaisa - r.creditPaisa, 0);
  }

  function getCustomerById(id) {
    return state.customers.find((c) => c.id === id);
  }

  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => el.classList.add('hidden'), 3600);
  }

  function renderRibbon() {
    const bar = document.getElementById('ribbonBar');
    bar.innerHTML = '';
    RIBBON_TILES.forEach((tile) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `ribbon-tile${tile.id === state.activeTile ? ' active' : ''}${tile.p10 ? ' phase10-tag' : ''}`;
      btn.style.background = `linear-gradient(180deg, ${tile.c1} 0%, ${tile.c2} 100%)`;
      btn.innerHTML = `<span class="t-title">${tile.title}</span><span class="t-sub">${tile.sub}</span>`;
      btn.addEventListener('click', () => navigate(tile.id));
      bar.appendChild(btn);
    });
  }

  function navigate(tileId) {
    state.activeTile = tileId;
    renderRibbon();
    document.querySelectorAll('.module-view').forEach((s) => s.classList.add('hidden'));
    if (tileId === 'dealers-retailers') {
      document.getElementById('view-dealers-retailers').classList.remove('hidden');
      renderCustomers();
      renderCustomerSelects();
      renderLedger();
      updateImportGuard();
    } else if (tileId === 'invoices-billing') {
      document.getElementById('view-invoices-billing').classList.remove('hidden');
      renderCustomerSelects();
      renderDraftForm();
      renderApprovalQueue();
      renderApprovedInvoices();
    } else {
      const tile = RIBBON_TILES.find((t) => t.id === tileId);
      document.getElementById('placeholderTitle').textContent = tile.title;
      document.getElementById('placeholderText').textContent =
        `This locked ribbon tile ("${tile.title}") is outside the Phase 10 prototype scope. Use Dealers & Retailers or Invoices & Billing to test Phase 10 clickable workflows.`;
      document.getElementById('view-placeholder').classList.remove('hidden');
    }
    updateStatusBar();
  }

  function updateStatusBar() {
    document.getElementById('statusStockSnapshot').textContent =
      `Shop Stock (SHOP): ${state.stockPairs.SHOP} pairs | Warehouse (WAREHOUSE): ${state.stockPairs.WAREHOUSE} pairs`;
    document.getElementById('pendingQueueBadge').textContent = String(state.drafts.length);
  }

  function applyI18n() {
    const dict = I18N[state.lang];
    document.getElementById('htmlRoot').setAttribute('dir', state.lang === 'ur' ? 'rtl' : 'ltr');
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n');
      if (dict[key]) el.textContent = dict[key];
    });
  }

  function renderCustomerSelects() {
    const options = state.customers.map((c) => `<option value="${c.id}">${c.code} — ${c.name}</option>`).join('');
    ['ledgerCustomerSelect', 'importCustomerSelect', 'draftCustomerSelect'].forEach((id) => {
      const sel = document.getElementById(id);
      const prev = sel.value;
      sel.innerHTML = options;
      if (prev && state.customers.some((c) => String(c.id) === prev)) sel.value = prev;
    });
    const locSel = document.getElementById('draftLocationSelect');
    if (state.role === 'salesman') {
      locSel.innerHTML = '<option value="SHOP">SHOP — Main Shop (Default Salesman Access)</option>';
      document.getElementById('locationHelp').textContent = 'Proposed default: Salesman restricted to SHOP only (no Warehouse access by default).';
    } else {
      locSel.innerHTML = '<option value="SHOP">SHOP — Main Shop</option><option value="WAREHOUSE">WAREHOUSE — Main Warehouse</option>';
      document.getElementById('locationHelp').textContent = 'Owner can select any active location.';
    }
  }

  function renderCustomers() {
    const q = document.getElementById('customerSearch').value.trim().toLowerCase();
    const typeF = document.getElementById('customerTypeFilter').value;
    const filtered = state.customers.filter((c) => {
      const matchQ = !q || [c.code, c.name, c.city, c.phone].join(' ').toLowerCase().includes(q);
      const matchT = typeF === 'all' || c.type === typeF;
      return matchQ && matchT;
    });
    const tbody = document.getElementById('customerTableBody');
    tbody.innerHTML = filtered.map((c) => {
      const bal = getCustomerBalancePaisa(c.id);
      return `<tr class="${c.id === state.selectedCustomerId ? 'selected' : ''}" data-cust-id="${c.id}">
        <td class="ltr-code">${c.code}</td>
        <td><strong>${c.name}</strong></td>
        <td>${c.type}</td>
        <td>${c.city || '—'}</td>
        <td class="ltr-code">${c.phone}</td>
        <td class="num">${fmtPkr(bal)} ${bal >= 0 ? 'Dr' : 'Cr'}</td>
        <td><span class="badge badge-active">${c.status}</span></td>
        <td>
          <button type="button" class="btn sm" data-action="view" data-id="${c.id}">View</button>
          <button type="button" class="btn sm" data-action="edit" data-id="${c.id}" ${state.role !== 'owner' ? 'disabled title="Owner-only by default"' : ''}>Edit</button>
        </td>
      </tr>`;
    }).join('') || '<tr><td colspan="8" class="muted">No matching customers found.</td></tr>';

    tbody.querySelectorAll('[data-action="view"]').forEach((b) =>
      b.addEventListener('click', () => { state.selectedCustomerId = Number(b.dataset.id); renderCustomers(); })
    );
    tbody.querySelectorAll('[data-action="edit"]').forEach((b) =>
      b.addEventListener('click', () => openCustomerModal(Number(b.dataset.id)))
    );

    const sel = getCustomerById(state.selectedCustomerId);
    const panel = document.getElementById('customerDetailPanel');
    if (!sel) {
      panel.innerHTML = '<p class="muted">Select a customer to view details.</p>';
    } else {
      const bal = getCustomerBalancePaisa(sel.id);
      panel.innerHTML = `
        <h3>${sel.name}</h3>
        <span class="badge badge-opening ltr-code">${sel.code} (Immutable)</span>
        <dl class="detail-kv">
          <dt>Type</dt><dd>${sel.type}</dd>
          <dt>Phone</dt><dd class="ltr-code">${sel.phone}</dd>
          <dt>City</dt><dd>${sel.city || '—'}</dd>
          <dt>Address</dt><dd>${sel.address || '—'}</dd>
          <dt>Current Balance</dt><dd><strong class="ltr-code">${fmtPkr(bal)} ${bal >= 0 ? 'DR' : 'CR'}</strong><br/><span class="muted" style="font-size:11px;">${bal >= 0 ? 'DR — قابلِ وصول رقم (Customer owes the business)' : 'CR — کسٹمر کے کھاتے میں کریڈٹ (Credit balance in customer\'s account)'}</span></dd>
          <dt>Credit Limit</dt><dd>None (Owner discretion)</dd>
        </dl>
        <div class="actions-row">
          <button type="button" class="btn primary sm" id="quickOpenLedgerBtn">Open Ledger</button>
          <button type="button" class="btn sm" id="quickNewDraftBtn">New Draft Invoice</button>
        </div>`;
      document.getElementById('quickOpenLedgerBtn').addEventListener('click', () => {
        document.getElementById('ledgerCustomerSelect').value = String(sel.id);
        switchDealerSubtab('ledger');
        renderLedger();
      });
      document.getElementById('quickNewDraftBtn').addEventListener('click', () => {
        navigate('invoices-billing');
        document.getElementById('draftCustomerSelect').value = String(sel.id);
        renderDraftForm();
      });
    }
    document.getElementById('addCustomerBtn').disabled = state.role !== 'owner';
    document.getElementById('addCustomerBtn').title = state.role !== 'owner' ? 'Owner-only by default (customer.create)' : '';
  }

  function openCustomerModal(editId) {
    state.editingCustomerId = editId || null;
    const err = document.getElementById('custModalError');
    err.classList.add('hidden');
    if (editId) {
      const c = getCustomerById(editId);
      document.getElementById('customerModalTitle').textContent = 'Edit Customer (Code Locked)';
      document.getElementById('custCodeInput').value = c.code;
      document.getElementById('custNameInput').value = c.name;
      document.getElementById('custTypeInput').value = c.type;
      document.getElementById('custPhoneInput').value = c.phone;
      document.getElementById('custCityInput').value = c.city;
      document.getElementById('custAddressInput').value = c.address;
    } else {
      document.getElementById('customerModalTitle').textContent = 'Add Customer (Demo)';
      document.getElementById('custCodeInput').value = `CUS-${String(state.nextCustomerSeq).padStart(4, '0')}`;
      document.getElementById('custNameInput').value = '';
      document.getElementById('custTypeInput').value = 'wholesaler';
      document.getElementById('custPhoneInput').value = '';
      document.getElementById('custCityInput').value = '';
      document.getElementById('custAddressInput').value = '';
    }
    document.getElementById('customerModal').classList.remove('hidden');
  }

  function saveCustomer() {
    const name = document.getElementById('custNameInput').value.trim();
    const phone = document.getElementById('custPhoneInput').value.trim();
    const err = document.getElementById('custModalError');
    if (!name || !phone) {
      err.textContent = 'Customer Name and Phone are required.';
      err.classList.remove('hidden');
      return;
    }
    if (state.editingCustomerId) {
      const c = getCustomerById(state.editingCustomerId);
      c.name = name;
      c.type = document.getElementById('custTypeInput').value;
      c.phone = phone;
      c.city = document.getElementById('custCityInput').value.trim();
      c.address = document.getElementById('custAddressInput').value.trim();
      showToast(`Demo updated ${c.code} (customer_code remained immutable).`);
    } else {
      const id = state.nextCustomerSeq;
      const code = `CUS-${String(id).padStart(4, '0')}`;
      state.nextCustomerSeq += 1;
      state.customers.push({
        id,
        code,
        name,
        type: document.getElementById('custTypeInput').value,
        phone,
        city: document.getElementById('custCityInput').value.trim(),
        address: document.getElementById('custAddressInput').value.trim(),
        status: 'active'
      });
      state.selectedCustomerId = id;
      showToast(`Demo created ${code} — ${name} (in-memory only).`);
    }
    document.getElementById('customerModal').classList.add('hidden');
    renderCustomers();
    renderCustomerSelects();
  }

  function renderLedger() {
    const cid = Number(document.getElementById('ledgerCustomerSelect').value || state.customers[0].id);
    const dFrom = document.getElementById('ledgerDateFrom').value;
    const dTo = document.getElementById('ledgerDateTo').value;
    const allSorted = sortLedgerRows(state.ledger.filter((r) => r.customerId === cid));

    let running = 0;
    let openBal = 0;
    let totalDr = 0;
    let totalCr = 0;
    const visible = [];
    allSorted.forEach((r) => {
      running += r.debitPaisa - r.creditPaisa;
      if (r.originKind === 'opening') openBal += r.debitPaisa - r.creditPaisa;
      if (dFrom && r.entryDate < dFrom) return;
      if (dTo && r.entryDate > dTo) return;
      totalDr += r.debitPaisa;
      totalCr += r.creditPaisa;
      visible.push({ ...r, running });
    });

    document.getElementById('ledgerSummaryStrip').innerHTML = `
      <div class="stat-card"><div class="lbl">Opening Snapshot (Prio 0)</div><div class="val">${fmtPkr(openBal)} ${openBal >= 0 ? 'DR' : 'CR'}</div></div>
      <div class="stat-card"><div class="lbl">Period Debit (+)</div><div class="val">${fmtPkr(totalDr)}</div></div>
      <div class="stat-card"><div class="lbl">Period Credit (−)</div><div class="val">${fmtPkr(totalCr)}</div></div>
      <div class="stat-card" title="${running >= 0 ? 'DR — قابلِ وصول رقم (Customer owes the business)' : 'CR — کسٹمر کے کھاتے میں کریڈٹ (Credit balance in customer\'s account)'}"><div class="lbl">Closing Receivable (${running >= 0 ? 'DR' : 'CR'})</div><div class="val">${fmtPkr(running)}</div><div class="muted" style="font-size:10px;margin-top:2px;">${running >= 0 ? 'قابلِ وصول رقم — Customer owes business' : 'کسٹمر کے کھاتے میں کریڈٹ — Credit balance'}</div></div>`;

    document.getElementById('ledgerTableBody').innerHTML = visible.map((r) => `
      <tr>
        <td class="ltr-code">${r.entryDate}</td>
        <td class="num">${originPriority(r.originKind)}</td>
        <td><span class="badge badge-${r.originKind}">${r.originKind}</span> ${r.entryType}</td>
        <td class="ltr-code">${r.ref}</td>
        <td>${r.desc}</td>
        <td class="num">${r.debitPaisa ? fmtPkr(r.debitPaisa) : '—'}</td>
        <td class="num">${r.creditPaisa ? fmtPkr(r.creditPaisa) : '—'}</td>
        <td class="num"><strong>${fmtPkr(r.running)}</strong></td>
      </tr>`).join('') || '<tr><td colspan="8" class="muted">No entries in selected date range.</td></tr>';
  }

  function updateImportGuard() {
    const isOwner = state.role === 'owner';
    document.getElementById('importOwnerGuard').classList.toggle('hidden', isOwner);
    document.getElementById('importWorkspace').classList.toggle('hidden', !isOwner);
  }

  function runImportPreview() {
    const mode = document.getElementById('importModeSelect').value;
    const startDate = document.getElementById('importStartDate').value;
    const cutoffDate = document.getElementById('importCutoffDate').value;
    const openPkr = Number(document.getElementById('importOpeningPkr').value || 0);
    const expectedPkr = Number(document.getElementById('importExpectedClosingPkr').value || 0);

    if (!startDate || !cutoffDate || startDate >= cutoffDate) {
      showToast('Validation Error: historical_start_date MUST be strictly earlier than cutoff_date.');
      return;
    }

    const rows = [];
    if (mode === 'opening_balance' || mode === 'combined') {
      rows.push({
        row: 1, date: startDate, ref: 'OPEN-IMP', type: 'opening_balance',
        dr: openPkr > 0 ? openPkr * 100 : 0, cr: openPkr < 0 ? Math.abs(openPkr) * 100 : 0,
        status: state.importDuplicateDemo ? 'duplicate' : 'valid',
        msg: state.importDuplicateDemo ? 'Duplicate idempotency_key — safely skipped on re-import' : `Model B prio 0 snapshot before ${startDate} detail`
      });
    }
    if (mode === 'historical_detail' || mode === 'combined') {
      rows.push(
        { row: 2, date: startDate, ref: 'LEG-IMP-01', type: 'historical_sale', dr: 4500000, cr: 0, status: state.importDuplicateDemo ? 'duplicate' : 'valid', msg: state.importDuplicateDemo ? 'Duplicate key — skipped' : 'Same start date — applied AFTER opening (prio 1)' },
        { row: 3, date: '2026-03-31', ref: 'LEG-IMP-02', type: 'historical_receipt', dr: 0, cr: 1500000, status: state.importDuplicateDemo ? 'duplicate' : 'valid', msg: state.importDuplicateDemo ? 'Duplicate key — skipped' : 'Before cutoff_date — valid historical row' },
        { row: 4, date: cutoffDate, ref: 'LEG-BAD-03', type: 'historical_sale', dr: 800000, cr: 0, status: 'error', msg: `REJECTED: entry_date (${cutoffDate}) >= cutoff_date (belongs to live ERP)` }
      );
    }

    const computedPaisa = rows
      .filter((r) => r.status === 'valid' || r.status === 'duplicate')
      .reduce((a, r) => a + r.dr - r.cr, 0);
    const expectedPaisa = Math.round(expectedPkr * 100);
    const variance = expectedPaisa - computedPaisa;
    state.lastImportValid = variance === 0 && rows.some((r) => r.status === 'valid');

    document.getElementById('importValidationSummary').innerHTML = `
      <div class="stat-card"><div class="lbl">Computed Closing</div><div class="val">${fmtPkr(computedPaisa)}</div></div>
      <div class="stat-card"><div class="lbl">Expected Source Closing</div><div class="val">${fmtPkr(expectedPaisa)}</div></div>
      <div class="stat-card ${variance === 0 ? 'pass' : 'fail'}"><div class="lbl">Variance</div><div class="val">${fmtPkr(variance)} ${variance === 0 ? '✓' : '✗'}</div></div>
      <div class="stat-card"><div class="lbl">Error Rows Rejected</div><div class="val">${rows.filter((r) => r.status === 'error').length}</div></div>`;

    document.getElementById('importPreviewBody').innerHTML = rows.map((r) => `
      <tr>
        <td>${r.row}</td>
        <td class="ltr-code">${r.date}</td>
        <td class="ltr-code">${r.ref}</td>
        <td>${r.type}</td>
        <td class="num">${r.dr ? fmtPkr(r.dr) : '—'}</td>
        <td class="num">${r.cr ? fmtPkr(r.cr) : '—'}</td>
        <td><span class="badge badge-${r.status}">${r.status}</span></td>
        <td>${r.msg}</td>
      </tr>`).join('');

    document.getElementById('commitImportDemoBtn').disabled = !state.lastImportValid;
  }

  function initDraftSelectors() {
    document.getElementById('draftDesignSelect').innerHTML = state.designs
      .map((d) => `<option value="${d.code}">${d.code} — ${d.name}</option>`).join('');
    updateColorAndRate();
  }

  function updateColorAndRate() {
    const d = state.designs.find((x) => x.code === document.getElementById('draftDesignSelect').value) || state.designs[0];
    document.getElementById('draftColorSelect').innerHTML = d.colors.map((c) => `<option value="${c}">${c}</option>`).join('');
    document.getElementById('draftRateInput').value = String(d.ratePaisa / 100);
    document.getElementById('catalogRateHint').textContent = `Catalog snapshot: ${fmtPkr(d.ratePaisa)} / pair`;
    renderDraftForm();
  }

  function renderDraftForm() {
    const cid = Number(document.getElementById('draftCustomerSelect').value || state.customers[0].id);
    const packing = document.getElementById('draftPackingSelect').value;
    const packets = Math.max(1, parseInt(document.getElementById('draftPacketsInput').value || '1', 10));
    const perSize = packing === '6-pair' ? packets : packets * 2;
    const totalPairs = perSize * 6;
    const ratePaisa = Math.round(Number(document.getElementById('draftRateInput').value || 0) * 100);
    const discountPaisa = Math.round(Number(document.getElementById('draftDiscountInput').value || 0) * 100);
    const grossPaisa = totalPairs * ratePaisa;
    const netPaisa = grossPaisa - discountPaisa;
    const curBal = getCustomerBalancePaisa(cid);

    document.getElementById('draftSizeChips').innerHTML = [36, 37, 38, 39, 40, 41]
      .map((sz) => `<span class="size-chip">Size ${sz}: ${perSize} pairs</span>`).join('');

    document.getElementById('draftSummaryBar').innerHTML = `
      <span>Total Pairs: <strong>${totalPairs}</strong> (${packets} × ${packing})</span>
      <span>Gross: <strong class="ltr-code">${fmtPkr(grossPaisa)}</strong></span>
      <span>Discount: <strong class="ltr-code">${fmtPkr(discountPaisa)}</strong></span>
      <span>Net Draft Total: <strong class="ltr-code">${fmtPkr(netPaisa)}</strong></span>
      <span>Balance Impact: <strong class="ltr-code">${fmtPkr(curBal)} → ${fmtPkr(curBal + netPaisa)}</strong> (no credit cap)</span>`;
  }

  function saveDraftInvoice() {
    const cid = Number(document.getElementById('draftCustomerSelect').value);
    const location = document.getElementById('draftLocationSelect').value;
    const date = document.getElementById('draftDateInput').value;
    const d = state.designs.find((x) => x.code === document.getElementById('draftDesignSelect').value);
    const color = document.getElementById('draftColorSelect').value;
    const packing = document.getElementById('draftPackingSelect').value;
    const packets = parseInt(document.getElementById('draftPacketsInput').value || '0', 10);
    const ratePaisa = Math.round(Number(document.getElementById('draftRateInput').value || 0) * 100);
    const discountPaisa = Math.round(Number(document.getElementById('draftDiscountInput').value || 0) * 100);
    const pairs = (packing === '6-pair' ? 6 : 12) * packets;
    const grossPaisa = pairs * ratePaisa;

    if (!Number.isInteger(packets) || packets < 1) {
      showToast('Validation Error: Packet count must be a positive whole integer.');
      return;
    }
    if (ratePaisa <= 0 || discountPaisa < 0 || discountPaisa > grossPaisa) {
      showToast('Validation Error: Check rate (> 0) and discount (0 <= discount <= gross).');
      return;
    }

    const draftNo = `DRF-${String(state.nextDraftSeq).padStart(6, '0')}`;
    state.nextDraftSeq += 1;
    state.drafts.push({
      id: state.nextDraftSeq,
      draftNo,
      date,
      customerId: cid,
      location,
      designCode: d.code,
      designName: d.name,
      color,
      packing,
      packets,
      pairs,
      catalogRatePaisa: d.ratePaisa,
      ratePaisa,
      discountPaisa,
      netPaisa: grossPaisa - discountPaisa,
      createdBy: state.role === 'owner' ? 'Owner (Demo)' : 'Salesman (Demo)'
    });
    updateStatusBar();
    renderApprovalQueue();
    showToast(`Saved ${draftNo} (draft only — NO stock deduction, NO ledger entry, NO SINV consumed).`);
  }

  function renderApprovalQueue() {
    const isOwner = state.role === 'owner';
    document.getElementById('queueSalesmanNotice').classList.toggle('hidden', isOwner);
    document.getElementById('approvalQueueBody').innerHTML = state.drafts.map((dr) => {
      const cust = getCustomerById(dr.customerId);
      const overrideFlag = dr.ratePaisa !== dr.catalogRatePaisa ? ' <span class="badge badge-historical">Rate Override</span>' : '';
      return `<tr>
        <td class="ltr-code">${dr.draftNo}</td>
        <td class="ltr-code">${dr.date}</td>
        <td>${cust ? cust.name : '—'}</td>
        <td>${dr.location}</td>
        <td>${dr.designCode} ${dr.color} (${dr.packets}× ${dr.packing})${overrideFlag}</td>
        <td class="num">${dr.pairs}</td>
        <td class="num">${fmtPkr(dr.discountPaisa)}</td>
        <td class="num"><strong>${fmtPkr(dr.netPaisa)}</strong></td>
        <td>${dr.createdBy}</td>
        <td>
          <button type="button" class="btn success sm" data-approve="${dr.id}" ${!isOwner ? 'disabled' : ''}>Approve &amp; Assign SINV</button>
          <button type="button" class="btn danger sm" data-reject="${dr.id}" ${!isOwner ? 'disabled' : ''}>Reject</button>
        </td>
      </tr>`;
    }).join('') || '<tr><td colspan="10" class="muted">No pending drafts awaiting Owner approval.</td></tr>';

    document.querySelectorAll('[data-approve]').forEach((b) =>
      b.addEventListener('click', () => approveDraft(Number(b.dataset.approve)))
    );
    document.querySelectorAll('[data-reject]').forEach((b) =>
      b.addEventListener('click', () => openRejectModal(Number(b.dataset.reject)))
    );
  }

  function openRejectModal(draftId) {
    if (state.role !== 'owner') return;
    const dr = state.drafts.find((d) => d.id === draftId);
    if (!dr) return;
    state.rejectingDraftId = draftId;
    const cust = getCustomerById(dr.customerId);
    document.getElementById('rejectDraftSummary').innerHTML =
      `Rejecting <strong class="ltr-code">${dr.draftNo}</strong> for <strong>${cust ? cust.name : '—'}</strong> (${dr.pairs} pairs, <span class="ltr-code">${fmtPkr(dr.netPaisa)}</span>).`;
    document.getElementById('rejectReasonInput').value = '';
    document.getElementById('rejectError').classList.add('hidden');
    document.getElementById('rejectModal').classList.remove('hidden');
  }

  function confirmRejectDraft() {
    if (state.role !== 'owner') return;
    const reason = document.getElementById('rejectReasonInput').value.trim();
    const err = document.getElementById('rejectError');
    if (reason.length < 5) {
      err.textContent = 'A clear rejection reason (minimum 5 characters) is required.';
      err.classList.remove('hidden');
      return;
    }
    const idx = state.drafts.findIndex((d) => d.id === state.rejectingDraftId);
    if (idx === -1) return;
    const dr = state.drafts.splice(idx, 1)[0];
    state.rejectedDrafts.unshift({
      ...dr,
      status: 'rejected',
      rejectedBy: 'Owner (Demo)',
      rejectedAt: new Date().toISOString(),
      rejectionReason: reason
    });
    document.getElementById('rejectModal').classList.add('hidden');
    updateStatusBar();
    renderApprovalQueue();
    renderApprovedInvoices();
    showToast(`Draft ${dr.draftNo} marked Rejected (history preserved; NO SINV consumed, NO stock/ledger impact).`);
  }

  function reviseRejectedDraft(draftNo) {
    const src = state.rejectedDrafts.find((d) => d.draftNo === draftNo);
    if (!src) return;
    const newDraftNo = `DRF-${String(state.nextDraftSeq).padStart(6, '0')}`;
    state.nextDraftSeq += 1;
    state.drafts.push({
      id: Date.now(),
      draftNo: newDraftNo,
      revisedFromDraftNo: src.draftNo,
      date: src.date,
      customerId: src.customerId,
      location: src.location,
      designCode: src.designCode,
      designName: src.designName,
      color: src.color,
      packing: src.packing,
      packets: src.packets,
      pairs: src.pairs,
      catalogRatePaisa: src.catalogRatePaisa,
      ratePaisa: src.ratePaisa,
      discountPaisa: src.discountPaisa,
      netPaisa: src.netPaisa,
      createdBy: state.role === 'owner' ? 'Owner (Demo)' : 'Salesman (Demo)'
    });
    updateStatusBar();
    renderApprovalQueue();
    showToast(`Created revised draft ${newDraftNo} from rejected ${src.draftNo} (original rejected record preserved).`);
  }

  function approveDraft(draftId) {
    if (state.role !== 'owner') return;
    const idx = state.drafts.findIndex((d) => d.id === draftId);
    if (idx === -1) return;
    const dr = state.drafts[idx];
    if (state.stockPairs[dr.location] < dr.pairs) {
      showToast(`Approval blocked: Insufficient stock at ${dr.location}.`);
      return;
    }
    const sinvNo = `SINV-${String(state.nextSinvSeq).padStart(6, '0')}`;
    state.nextSinvSeq += 1;
    const ledgerId = state.nextLedgerSeq++;

    state.stockPairs[dr.location] -= dr.pairs;
    state.ledger.push({
      id: ledgerId,
      customerId: dr.customerId,
      entryDate: dr.date,
      originKind: 'system',
      entryType: 'sales_invoice',
      ref: sinvNo,
      desc: `Approved Sales Invoice (${dr.pairs} pairs, ${dr.location})`,
      debitPaisa: dr.netPaisa,
      creditPaisa: 0
    });
    state.postedInvoices.unshift({
      id: Date.now(),
      sinvNo,
      draftNo: dr.draftNo,
      date: dr.date,
      customerId: dr.customerId,
      location: dr.location,
      pairs: dr.pairs,
      netPaisa: dr.netPaisa,
      handedOver: false,
      status: 'approved',
      ledgerEntryId: ledgerId
    });
    state.drafts.splice(idx, 1);

    const panel = document.getElementById('approvalResultPanel');
    panel.classList.remove('hidden');
    panel.innerHTML = `<strong>Demo Approved:</strong> ${dr.draftNo} → official <span class="ltr-code">${sinvNo}</span>.
      Simulated effects: <strong>−${dr.pairs} pairs</strong> from ${dr.location}, and <strong>+${fmtPkr(dr.netPaisa)} Dr</strong> posted to Customer Ledger.`;

    updateStatusBar();
    renderApprovalQueue();
    renderApprovedInvoices();
    showToast(`Approved ${sinvNo} (simulated atomic stock + ledger posting).`);
  }

  function renderApprovedInvoices() {
    const filterEl = document.getElementById('historyStatusFilter');
    const filterVal = filterEl ? filterEl.value : 'all';

    const combinedRows = [
      ...state.postedInvoices.map((inv) => ({
        kind: 'posted',
        status: inv.status,
        sinvNo: inv.sinvNo,
        draftNo: inv.draftNo,
        date: inv.date,
        customerId: inv.customerId,
        location: inv.location,
        pairs: inv.pairs,
        netPaisa: inv.netPaisa,
        handedOver: inv.handedOver,
        id: inv.id
      })),
      ...state.rejectedDrafts.map((dr) => ({
        kind: 'rejected',
        status: 'rejected',
        sinvNo: '— (None)',
        draftNo: dr.draftNo,
        date: dr.date,
        customerId: dr.customerId,
        location: dr.location,
        pairs: dr.pairs,
        netPaisa: dr.netPaisa,
        rejectedBy: dr.rejectedBy,
        rejectedAt: dr.rejectedAt,
        rejectionReason: dr.rejectionReason,
        id: dr.id
      }))
    ].filter((row) => filterVal === 'all' || row.status === filterVal);

    document.getElementById('approvedInvoicesBody').innerHTML = combinedRows.map((row) => {
      const cust = getCustomerById(row.customerId);
      let metaHtml = '';
      let actionHtml = '<span class="muted">Reversed (terminal)</span>';
      if (row.kind === 'rejected') {
        metaHtml = `<strong>By:</strong> ${row.rejectedBy}<br/><strong>At:</strong> <span class="ltr-code">${row.rejectedAt.slice(0, 16).replace('T', ' ')}</span><br/><strong>Reason:</strong> ${row.rejectionReason}`;
        actionHtml = `<button type="button" class="btn sm" data-revise="${row.draftNo}">Create Revised Draft</button><div class="muted" style="font-size:10px;margin-top:2px;">Cannot approve directly</div>`;
      } else if (row.status === 'approved') {
        metaHtml = row.handedOver ? 'Handed Over' : 'Not Handed Over';
        if (row.handedOver) {
          actionHtml = '<span class="badge badge-blocked" title="Post-handover reversal is blocked in Phase 10">Blocked (Handed Over)</span>';
        } else {
          actionHtml = `<button type="button" class="btn danger sm" data-rev="${row.id}" ${state.role !== 'owner' ? 'disabled title="Owner only"' : ''}>Pre-Handover Reversal</button>`;
        }
      } else {
        metaHtml = 'Pre-handover reversed';
      }
      return `<tr>
        <td class="ltr-code"><strong>${row.sinvNo}</strong></td>
        <td class="ltr-code">${row.draftNo}</td>
        <td class="ltr-code">${row.date}</td>
        <td>${cust ? cust.name : '—'}</td>
        <td>${row.location}</td>
        <td class="num">${row.pairs}</td>
        <td class="num">${fmtPkr(row.netPaisa)}</td>
        <td style="font-size:11px;">${metaHtml}</td>
        <td><span class="badge badge-${row.status}">${row.status}</span></td>
        <td>${actionHtml}</td>
      </tr>`;
    }).join('') || '<tr><td colspan="10" class="muted">No records match the selected filter.</td></tr>';

    document.querySelectorAll('[data-rev]').forEach((b) =>
      b.addEventListener('click', () => openReversalModal(Number(b.dataset.rev)))
    );
    document.querySelectorAll('[data-revise]').forEach((b) =>
      b.addEventListener('click', () => reviseRejectedDraft(b.dataset.revise))
    );
  }

  function openReversalModal(invId) {
    if (state.role !== 'owner') return;
    state.reversingInvoiceId = invId;
    const inv = state.postedInvoices.find((i) => i.id === invId);
    document.getElementById('reversalInvoiceSummary').innerHTML =
      `Reversing <strong class="ltr-code">${inv.sinvNo}</strong>: restores <strong>+${inv.pairs} pairs</strong> to original location <strong>${inv.location}</strong> and posts <strong>${fmtPkr(inv.netPaisa)} Cr</strong>.`;
    document.getElementById('chkGoodsPresent').checked = false;
    document.getElementById('chkNotHandedOver').checked = false;
    document.getElementById('reversalReasonInput').value = '';
    document.getElementById('reversalError').classList.add('hidden');
    document.getElementById('reversalModal').classList.remove('hidden');
  }

  function confirmReversal() {
    const p1 = document.getElementById('chkGoodsPresent').checked;
    const p2 = document.getElementById('chkNotHandedOver').checked;
    const reason = document.getElementById('reversalReasonInput').value.trim();
    const err = document.getElementById('reversalError');
    if (!p1 || !p2) {
      err.textContent = 'Blocked: Both mandatory physical-presence and non-handover confirmations are required.';
      err.classList.remove('hidden');
      return;
    }
    if (reason.length < 5) {
      err.textContent = 'A clear reversal reason (minimum 5 characters) is required.';
      err.classList.remove('hidden');
      return;
    }
    const inv = state.postedInvoices.find((i) => i.id === state.reversingInvoiceId);
    inv.status = 'reversed';
    state.stockPairs[inv.location] += inv.pairs;
    state.ledger.push({
      id: state.nextLedgerSeq++,
      customerId: inv.customerId,
      entryDate: inv.date,
      originKind: 'system',
      entryType: 'sales_invoice_reversal',
      ref: `REV-${inv.sinvNo}`,
      desc: `Pre-Handover Reversal: ${reason}`,
      debitPaisa: 0,
      creditPaisa: inv.netPaisa
    });
    document.getElementById('reversalModal').classList.add('hidden');
    updateStatusBar();
    renderApprovedInvoices();
    showToast(`Pre-handover reversal complete for ${inv.sinvNo} (demo stock restored to ${inv.location}).`);
  }

  function switchDealerSubtab(tab) {
    document.querySelectorAll('#dealerSubtabs .subtab').forEach((b) =>
      b.classList.toggle('active', b.dataset.subtab === tab)
    );
    document.querySelectorAll('#view-dealers-retailers .subtab-panel').forEach((p) => p.classList.add('hidden'));
    document.getElementById(`subtab-${tab}`).classList.remove('hidden');
  }

  function switchInvoiceSubtab(tab) {
    document.querySelectorAll('#invoiceSubtabs .subtab').forEach((b) =>
      b.classList.toggle('active', b.dataset.invtab === tab)
    );
    document.querySelectorAll('#view-invoices-billing .subtab-panel').forEach((p) => p.classList.add('hidden'));
    document.getElementById(`invtab-${tab}`).classList.remove('hidden');
  }

  // Event Wiring
  document.querySelectorAll('.role-btn').forEach((btn) =>
    btn.addEventListener('click', () => {
      state.role = btn.dataset.role;
      document.querySelectorAll('.role-btn').forEach((b) => b.classList.toggle('active', b === btn));
      renderCustomers();
      renderCustomerSelects();
      updateImportGuard();
      renderApprovalQueue();
      renderApprovedInvoices();
      showToast(`Simulated role switched to ${state.role.toUpperCase()}.`);
    })
  );

  document.getElementById('langToggleBtn').addEventListener('click', () => {
    state.lang = state.lang === 'en' ? 'ur' : 'en';
    applyI18n();
  });

  document.querySelectorAll('#dealerSubtabs .subtab').forEach((b) =>
    b.addEventListener('click', () => {
      switchDealerSubtab(b.dataset.subtab);
      if (b.dataset.subtab === 'ledger') renderLedger();
    })
  );
  document.querySelectorAll('#invoiceSubtabs .subtab').forEach((b) =>
    b.addEventListener('click', () => switchInvoiceSubtab(b.dataset.invtab))
  );

  document.getElementById('customerSearch').addEventListener('input', renderCustomers);
  document.getElementById('customerTypeFilter').addEventListener('change', renderCustomers);
  document.getElementById('addCustomerBtn').addEventListener('click', () => openCustomerModal(null));
  document.getElementById('saveCustomerBtn').addEventListener('click', saveCustomer);
  document.getElementById('ledgerFilterBtn').addEventListener('click', renderLedger);
  document.getElementById('ledgerCustomerSelect').addEventListener('change', renderLedger);
  document.getElementById('ledgerResetBtn').addEventListener('click', () => {
    document.getElementById('ledgerDateFrom').value = '';
    document.getElementById('ledgerDateTo').value = '';
    renderLedger();
  });

  document.getElementById('runImportPreviewBtn').addEventListener('click', runImportPreview);
  document.getElementById('toggleDupDemoBtn').addEventListener('click', () => {
    state.importDuplicateDemo = !state.importDuplicateDemo;
    showToast(state.importDuplicateDemo ? 'Duplicate re-import simulation ON.' : 'Duplicate re-import simulation OFF.');
    runImportPreview();
  });
  document.getElementById('commitImportDemoBtn').addEventListener('click', () => {
    showToast('Demo import committed (simulated — no real database modified).');
    document.getElementById('commitImportDemoBtn').disabled = true;
  });

  document.getElementById('draftDesignSelect').addEventListener('change', updateColorAndRate);
  ['draftCustomerSelect', 'draftPackingSelect', 'draftPacketsInput', 'draftRateInput', 'draftDiscountInput']
    .forEach((id) => document.getElementById(id).addEventListener('input', renderDraftForm));
  document.getElementById('saveDraftBtn').addEventListener('click', saveDraftInvoice);
  document.getElementById('confirmReversalBtn').addEventListener('click', confirmReversal);
  document.getElementById('confirmRejectBtn').addEventListener('click', confirmRejectDraft);
  document.getElementById('historyStatusFilter').addEventListener('change', renderApprovedInvoices);
  document.getElementById('goDealersBtn').addEventListener('click', () => navigate('dealers-retailers'));
  document.getElementById('goInvoicesBtn').addEventListener('click', () => navigate('invoices-billing'));

  document.querySelectorAll('[data-close]').forEach((b) =>
    b.addEventListener('click', () => document.getElementById(b.dataset.close).classList.add('hidden'))
  );

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal-backdrop').forEach((m) => m.classList.add('hidden'));
    }
  });

  // Initial Boot
  initDraftSelectors();
  navigate('dealers-retailers');
  runImportPreview();
})();

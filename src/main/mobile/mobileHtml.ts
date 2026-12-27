// Self-contained mobile web UI served by the mobile access server.
export const MOBILE_HTML = `<!doctype html>
<html lang="ur" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>AF Shoes ERP — موبائل</title>
<style>
body{font-family:system-ui,sans-serif;margin:0;background:#eef2f7;color:#10233f}
header{background:#0d2a54;color:#fff;padding:14px 16px;font-weight:700}
main{padding:14px;max-width:640px;margin:auto}
.card{background:#fff;border-radius:12px;padding:14px;margin:10px 0;box-shadow:0 1px 4px #0002}
input,button{width:100%;padding:12px;margin:6px 0;border-radius:10px;border:1px solid #cbd5e1;font-size:16px;box-sizing:border-box}
button{background:#0d9488;color:#fff;border:0;font-weight:700}
.tabs{display:flex;gap:6px;flex-wrap:wrap}.tabs button{width:auto;flex:1;background:#0d2a54}
.num{font-size:26px;font-weight:800}.muted{color:#64748b}.err{color:#b91c1c}
table{width:100%;border-collapse:collapse}td,th{padding:8px 4px;border-bottom:1px solid #e2e8f0;text-align:right}
</style></head><body>
<header>AF Shoes ERP — موبائل رسائی</header><main>
<div id="login" class="card">
<h3>لاگ اِن کریں</h3>
<input id="u" placeholder="Username" autocomplete="username">
<input id="p" type="password" placeholder="Password" autocomplete="current-password">
<button onclick="login()">داخل ہوں</button><p id="e" class="err"></p>
<p class="muted">وہی صارف نام اور پاسورڈ جو کمپیوٹر والے ERP میں ہے۔</p></div>
<div id="app" style="display:none">
<div class="tabs">
<button onclick="show('summary')">خلاصہ</button>
<button onclick="show('customers')">گاہک / ادھار</button>
<button onclick="show('invoices')">انوائس</button>
<button onclick="show('stock')">اسٹاک</button>
</div><div id="view"></div>
<button onclick="logout()" style="background:#b91c1c">لاگ آؤٹ</button></div>
</main><script>
let token=localStorage.getItem('af_mobile_token')||'';
async function api(path){const r=await fetch(path,{headers:{Authorization:'Bearer '+token}});
 if(r.status===401){logout()} return r.json()}
async function login(){const r=await fetch('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},
 body:JSON.stringify({username:u.value,password:p.value})});const j=await r.json();
 if(j.ok){token=j.token;localStorage.setItem('af_mobile_token',token);enter()}else e.textContent=j.error}
function enter(){login.style.display='none';document.getElementById('app').style.display='block';show('summary')}
function logout(){token='';localStorage.removeItem('af_mobile_token');location.reload()}
const pkr=v=>'Rs. '+Math.round((v||0)/100).toLocaleString('en-PK');
async function show(kind){const v=document.getElementById('view');v.innerHTML='<div class=card>لوڈ ہو رہا ہے…</div>';
 const j=await api('/api/'+kind);if(!j.ok){v.innerHTML='<div class=card>'+(j.error||'Error')+'</div>';return}
 if(kind==='summary'){const d=j.data;v.innerHTML=['گاہک:'+d.customers,'انوائس:'+d.invoices,'ڈیزائن:'+d.designs,'اسٹاک جوڑے:'+d.stockPairs]
  .map(x=>'<div class=card><span class=num>'+x.split(':')[1]+'</span><div class=muted>'+x.split(':')[0]+'</div></div>').join('');return}
 const rows=j.data;if(!rows.length){v.innerHTML='<div class=card>کوئی ریکارڈ نہیں</div>';return}
 v.innerHTML='<div class=card><table>'+rows.map(r=>'<tr>'+Object.values(r).map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')+'</table></div>'}
if(token)enter();
</script></body></html>`

const $ = id => document.getElementById(id);
let api, profile;
let contexts = [], classStats = [], assessments = [], roster = [];
let selectedContext = null, selectedAssessment = null;
let isTeacherMode = false;
let systemSettings = null;

function esc(s){return String(s??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;")}
function formatRole(r){return (r||"-").replaceAll("_"," ")}
function localDateID(){return new Intl.DateTimeFormat("id-ID",{timeZone:"Asia/Jakarta",weekday:"long",day:"numeric",month:"long",year:"numeric"}).format(new Date())}
function localISODate(){const p=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());const o={};p.forEach(x=>o[x.type]=x.value);return `${o.year}-${o.month}-${o.day}`}
function routeFor(code){return {DASHBOARD:"dashboard.html",ADMINISTRASI_KEPALA:"administrasi.html",DATA_SISWA:"siswa.html",DATA_GURU:"guru.html",KELAS:"kelas.html",MATA_PELAJARAN:"mapel.html",JADWAL:"jadwal.html",ABSENSI_GURU:"absensi-guru.html",ABSENSI_SISWA:"absensi-siswa.html",NILAI:"nilai.html",PRESTASI:"prestasi.html",BERITA:"berita.html",PENGUMUMAN:"pengumuman.html",AGENDA:"agenda.html",KEUANGAN:"keuangan.html",PORTAL_WALI:"wali-admin.html",PENGATURAN:"pengaturan.html",PKM_KURIKULUM:"unit-kerja.html?unit=PKM_KURIKULUM",PKM_KESISWAAN:"unit-kerja.html?unit=PKM_KESISWAAN",PKM_BENDAHARA_SARPRAS:"unit-kerja.html?unit=PKM_BENDAHARA_SARPRAS",PKM_HUMASY:"unit-kerja.html?unit=PKM_HUMASY",KEPALA_TU:"unit-kerja.html?unit=KEPALA_TU",KALAB_IPA:"unit-kerja.html?unit=KALAB_IPA",KALAB_BISNIS:"unit-kerja.html?unit=KALAB_BISNIS"}[code]||"#"}
function fmtNum(n){if(n===null||n===undefined||n==="")return "-";return Number(n).toLocaleString("id-ID",{maximumFractionDigits:2})}
function assessmentProgress(a){const total=Number(a.student_count||0),filled=Number(a.filled_count||0);return{total,filled,missing:Math.max(0,total-filled),pct:total?Math.round(filled/total*100):0,complete:total>0&&filled>=total}}
function filteredAssessments(){const q=$("assessmentSearch").value.trim().toLowerCase(),type=$("assessmentTypeFilter").value,progress=$("assessmentProgressFilter").value;return assessments.filter(a=>{const p=assessmentProgress(a);return(!q||`${a.title} ${a.assessment_type}`.toLowerCase().includes(q))&&(!type||a.assessment_type===type)&&(!progress||(progress==="INCOMPLETE"&&!p.complete)||(progress==="COMPLETE"&&p.complete)||(progress==="DRAFT"&&!a.is_published))})}

async function loadProfile(user){const r=await api.db.select("profiles",`select=id,full_name,role,is_active,teacher_id&id=eq.${encodeURIComponent(user.id)}&limit=1`);if(!r?.[0])throw new Error("Profil pengguna tidak ditemukan.");if(!r[0].is_active)throw new Error("Akun SIMANIS tidak aktif.");return r[0]}
async function loadSystemSettings(){try{const x=await api.db.rpc("get_public_system_settings",{});systemSettings=Array.isArray(x)?x[0]:x}catch(err){console.warn("Pengaturan madrasah:",err);systemSettings=null}}
async function loadMenu(){const m=await api.db.rpc("get_my_modules",{});$("sidebarMenu").innerHTML=(m||[]).map(x=>`<a href="${routeFor(x.code)}" class="nav-item ${x.code==="NILAI"?"active":""}"><span class="nav-dot"></span><span>${esc(x.name)}</span></a>`).join("");document.querySelectorAll('.nav-item[href="#"]').forEach(a=>a.addEventListener("click",e=>{e.preventDefault();alert(`Modul "${a.textContent.trim()}" akan diaktifkan bertahap.`)}))}

function applyTeacherUI(){
  isTeacherMode=["GURU","WALI_KELAS"].includes(String(profile.role||"").toUpperCase());
  if(!isTeacherMode)return;
  $("pageTitle").textContent="Nilai Kelas Saya";
  $("pageSubtitle").textContent="Kelola asesmen dan nilai hanya untuk kelas serta mata pelajaran yang Anda ampu.";
  $("topbarSubtitle").textContent="Sistem Informasi MA Nurul Islam · Nilai Kelas Saya";
  $("teacherGradeNote").classList.add("show");
  $("contextStrip").classList.add("show");
  $("modeLabel").textContent="Belum Lengkap";
  $("modeSub").textContent="Asesmen perlu dilengkapi";
}

async function loadContext(){
  const [ctx,cs]=await Promise.all([
    api.db.rpc("get_my_grade_context",{}),
    api.db.select("v_classes_current","select=id,name,active_students&is_active=eq.true&order=grade_level.asc,name.asc")
  ]);
  contexts=ctx||[];classStats=cs||[];
  renderContextStrip();

  const classMap=new Map();
  contexts.forEach(c=>{if(!classMap.has(c.class_id))classMap.set(c.class_id,c.class_name)});
  $("classFilter").innerHTML='<option value="">Pilih Kelas...</option>'+[...classMap.entries()].map(([id,name])=>`<option value="${id}">${esc(name)}</option>`).join("");

  if(classMap.size){
    const first=[...classMap.keys()][0];
    $("classFilter").value=first;
    await onClassChange();
  }else renderEmptyContext()
}

function renderContextStrip(){
  if(!isTeacherMode)return;
  $("contextStrip").innerHTML=contexts.map(c=>`<button type="button" class="context-card ${selectedContext?.class_id===c.class_id&&selectedContext?.subject_id===c.subject_id?"active":""}" data-context-class="${c.class_id}" data-context-subject="${c.subject_id}"><b>${esc(c.class_name)}</b><span>${esc(c.subject_code||"")} · ${esc(c.subject_name)}</span><span class="mini">${c.can_manage?"KELOLA NILAI":"LIHAT"}</span></button>`).join("");
  document.querySelectorAll("[data-context-class]").forEach(b=>b.onclick=async()=>{
    $("classFilter").value=b.dataset.contextClass;
    await onClassChange(b.dataset.contextSubject);
  });
}

function renderEmptyContext(){
  selectedContext=null;assessments=[];roster=[];selectedAssessment=null;
  $("subjectFilter").innerHTML='<option value="">Tidak ada mata pelajaran</option>';
  $("assessmentGrid").innerHTML='<div class="grade-empty" style="grid-column:1/-1">Tidak ada kelas/mata pelajaran yang dapat diakses akun ini.</div>';
  $("gradeBody").innerHTML='<tr><td colspan="5"><div class="grade-empty">Tidak ada data nilai yang dapat diakses.</div></td></tr>';
  $("statStudents").textContent="0";$("statAssessments").textContent="0";$("statFilled").textContent="0";$("statMode").textContent="-";
  $("addAssessmentBtn").disabled=true;$("saveGradesBtn").disabled=true;$("bulkTools").classList.remove("show");$("exportExcelBtn").disabled=true;$("printGradesBtn").disabled=true;
}

async function onClassChange(preferredSubject=null){
  const cid=$("classFilter").value;
  const subs=contexts.filter(x=>x.class_id===cid);
  $("subjectFilter").innerHTML=subs.map(x=>`<option value="${x.subject_id}">${esc(x.subject_code)} · ${esc(x.subject_name)}</option>`).join("");
  if(subs.length){
    const sid=preferredSubject&&subs.some(x=>x.subject_id===preferredSubject)?preferredSubject:subs[0].subject_id;
    $("subjectFilter").value=sid;
    await onSubjectChange();
  }else renderEmptyContext();
}

async function onSubjectChange(){
  const cid=$("classFilter").value,sid=$("subjectFilter").value;
  selectedContext=contexts.find(x=>x.class_id===cid&&x.subject_id===sid)||null;
  selectedAssessment=null;roster=[];
  $("addAssessmentBtn").disabled=!selectedContext?.can_manage;
  await loadAssessments();
  renderContextStrip();
}

async function loadAssessments(preferredId=null){
  if(!selectedContext)return;
  assessments=await api.db.rpc("get_grade_assessments",{p_class_id:selectedContext.class_id,p_subject_id:selectedContext.subject_id})||[];
  renderAssessmentStats();renderAssessments();

  const pick=preferredId&&assessments.some(a=>a.id===preferredId)
    ?preferredId
    :(isTeacherMode?(assessments.find(a=>!assessmentProgress(a).complete)?.id||null):null);

  if(pick)await openAssessment(pick);
  else clearGradePanel();
}

function renderAssessmentStats(){
  const cls=classStats.find(x=>x.id===selectedContext?.class_id);
  $("statStudents").textContent=Number(cls?.active_students||0);
  $("statAssessments").textContent=assessments.length;
  $("statFilled").textContent=assessments.reduce((n,a)=>n+Number(a.filled_count||0),0);
  const incomplete=assessments.filter(a=>!assessmentProgress(a).complete).length;
  $("statMode").textContent=isTeacherMode?String(incomplete):(selectedContext?.can_manage?"Kelola":"Lihat");
}

function renderAssessments(){
  const data=filteredAssessments();
  if(!data.length){$("assessmentGrid").innerHTML='<div class="grade-empty" style="grid-column:1/-1">Tidak ada asesmen yang cocok dengan filter.</div>';return}
  $("assessmentGrid").innerHTML=data.map(a=>{
    const p=assessmentProgress(a);
    return `<article class="assessment-card ${selectedAssessment?.id===a.id?"active":""}" data-open="${a.id}">
      <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start"><div><span class="type-pill">${esc(a.assessment_type)}</span><h4 style="margin-top:8px">${esc(a.title)}</h4><p>${a.assessment_date?esc(a.assessment_date):"Tanpa tanggal"}</p></div><div style="display:flex;gap:5px;flex-wrap:wrap;justify-content:flex-end"><span class="pub-pill ${a.is_published?"":"draft-pill"}">${a.is_published?"Publik":"Draft"}</span><span class="progress-pill ${p.complete?"done":""}">${p.complete?"LENGKAP":`${p.missing} KOSONG`}</span></div></div>
      <div class="progress-track"><i style="width:${p.pct}%"></i></div>
      <div class="assessment-meta"><div><b>Terisi</b><br>${p.filled}/${p.total}</div><div><b>Rata-rata</b><br>${a.average_score===null?"-":fmtNum(a.average_score)} / ${fmtNum(a.max_score)}</div><div><b>Skor Maks.</b><br>${fmtNum(a.max_score)}</div><div><b>Bobot</b><br>${fmtNum(a.weight)}</div></div>
      <div class="assessment-actions">${selectedContext?.can_manage?`<button class="mini-btn" data-edit="${a.id}">Edit</button>`:""}<button class="mini-btn" data-open-btn="${a.id}">Input / Lihat Nilai</button></div>
    </article>`
  }).join("");
  document.querySelectorAll("[data-open]").forEach(el=>el.addEventListener("click",e=>{if(e.target.closest("[data-edit]"))return;openAssessment(el.dataset.open)}));
  document.querySelectorAll("[data-open-btn]").forEach(b=>b.addEventListener("click",e=>{e.stopPropagation();openAssessment(b.dataset.openBtn)}));
  document.querySelectorAll("[data-edit]").forEach(b=>b.addEventListener("click",e=>{e.stopPropagation();openAssessmentModal(b.dataset.edit)}));
}

function clearGradePanel(){
  selectedAssessment=null;roster=[];
  $("gradeTitle").textContent="Pilih asesmen";$("gradeSubtitle").textContent="Nilai siswa akan tampil di sini.";
  $("gradeBody").innerHTML='<tr><td colspan="5"><div class="grade-empty">Pilih salah satu asesmen di atas.</div></td></tr>';
  $("saveInfo").innerHTML='<i id="saveDot" class="save-dot"></i>Belum ada asesmen dipilih.';$("saveGradesBtn").disabled=true;$("bulkTools").classList.remove("show");$("exportExcelBtn").disabled=true;$("printGradesBtn").disabled=true;
}

async function openAssessment(id){
  selectedAssessment=assessments.find(a=>a.id===id)||null;if(!selectedAssessment)return;
  renderAssessments();
  $("gradeTitle").textContent=selectedAssessment.title;
  $("gradeSubtitle").textContent=`${selectedContext.class_name} · ${selectedContext.subject_name} · ${selectedAssessment.assessment_type} · Maks. ${fmtNum(selectedAssessment.max_score)}`;
  $("gradeBody").innerHTML='<tr><td colspan="5"><div class="grade-empty">Memuat daftar siswa...</div></td></tr>';
  roster=await api.db.rpc("get_assessment_grade_roster",{p_assessment_id:id})||[];
  $("bulkTools").classList.toggle("show",!!selectedContext?.can_manage);
  $("exportExcelBtn").disabled=!roster.length;
  $("printGradesBtn").disabled=!roster.length;
  $("bulkScore").max=Number(selectedAssessment.max_score);
  renderRoster();
}

function renderRoster(){
  if(!roster.length){$("gradeBody").innerHTML='<tr><td colspan="5"><div class="grade-empty">Tidak ada siswa aktif pada kelas ini.</div></td></tr>';return}
  const disabled=selectedContext?.can_manage?"":"disabled";
  $("gradeBody").innerHTML=roster.map((r,i)=>`<tr><td>${r.roll_number??i+1}</td><td><strong>${esc(r.full_name)}</strong><div class="student-sub">NIS ${esc(r.nis||"-")} · NISN ${esc(r.nisn||"-")}</div></td><td>${esc(r.gender||"-")}</td><td><input class="score-input ${r.score===null||r.score===undefined||r.score===""?"empty-score":""}" data-score="${r.enrollment_id}" type="number" min="0" max="${Number(selectedAssessment.max_score)}" step="0.01" value="${r.score??""}" ${disabled}></td><td><input class="note-input" data-note="${r.enrollment_id}" type="text" value="${esc(r.note||"")}" placeholder="Opsional" ${disabled}></td></tr>`).join("");
  document.querySelectorAll("[data-score]").forEach(i=>i.addEventListener("input",()=>{const r=roster.find(x=>x.enrollment_id===i.dataset.score);if(r)r.score=i.value===""?null:Number(i.value);i.classList.toggle("empty-score",i.value==="");updateSaveInfo()}));
  document.querySelectorAll("[data-note]").forEach(i=>i.addEventListener("input",()=>{const r=roster.find(x=>x.enrollment_id===i.dataset.note);if(r)r.note=i.value||null}));
  updateSaveInfo();
}

function updateSaveInfo(){
  if(!selectedAssessment){$("saveInfo").textContent="Belum ada asesmen dipilih.";return}
  const filled=roster.filter(r=>r.score!==null&&r.score!==undefined&&r.score!=="").length;
  const missing=Math.max(0,roster.length-filled),complete=roster.length>0&&missing===0;
  $("saveInfo").innerHTML=`<i class="save-dot ${complete?"good":"warn"}"></i>${filled}/${roster.length} nilai terisi · ${missing} kosong · Skor maksimum ${fmtNum(selectedAssessment.max_score)}${selectedContext?.can_manage?"":" · mode lihat saja"}`;
  $("saveGradesBtn").disabled=!selectedContext?.can_manage;
}


function safeFileName(v){
  return String(v||"data").normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu,"_").replace(/^_+|_+$/g,"");
}

function exportAssessmentExcel(){
  if(!selectedAssessment||!selectedContext||!roster.length){
    alert("Pilih asesmen terlebih dahulu.");
    return;
  }

  const school=(systemSettings?.school_name||"MA Nurul Islam").toUpperCase();
  const max=Number(selectedAssessment.max_score||100);
  const filled=roster.filter(r=>r.score!==null&&r.score!==undefined&&r.score!=="").length;
  const avg=filled
    ? roster.filter(r=>r.score!==null&&r.score!==undefined&&r.score!=="").reduce((n,r)=>n+Number(r.score||0),0)/filled
    : 0;

  const rowsHtml=roster.map((r,i)=>`
    <tr>
      <td>${r.roll_number??(i+1)}</td>
      <td>${esc(r.full_name||"")}</td>
      <td style="mso-number-format:'\\@'">${esc(r.nis||"")}</td>
      <td style="mso-number-format:'\\@'">${esc(r.nisn||"")}</td>
      <td>${esc(r.gender||"")}</td>
      <td>${r.score===null||r.score===undefined||r.score===""?"":Number(r.score)}</td>
      <td>${esc(r.note||"")}</td>
    </tr>`
  ).join("");

  const doc=`<!doctype html><html><head><meta charset="utf-8"></head><body><table>
    <tr><th colspan="7">${esc(school)}</th></tr>
    <tr><th colspan="7">REKAP NILAI ASESMEN</th></tr>
    <tr><td colspan="7">Kelas: ${esc(selectedContext.class_name||"-")}</td></tr>
    <tr><td colspan="7">Mata Pelajaran: ${esc(selectedContext.subject_name||"-")}</td></tr>
    <tr><td colspan="7">Asesmen: ${esc(selectedAssessment.title||"-")} (${esc(selectedAssessment.assessment_type||"-")})</td></tr>
    <tr><td colspan="7">Tanggal: ${esc(selectedAssessment.assessment_date||"-")} | Skor Maksimum: ${max} | Rata-rata: ${avg.toFixed(2)}</td></tr>
    <tr></tr>
    <tr><th>No</th><th>Nama Siswa</th><th>NIS</th><th>NISN</th><th>JK</th><th>Nilai</th><th>Catatan</th></tr>
    ${rowsHtml}
  </table></body></html>`;

  const url=URL.createObjectURL(new Blob(["\uFEFF",doc],{type:"application/vnd.ms-excel;charset=utf-8"}));
  const a=document.createElement("a");
  a.href=url;
  a.download=`Nilai_${safeFileName(selectedContext.class_name)}_${safeFileName(selectedContext.subject_name)}_${safeFileName(selectedAssessment.title)}.xls`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),500);
}

function printAssessmentGrades(){
  if(!selectedAssessment||!selectedContext||!roster.length){
    alert("Pilih asesmen terlebih dahulu.");
    return;
  }

  const popup=window.open("","_blank");
  if(!popup){
    alert("Popup diblokir browser. Izinkan popup untuk mencetak PDF.");
    return;
  }

  const school=(systemSettings?.school_name||"MA Nurul Islam").toUpperCase();
  const address=[
    systemSettings?.address,
    systemSettings?.village,
    systemSettings?.district,
    systemSettings?.regency,
    systemSettings?.province
  ].filter(Boolean).join(", ");
  const max=Number(selectedAssessment.max_score||100);
  const filledRows=roster.filter(r=>r.score!==null&&r.score!==undefined&&r.score!=="");
  const avg=filledRows.length?filledRows.reduce((n,r)=>n+Number(r.score||0),0)/filledRows.length:0;
  const logoUrl=new URL("logo.png",location.href).href;

  const body=roster.map((r,i)=>`
    <tr>
      <td>${r.roll_number??(i+1)}</td>
      <td class="name">${esc(r.full_name||"-")}</td>
      <td>${esc(r.nis||"-")}<br><small>NISN ${esc(r.nisn||"-")}</small></td>
      <td>${esc(r.gender||"-")}</td>
      <td class="score">${r.score===null||r.score===undefined||r.score===""?"-":fmtNum(r.score)}</td>
      <td class="note">${esc(r.note||"-")}</td>
    </tr>`
  ).join("");

  popup.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Nilai ${esc(selectedAssessment.title||"")}</title>
    <style>
      *{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#17251e;margin:0;padding:12mm}
      .head{display:grid;grid-template-columns:18mm 1fr 18mm;align-items:center;border-bottom:3px double #173f30;padding-bottom:4mm;margin-bottom:5mm}
      .head img{width:15mm;height:15mm;object-fit:contain}.school{text-align:center}.school h2{margin:0;font-size:15pt}.school p{margin:1mm 0 0;font-size:8pt;color:#566}
      h3{text-align:center;margin:0 0 4mm;font-size:12pt}.meta{display:grid;grid-template-columns:1fr 1fr;gap:2mm 8mm;margin-bottom:4mm;font-size:9pt}.meta b{display:inline-block;min-width:32mm}
      table{width:100%;border-collapse:collapse;font-size:8.5pt}th,td{border:1px solid #cdd8d2;padding:2.2mm;text-align:center}th{background:#f2f7f4}.name,.note{text-align:left}.score{font-weight:700}small{font-size:7pt;color:#677}
      .summary{margin-top:4mm;font-size:9pt}.sign{display:grid;grid-template-columns:1fr 1fr;gap:25mm;margin-top:12mm;text-align:center;font-size:9pt}.space{height:18mm}
      @page{size:A4 portrait;margin:10mm}@media print{body{padding:0}}
    </style></head><body>
      <div class="head"><img src="${logoUrl}" alt=""><div class="school"><h2>${esc(school)}</h2><p>${esc(address||"Karangcempaka, Bluto, Sumenep")}</p></div><div></div></div>
      <h3>DAFTAR NILAI ASESMEN</h3>
      <div class="meta">
        <div><b>Kelas</b>: ${esc(selectedContext.class_name||"-")}</div>
        <div><b>Mata Pelajaran</b>: ${esc(selectedContext.subject_name||"-")}</div>
        <div><b>Asesmen</b>: ${esc(selectedAssessment.title||"-")}</div>
        <div><b>Jenis</b>: ${esc(selectedAssessment.assessment_type||"-")}</div>
        <div><b>Tanggal</b>: ${esc(selectedAssessment.assessment_date||"-")}</div>
        <div><b>Skor Maksimum</b>: ${max}</div>
      </div>
      <table><thead><tr><th>No</th><th>Nama Siswa</th><th>NIS / NISN</th><th>JK</th><th>Nilai</th><th>Catatan</th></tr></thead><tbody>${body}</tbody></table>
      <div class="summary">Terisi: <b>${filledRows.length}/${roster.length}</b> · Rata-rata: <b>${avg.toFixed(2)}</b></div>
      <div class="sign"><div>Mengetahui,<br>Kepala Madrasah<div class="space"></div><b>${esc(systemSettings?.headmaster_name||"Kepala Madrasah")}</b></div><div>Guru Mata Pelajaran<div class="space"></div><b>${esc(profile?.full_name||"Guru")}</b></div></div>
      <script>window.onload=()=>setTimeout(()=>window.print(),250)<\/script>
    </body></html>`);
  popup.document.close();
}

function fillEmptyScores(){
  if(!selectedAssessment||!selectedContext?.can_manage)return;
  const val=$("bulkScore").value;
  if(val===""){alert("Masukkan nilai yang akan digunakan untuk mengisi sel kosong.");return}
  const n=Number(val),max=Number(selectedAssessment.max_score);
  if(n<0||n>max){alert(`Nilai harus antara 0 dan ${max}.`);return}
  roster.forEach(r=>{if(r.score===null||r.score===undefined||r.score==="")r.score=n});
  renderRoster();
}
function clearAllScores(){
  if(!selectedAssessment||!selectedContext?.can_manage)return;
  if(!confirm("Kosongkan seluruh nilai pada asesmen ini? Perubahan belum tersimpan sampai tombol Simpan Nilai ditekan."))return;
  roster.forEach(r=>r.score=null);
  renderRoster();
}

function openAssessmentModal(id=null){
  if(!selectedContext?.can_manage)return;
  const a=id?assessments.find(x=>x.id===id):null;
  $("assessmentForm").reset();$("assessmentId").value=a?.id||"";$("modalTitle").textContent=a?"Edit Asesmen":"Tambah Asesmen";
  $("assessmentTitle").value=a?.title||"";$("assessmentType").value=a?.assessment_type||"TUGAS";$("assessmentDate").value=a?.assessment_date||localISODate();$("maxScore").value=a?.max_score??100;$("weight").value=a?.weight??1;$("published").value=String(!!a?.is_published);$("formMessage").textContent="";$("assessmentModal").classList.remove("hidden");
}
function closeAssessmentModal(){$("assessmentModal").classList.add("hidden")}

async function saveAssessment(e){
  e.preventDefault();const btn=$("saveAssessmentBtn");btn.disabled=true;btn.textContent="Menyimpan...";$("formMessage").textContent="";
  try{
    const oldId=$("assessmentId").value||null;
    await api.db.rpc("save_grade_assessment",{p_id:oldId,p_class_id:selectedContext.class_id,p_subject_id:selectedContext.subject_id,p_title:$("assessmentTitle").value.trim(),p_type:$("assessmentType").value,p_date:$("assessmentDate").value||null,p_max_score:Number($("maxScore").value||100),p_weight:Number($("weight").value||1),p_published:$("published").value==="true"});
    closeAssessmentModal();await loadAssessments(oldId);
  }catch(err){$("formMessage").textContent="Gagal menyimpan: "+err.message}
  finally{btn.disabled=false;btn.textContent="Simpan"}
}

async function saveGrades(){
  if(!selectedAssessment||!selectedContext?.can_manage)return;
  const assessmentId=selectedAssessment.id;
  const invalid=roster.find(r=>r.score!==null&&(Number(r.score)<0||Number(r.score)>Number(selectedAssessment.max_score)));
  if(invalid){alert(`Nilai ${invalid.full_name} harus antara 0 dan ${selectedAssessment.max_score}.`);return}
  const btn=$("saveGradesBtn");btn.disabled=true;btn.textContent="Menyimpan...";
  try{
    const items=roster.map(r=>({enrollment_id:r.enrollment_id,score:r.score===null||r.score===""?null:Number(r.score),note:r.note||null}));
    const count=await api.db.rpc("save_assessment_grades",{p_assessment_id:assessmentId,p_items:items});
    await loadAssessments(assessmentId);
    $("saveInfo").innerHTML=`<i class="save-dot good"></i>${count} data nilai berhasil disimpan.`;
  }catch(err){alert("Gagal menyimpan nilai: "+err.message);updateSaveInfo()}
  finally{btn.disabled=!selectedContext?.can_manage;btn.textContent="Simpan Nilai"}
}

$("classFilter").addEventListener("change",()=>onClassChange());
$("subjectFilter").addEventListener("change",onSubjectChange);
$("assessmentSearch").addEventListener("input",renderAssessments);
$("assessmentTypeFilter").addEventListener("change",renderAssessments);
$("assessmentProgressFilter").addEventListener("change",renderAssessments);
$("addAssessmentBtn").addEventListener("click",()=>openAssessmentModal());
$("fillEmptyBtn").addEventListener("click",fillEmptyScores);
$("clearScoresBtn").addEventListener("click",clearAllScores);
$("closeModalBtn").addEventListener("click",closeAssessmentModal);
$("cancelBtn").addEventListener("click",closeAssessmentModal);
$("assessmentForm").addEventListener("submit",saveAssessment);
$("saveGradesBtn").addEventListener("click",saveGrades);
$("exportExcelBtn").addEventListener("click",exportAssessmentExcel);
$("exportRdmPreparationBtn").addEventListener("click",exportRdmPreparation);
$("printGradesBtn").addEventListener("click",printAssessmentGrades);
$("assessmentModal").addEventListener("click",e=>{if(e.target===$("assessmentModal"))closeAssessmentModal()});


/* Berkas persiapan data RDM — bukan koneksi otomatis atau template resmi RDM. */
function rdmSafeCSV(v){
 let t=String(v??"").replace(/[\r\n\x00-\x1f]+/g," ").trim();
 if(/^[=+@\-]/.test(t))t="'"+t;
 return '"'+t.replaceAll('"','""')+'"';
}
async function exportRdmPreparation(){
 const btn=$("exportRdmPreparationBtn");
 if(!selectedContext){alert("Pilih kelas dan mata pelajaran lebih dahulu.");return;}
 btn.disabled=true;btn.textContent="Menyiapkan...";
 try{
  // Re-fetch dari server agar nilai yang diekspor sudah tersimpan, bukan perubahan form yang belum disimpan.
  const rows=await api.db.rpc("get_grade_semester_recap",{
    p_class_id:selectedContext.class_id,p_subject_id:selectedContext.subject_id
  });
  if(!Array.isArray(rows)||!rows.length)throw Error("Data semester untuk kelas dan mata pelajaran ini tidak ditemukan.");
  const missingNISN=rows.filter(r=>!String(r.nisn||"").trim()).length;
  const incomplete=rows.filter(r=>!r.is_complete).length;
  if((missingNISN||incomplete)&&!confirm("Perhatian: "+incomplete+" siswa belum memiliki seluruh nilai, "+missingNISN+" siswa belum memiliki NISN. Ekspor tetap dilanjutkan untuk pemeriksaan operator RDM?"))return;
  // Kolom dinamis mempertahankan tiap asesmen sebagai sumber audit dan pemetaan ke kolom RDM.
  const assessmentMap=new Map();
  for(const row of rows){
   for(const item of (Array.isArray(row.assessment_scores)?row.assessment_scores:[])){
    if(item?.assessment_id&&!assessmentMap.has(item.assessment_id))
      assessmentMap.set(item.assessment_id,{title:item.title||"Asesmen",type:item.type||"",id:item.assessment_id});
   }
  }
  const assess=[...assessmentMap.values()];
  const header=["Kelas SIMANIS","Mata Pelajaran SIMANIS","No Urut","NISN (teks)","NIS","Nama Siswa","Nilai Akhir Tertimbang (0-100)","Status Kelengkapan","Asesmen Terisi","Jumlah Asesmen",...assess.map(a=>a.type+" - "+a.title+" (skala 100)")];
  const table=[header];
  for(const row of rows){
    const byId=new Map((Array.isArray(row.assessment_scores)?row.assessment_scores:[]).map(a=>[a.assessment_id,a]));
    table.push([
      selectedContext.class_name||"",selectedContext.subject_name||"",row.roll_number??"",
      row.nisn||"",row.nis||"",row.full_name||"",
      row.weighted_score??"",row.is_complete?"LENGKAP":"BELUM LENGKAP",
      row.filled_count??0,row.assessment_count??0,
      ...assess.map(a=>byId.get(a.id)?.normalized_score??"")
    ]);
  }
  // CSV tidak diunggah ke pihak luar; periksa pemetaan nilai akhir & bobot dengan operator RDM.
  const csv="\ufeff"+table.map(row=>row.map(rdmSafeCSV).join(",")).join("\r\n");
  const blob=new Blob([csv],{type:"text/csv;charset=utf-8"});
  const url=URL.createObjectURL(blob);
  const link=document.createElement("a");link.href=url;
  const safe=s=>String(s||"").replace(/[^a-z0-9-_]/gi,"_").slice(0,45);
  link.download="PERSIAPAN_RDM_"+safe(selectedContext.class_name)+"_"+safe(selectedContext.subject_name)+"_"+localISODate()+".csv";
  document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);
  $("rdmExportMessage").textContent="Ekspor disiapkan untuk "+rows.length+" siswa. Ini bukan format unggah resmi RDM dan belum mengirim data ke rdmma.nuriska.id. Gunakan bersama template resmi RDM agar NISN, nilai, dan kolom tidak tertukar.";
 }catch(err){
  $("rdmExportMessage").textContent="Ekspor data RDM gagal: "+(err?.message||err);
 }finally{btn.disabled=false;btn.textContent="Ekspor Data Persiapan RDM"}
}

(async function boot(){
  try{
    api=await window.simanisReady;
    const session=await api.auth.getSession();if(!session){location.replace("index.html");return}
    const user=await api.auth.getUser();if(!user){location.replace("index.html");return}
    profile=await loadProfile(user);
    applyTeacherUI();
    $("sideUserName").textContent=profile.full_name||user.email||"Pengguna";
    $("sideUserRole").textContent=formatRole(profile.role);
    $("headerUser").textContent=profile.full_name||user.email||"Pengguna";
    $("currentDate").textContent=localDateID();
    await Promise.all([loadMenu(),loadSystemSettings()]);
    await loadContext();
    $("logoutBtn").addEventListener("click",async()=>{await api.auth.signOut();location.replace("index.html")})
  }catch(err){
    console.error(err);
    alert("Modul Nilai gagal dimuat: "+(err.message||err))
  }finally{
    $("loading").classList.add("hidden")
  }
})();
const $ = id => document.getElementById(id);
let api, profile;
let classes = [];
let rows = [];
let selectedClass = null;
let personalSchedule = [];
let todayProgress = new Map();
let meetingProgress = new Map();
let availableMeetings = [], selectedMeeting = null;
let isTeacherMode = false;

let attendanceSavedCount=0,attendanceIsDraft=false,attendanceSaving=false,attendanceEditMode=false,attendanceDataMismatch=false;
window.SIMANIS_ABSENSI_BUILD="2026-12-05-v7";
let attendanceSavedBaseline=new Map();
let latestSavedAttendance=null;
async function refreshLatestSavedLink(){
  const btn=$("openLastSavedAttendanceBtn");
  if(!btn)return;
  btn.hidden=true;latestSavedAttendance=null;
  if(!selectedClass||!selectedMeeting||attendanceSavedCount>0)return;
  const classId=selectedClass.class_id,meetingId=selectedMeeting.schedule_id,date=$("attendanceDate").value;
  try{
    const result=await api.db.rpc("get_latest_student_meeting_attendance",{p_class_id:classId})||[];
    if(selectedClass?.class_id!==classId||selectedMeeting?.schedule_id!==meetingId||$("attendanceDate").value!==date||attendanceSavedCount>0)return;
    if(!Array.isArray(result)||!result.length)return;
    const item=result[0];
    latestSavedAttendance=item;
    btn.textContent="Buka absensi tersimpan: "+item.attendance_date+" · "+item.subject_name+" · Jam "+item.slot_code+" ("+item.marked_count+" siswa)";
    btn.hidden=false;
  }catch(err){console.warn("Tidak dapat menemukan absensi sebelumnya:",err)}
}
async function openLatestSavedAttendance(){
  const item=latestSavedAttendance;
  if(!item||!selectedClass)return;
  const classId=selectedClass.class_id;
  if(attendanceIsDraft&&!confirm("Ada perubahan yang belum disimpan. Buka data tersimpan dan batalkan perubahan?"))return;
  $("attendanceDate").value=item.attendance_date;
  try{localStorage.setItem("SIMANIS_LAST_TATAPMUKA_"+String(profile?.id||""),
    JSON.stringify({date:item.attendance_date,class_id:classId,schedule_id:item.schedule_id}));}
  catch(err){console.warn("Pilihan tanggal tidak bisa diingat:",err)}
  $("classFilter").value=classId;
  try{await refreshTodayProgress();await chooseClass(classId);renderTodayClasses();}
  catch(err){attendanceNotice("Gagal membuka absensi tersimpan: "+(err.message||err),"error")}
}

function attendanceRemembered(){
 try{
  const obj=JSON.parse(localStorage.getItem("SIMANIS_LAST_TATAPMUKA_"+String(profile?.id||""))||"null");
  if(obj&&obj.date===$("attendanceDate").value)return obj;
 }catch(e){console.warn("Preferensi sesi tidak dapat dibaca",e)}
 return null;
}
function attendanceRemember(){
 if(!profile?.id||!selectedClass)return;
 try{localStorage.setItem("SIMANIS_LAST_TATAPMUKA_"+String(profile.id),
 JSON.stringify({date:$("attendanceDate").value,class_id:selectedClass.class_id,schedule_id:selectedMeeting?.schedule_id||null}))}
 catch(e){console.warn("Preferensi sesi tidak tersimpan di perangkat",e)}
}
function attendanceNotice(message,kind="info"){
 const el=$("meetingSaveNotice");if(!el)return;
 el.hidden=false;el.className="meeting-save-notice "+kind;el.textContent=message;
}
function attendanceOptions(){
 $("meetingFilter").innerHTML='<option value="">Pilih tatap muka...</option>'+
 availableMeetings.map(m=>{
   const p=meetingProgress.get(m.schedule_id),done=Number(p?.marked_count||0),total=Number(p?.total_students||0);
   const label=done?(done>=total&&total?" ✓ TERSIMPAN "+done+"/"+total:" · TERSIMPAN "+done+"/"+total):" · BELUM DIISI";
   return '<option value="'+esc(m.schedule_id)+'">Jam '+esc(m.slot_code||m.sequence_no||"")+
     ' · '+esc(m.subject_name)+' · '+esc(m.teacher_name)+' ('+esc(String(m.start_time||"").slice(0,5))+
     '–'+esc(String(m.end_time||"").slice(0,5))+')'+esc(label)+'</option>';
 }).join("");
 $("meetingFilter").disabled=!availableMeetings.length;
 if(selectedMeeting?.schedule_id)$("meetingFilter").value=selectedMeeting.schedule_id;
}

function updateProgressForClass(classId,entries,date){
 if(!isTeacherMode||$("attendanceDate").value!==date)return;
 const group=scheduleGroups().find(g=>g.class_id===classId);
 if(!group)return;
 const ids=new Set(group.items.map(m=>m.id).filter(Boolean));
 const relevant=(Array.isArray(entries)?entries:[]).filter(r=>ids.has(r.schedule_id));
 if(relevant.length!==ids.size){
   todayProgress.set(classId,{total:0,marked:0,complete:false,error:true});
   return;
 }
 let total=0,marked=0;
 for(const p of relevant){
   meetingProgress.set(p.schedule_id,p);
   total+=Number(p.total_students||0);
   marked+=Number(p.marked_count||0);
 }
 todayProgress.set(classId,{total,marked,complete:total>0&&marked>=total,error:false});
}

async function attendanceRefreshMeetingProgress(){
 if(!selectedClass)return;
 const classId=selectedClass.class_id,date=$("attendanceDate").value;
 const result=await api.db.rpc("get_class_student_meeting_progress",{p_class_id:classId,p_date:date})||[];
 if(selectedClass?.class_id!==classId||$("attendanceDate").value!==date)return;
 for(const m of availableMeetings)meetingProgress.delete(m.schedule_id);
 for(const p of result)meetingProgress.set(p.schedule_id,p);
 updateProgressForClass(classId,result,date);
 attendanceOptions();
 renderTodayClasses();
}


function esc(s){return String(s??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;")}
function formatRole(r){return (r||"-").replaceAll("_"," ")}
function localDateID(){return new Intl.DateTimeFormat("id-ID",{timeZone:"Asia/Jakarta",weekday:"long",day:"numeric",month:"long",year:"numeric"}).format(new Date())}
function localISODate(){const p=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());const o={};p.forEach(x=>o[x.type]=x.value);return `${o.year}-${o.month}-${o.day}`}
function dayNameFromISO(iso){if(!iso)return"";const d=new Date(`${iso}T12:00:00+07:00`);const day=new Intl.DateTimeFormat("id-ID",{timeZone:"Asia/Jakarta",weekday:"long"}).format(d).toUpperCase();return day==="MINGGU"?"AHAD":day}
function nowMinutes(){const p=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Jakarta",hour:"2-digit",minute:"2-digit",hour12:false}).formatToParts(new Date());return Number(p.find(x=>x.type==="hour")?.value||0)*60+Number(p.find(x=>x.type==="minute")?.value||0)}
function timeMinutes(v){if(!v)return-1;const [h,m]=String(v).slice(0,5).split(":").map(Number);return h*60+m}
function routeFor(code){return {DASHBOARD:"dashboard.html",ADMINISTRASI_KEPALA:"administrasi.html",DATA_SISWA:"siswa.html",DATA_GURU:"guru.html",KELAS:"kelas.html",MATA_PELAJARAN:"mapel.html",JADWAL:"jadwal.html",ABSENSI_GURU:"absensi-guru.html",ABSENSI_SISWA:"absensi-siswa.html",NILAI:"nilai.html",PRESTASI:"prestasi.html",BERITA:"berita.html",PENGUMUMAN:"pengumuman.html",AGENDA:"agenda.html",KEUANGAN:"keuangan.html",PORTAL_WALI:"wali-admin.html",PENGATURAN:"pengaturan.html",PKM_KURIKULUM:"unit-kerja.html?unit=PKM_KURIKULUM",PKM_KESISWAAN:"unit-kerja.html?unit=PKM_KESISWAAN",PKM_BENDAHARA_SARPRAS:"unit-kerja.html?unit=PKM_BENDAHARA_SARPRAS",PKM_HUMASY:"unit-kerja.html?unit=PKM_HUMASY",KEPALA_TU:"unit-kerja.html?unit=KEPALA_TU",KALAB_IPA:"unit-kerja.html?unit=KALAB_IPA",KALAB_BISNIS:"unit-kerja.html?unit=KALAB_BISNIS"}[code]||"#"}
function statusLabel(s){return {BELUM_DIABSEN:"Belum Diabsen",HADIR:"Hadir",TERLAMBAT:"Terlambat",IZIN:"Izin",SAKIT:"Sakit",ALFA:"Alfa"}[s]||s}
function statusOptions(current){return ["BELUM_DIABSEN","HADIR","TERLAMBAT","IZIN","SAKIT","ALFA"].map(s=>`<option value="${s}" ${s===current?"selected":""}>${statusLabel(s)}</option>`).join("")}

async function loadProfile(user){const r=await api.db.select("profiles",`select=id,full_name,role,is_active,teacher_id&id=eq.${encodeURIComponent(user.id)}&limit=1`);if(!r?.[0])throw new Error("Profil pengguna tidak ditemukan.");if(!r[0].is_active)throw new Error("Akun SIMANIS tidak aktif.");return r[0]}
async function loadMenu(){const m=await api.db.rpc("get_my_modules",{});$("sidebarMenu").innerHTML=(m||[]).map(x=>`<a href="${routeFor(x.code)}" class="nav-item ${x.code==="ABSENSI_SISWA"?"active":""}"><span class="nav-dot"></span><span>${esc(x.name)}</span></a>`).join("");document.querySelectorAll('.nav-item[href="#"]').forEach(a=>a.addEventListener("click",e=>{e.preventDefault();alert(`Modul "${a.textContent.trim()}" akan diaktifkan bertahap.`)}))}

function applyTeacherUI(){
  isTeacherMode=["GURU","WALI_KELAS"].includes(String(profile.role||"").toUpperCase());
  if(!isTeacherMode)return;
  $("pageTitle").textContent="Absensi Kelas Saya";
  $("pageSubtitle").textContent="Isi kehadiran siswa dari kelas yang Anda ajar atau walikan.";
  $("topbarSubtitle").textContent="Sistem Informasi MA Nurul Islam · Absensi Kelas Saya";
  $("todayTeacherPanel").classList.add("show");
  $("teacherHint").classList.add("show");
}

async function loadPersonalSchedule(){
  if(!isTeacherMode){personalSchedule=[];return}
  try{personalSchedule=await api.db.rpc("get_my_scoped_schedule",{})||[]}
  catch(err){console.warn("Jadwal personal tidak tersedia:",err);personalSchedule=[]}
}

function scheduleForDate(){
  const day=dayNameFromISO($("attendanceDate").value);
  return personalSchedule.filter(x=>x.day_of_week===day);
}
function scheduleGroups(){
  const map=new Map();
  scheduleForDate().forEach(x=>{
    if(!map.has(x.class_id))map.set(x.class_id,{class_id:x.class_id,class_name:x.class_name,items:[]});
    map.get(x.class_id).items.push(x);
  });
  return [...map.values()].map(g=>({...g,items:g.items.sort((a,b)=>Number(a.sequence_no||0)-Number(b.sequence_no||0))}));
}
function classMomentState(group){
  if($("attendanceDate").value!==localISODate())return"";
  const now=nowMinutes();
  const current=group.items.find(x=>now>=timeMinutes(x.start_time)&&now<=timeMinutes(x.end_time));
  if(current)return"current-class";
  const upcoming=scheduleForDate().filter(x=>timeMinutes(x.start_time)>now).sort((a,b)=>timeMinutes(a.start_time)-timeMinutes(b.start_time));
  if(upcoming[0]&&upcoming[0].class_id===group.class_id)return"next-class";
  return"";
}


async function refreshTodayProgress(){
 if(!isTeacherMode||!api)return;
 const date=$("attendanceDate").value,groups=scheduleGroups();
 if(!groups.length){todayProgress=new Map();meetingProgress=new Map();return}
 // Use the SAME database progress endpoint used by the meeting selector.
 // Old cards used a separate source and could stay 0 even after successful saves.
 const outcomes=await Promise.allSettled(groups.map(g=>
   api.db.rpc("get_class_student_meeting_progress",{p_class_id:g.class_id,p_date:date})
 ));
 if($("attendanceDate").value!==date)return;
 const nextToday=new Map(),nextMeetings=new Map();
 groups.forEach((g,i)=>{
   const outcome=outcomes[i];
   if(outcome.status!=="fulfilled"||!Array.isArray(outcome.value)){
     nextToday.set(g.class_id,{total:0,marked:0,complete:false,error:true});
     console.warn("Progres absensi kelas tidak terbaca:",g.class_name,
       outcome.status==="rejected"?outcome.reason:"Respons bukan daftar");
     return;
   }
   const ids=new Set(g.items.map(m=>m.id).filter(Boolean));
   const relevant=outcome.value.filter(m=>ids.has(m.schedule_id));
   if(relevant.length!==ids.size){
     nextToday.set(g.class_id,{total:0,marked:0,complete:false,error:true});
     console.warn("Jadwal dan data progres tidak cocok:",g.class_name);
     return;
   }
   let total=0,marked=0;
   for(const m of relevant){
     nextMeetings.set(m.schedule_id,m);
     total+=Number(m.total_students||0);
     marked+=Number(m.marked_count||0);
   }
   nextToday.set(g.class_id,{total,marked,complete:total>0&&marked>=total,error:false});
 });
 todayProgress=nextToday;
 meetingProgress=nextMeetings;
}

function renderTodayClasses(){
  if(!isTeacherMode)return;
  const groups=scheduleGroups();
  const day=dayNameFromISO($("attendanceDate").value);
  $("todayTeacherBadge").textContent=$("attendanceDate").value===localISODate()?"HARI INI":day||"JADWAL";
  if(!groups.length){
    $("todayTeacherText").textContent=`Tidak ada jadwal mengajar pada ${day||"tanggal ini"}. Anda tetap dapat memilih kelas lain yang menjadi hak akses Anda.`;
    $("todayClassList").innerHTML='<div style="font-size:9px;opacity:.85">Tidak ada kelas terjadwal.</div>';
    return;
  }
  const unknown=groups.filter(g=>!todayProgress.has(g.class_id)||todayProgress.get(g.class_id)?.error).length;
  const unfinished=groups.filter(g=>todayProgress.has(g.class_id)&&!todayProgress.get(g.class_id)?.error&&!todayProgress.get(g.class_id)?.complete).length;
  $("todayTeacherText").textContent=`${groups.length} kelas terjadwal · ${unfinished} kelas belum lengkap`+
    (unknown?" · "+unknown+" progres belum terbaca":"")+".";

  $("todayClassList").innerHTML=groups.map(g=>{
    const p=todayProgress.get(g.class_id);
    const ready=!!p&&!p.error;
    const pct=ready&&p.total?Math.round(p.marked/p.total*100):0;
    const times=g.items.map(x=>`${x.slot_code||x.sequence_no||""} ${String(x.start_time||"").slice(0,5)}–${String(x.end_time||"").slice(0,5)}`).join(" · ");
    const mapel=[...new Set(g.items.map(x=>x.subject_name).filter(Boolean))].join(", ");
    const active=selectedClass?.class_id===g.class_id?"active":"";
    const moment=classMomentState(g);
    return `<button type="button" class="today-class ${active} ${ready&&p.complete?"done":""} ${moment}" data-today-class="${g.class_id}">
      <b>${esc(g.class_name)}</b>
      <small>${esc(mapel||"Mata pelajaran")} · ${esc(times)}</small>
      <div class="progress"><i style="width:${pct}%"></i></div>
      <div class="foot"><span>${ready?p.marked+"/"+p.total:"—"} tercatat</span><span>${!ready?"BELUM TERBACA":p.complete?"SELESAI":moment==="current-class"?"SEDANG MENGAJAR":moment==="next-class"?"BERIKUTNYA":"PERLU DIISI"}</span></div>
    </button>`
  }).join("");
  document.querySelectorAll("[data-today-class]").forEach(b=>b.onclick=()=>{
    $("classFilter").value=b.dataset.todayClass;
    chooseClass(b.dataset.todayClass);
  });
}

async function loadClasses(){
  classes=await api.db.rpc("get_my_attendance_classes",{})||[];
  adminRecapUpdateLinks();
  $("classFilter").innerHTML='<option value="">Pilih Kelas...</option>'+classes.map(c=>`<option value="${c.class_id}">${esc(c.class_name)} · ${c.student_count} siswa${c.can_manage?"":" · lihat saja"}</option>`).join("");
  await refreshTodayProgress();

  let initialId="";
  if(isTeacherMode){
    const groups=scheduleGroups();
    const unfinished=groups.find(g=>!todayProgress.get(g.class_id)?.complete&&classes.some(c=>c.class_id===g.class_id&&c.can_manage));
    const firstToday=groups.find(g=>classes.some(c=>c.class_id===g.class_id));
    initialId=unfinished?.class_id||firstToday?.class_id||classes[0]?.class_id||"";
  }else{
    initialId=classes[0]?.class_id||"";
  }

  const remembered=attendanceRemembered();
  if(remembered?.class_id&&classes.some(c=>c.class_id===remembered.class_id))
    initialId=remembered.class_id;
  if(initialId){
    $("classFilter").value=initialId;
    await chooseClass(initialId);
  }else{
    selectedClass=null;rows=[];renderAll();
    $("classInfo").innerHTML='<div><strong>Tidak ada kelas yang dapat diakses.</strong><br><span>Hubungi administrator jika akun seharusnya memiliki akses.</span></div>';
  }
  renderTodayClasses();
}


async function chooseClass(id){
  selectedClass=classes.find(c=>c.class_id===id)||null;
  adminRecapUpdateLinks();
  if(!selectedClass){
    availableMeetings=[];selectedMeeting=null;rows=[];
    $("meetingFilter").innerHTML='<option value="">Pilih tatap muka...</option>';
    renderAll();renderTodayClasses();return;
  }
  meetingReportInvalidate();
  await loadMeetings();
  renderTodayClasses();
}

async function loadMeetings(){
  availableMeetings=[];selectedMeeting=null;rows=[];attendanceSavedCount=0;attendanceIsDraft=false;attendanceEditMode=false;attendanceDataMismatch=false;
  $("meetingFilter").disabled=true;
  $("meetingFilter").innerHTML='<option value="">Memuat tatap muka...</option>';
  const date=$("attendanceDate").value,classId=selectedClass?.class_id;
  if(!classId)return;
  try{
    const result=await api.db.rpc("get_student_meetings_for_class",{p_class_id:classId,p_date:date});
    if(selectedClass?.class_id!==classId||$("attendanceDate").value!==date)return;
    availableMeetings=Array.isArray(result)?result:[];
    try{await attendanceRefreshMeetingProgress()}catch(err){
      console.warn("Status tersimpan gagal dimuat",err);attendanceOptions();
    }
    const remembered=attendanceRemembered();
    const prior=availableMeetings.find(m=>m.schedule_id===remembered?.schedule_id&&remembered.class_id===classId);
    const latestSaved=[...availableMeetings]
       .filter(m=>Number(meetingProgress.get(m.schedule_id)?.marked_count||0)>0)
       .sort((a,b)=>new Date(meetingProgress.get(b.schedule_id)?.last_saved_at||0)-
         new Date(meetingProgress.get(a.schedule_id)?.last_saved_at||0))[0];
    selectedMeeting=prior||latestSaved||availableMeetings[0]||null;
    attendanceOptions();
    attendanceRemember();
    await loadAttendance();
  }catch(err){
    if(selectedClass?.class_id!==classId||$("attendanceDate").value!==date)return;
    $("meetingFilter").innerHTML='<option value="">Gagal memuat jadwal</option>';
    rows=[];renderAll();
    attendanceNotice("Gagal memuat tatap muka: "+(err.message||err),"error");
  }
}
async function loadAttendance(){
  rows=[];
  if(!selectedClass||!selectedMeeting){
    attendanceSavedCount=0;attendanceIsDraft=false;attendanceDataMismatch=false;renderAll();
    setSaveMessage("Tidak ada tatap muka untuk kelas dan tanggal ini.","warn");
    attendanceNotice("Pilih kelas, tanggal, dan jam tatap muka sesuai jadwal.","info");
    return;
  }
  const scheduleId=selectedMeeting.schedule_id,date=$("attendanceDate").value;
  setSaveMessage("Memeriksa catatan tersimpan di database...","warn");
  const data=await api.db.rpc("get_student_meeting_roster_v2",{p_schedule_id:scheduleId,p_date:date})||[];
  if(selectedMeeting?.schedule_id!==scheduleId||$("attendanceDate").value!==date)return;
  if(!Array.isArray(data))throw Error("Respons absensi bukan daftar siswa.");
  rows=data;
  attendanceSavedCount=rows.filter(r=>r.attendance_status!=="BELUM_DIABSEN").length;
  const serverMarked=Number(meetingProgress.get(scheduleId)?.marked_count||0);
  attendanceDataMismatch=serverMarked>0&&attendanceSavedCount===0;
  if(attendanceDataMismatch){
    attendanceNotice("DATA TIDAK SINKRON: server mencatat "+serverMarked+
      " siswa pada jam ini, tetapi daftar siswa belum menampilkan statusnya. Penyimpanan dinonaktifkan agar data lama aman. Silakan tekan Muat Ulang Data.","error");
  }
  attendanceSavedBaseline=new Map(rows.map(r=>[r.enrollment_id,JSON.stringify([r.attendance_status||"",r.arrival_time||"",Number(r.late_minutes||0),r.note||""])]));
  attendanceIsDraft=false;attendanceEditMode=false;
  renderAll();
  const label=selectedMeeting.subject_name+" · Jam "+(selectedMeeting.slot_code||selectedMeeting.sequence_no);
  if(!attendanceDataMismatch)attendanceNotice(attendanceSavedCount?
    "✓ DATA TERSIMPAN: "+attendanceSavedCount+"/"+rows.length+" siswa pada "+label+
    ". Absensi jam pelajaran lain disimpan terpisah.":
    "Belum ada absensi tersimpan pada "+label+". Pilih jam lain untuk melihat data yang sudah dicatat.",
    attendanceSavedCount?"success":"info");
  void refreshLatestSavedLink();
}
// Pengurutan nama A–Z menggunakan aturan bahasa Indonesia.
const studentAttendanceCollator=new Intl.Collator("id-ID",{sensitivity:"base",numeric:true,ignorePunctuation:true});
function sortStudentAttendanceByName(items){
 return [...items].sort((a,b)=>{
   const byName=studentAttendanceCollator.compare(String(a.full_name||"").trim(),String(b.full_name||"").trim());
   if(byName)return byName;
   const byRoll=Number(a.roll_number??Number.MAX_SAFE_INTEGER)-Number(b.roll_number??Number.MAX_SAFE_INTEGER);
   if(byRoll)return byRoll;
   const byNis=studentAttendanceCollator.compare(String(a.nis||""),String(b.nis||""));
   return byNis||studentAttendanceCollator.compare(String(a.enrollment_id||""),String(b.enrollment_id||""));
 });
}
function filteredRows(){
 const q=$("searchInput").value.trim().toLowerCase(),st=$("statusFilter").value;
 const result=rows.filter(r=>{
   const hay=`${r.full_name||""} ${r.nis||""} ${r.nisn||""}`.toLowerCase();
   return (!q||hay.includes(q))&&(!st||r.attendance_status===st);
 });
 return sortStudentAttendanceByName(result);
}
function renderStats(){const total=rows.length;const present=rows.filter(r=>["HADIR","TERLAMBAT"].includes(r.attendance_status)).length;const excused=rows.filter(r=>["IZIN","SAKIT"].includes(r.attendance_status)).length;const missing=rows.filter(r=>["ALFA","BELUM_DIABSEN"].includes(r.attendance_status)).length;$("statTotal").textContent=total;$("statPresent").textContent=present;$("statExcused").textContent=excused;$("statMissing").textContent=missing}
function classScheduleText(classId){
  const day=dayNameFromISO($("attendanceDate").value);
  const items=personalSchedule.filter(x=>x.class_id===classId&&x.day_of_week===day).sort((a,b)=>Number(a.sequence_no||0)-Number(b.sequence_no||0));
  if(!items.length)return"";
  return items.map(x=>`${x.subject_name||"Mapel"} · ${x.slot_code||""} ${String(x.start_time||"").slice(0,5)}–${String(x.end_time||"").slice(0,5)}`).join(" | ");
}

function renderClassInfo(){
  if(!selectedClass){
    $("classInfo").innerHTML='<div><strong>Pilih kelas untuk mulai absensi</strong><br><span>Setiap pertemuan dicatat terpisah.</span></div>';
    return;
  }
  const sched=selectedMeeting
    ? selectedMeeting.subject_name+" · Jam "+(selectedMeeting.slot_code||selectedMeeting.sequence_no)+
      " ("+String(selectedMeeting.start_time||"").slice(0,5)+"–"+String(selectedMeeting.end_time||"").slice(0,5)+")"
    : "Tidak ada tatap muka terjadwal untuk tanggal ini";
  $("classInfo").innerHTML='<div><strong>'+esc(selectedClass.class_name)+
    ' — '+esc(sched)+'</strong><br><span>Guru: '+esc(selectedMeeting?.teacher_name||"-")+
    ' · Wali kelas: '+esc(selectedClass.homeroom_teacher||"-")+
    ' · 1 Alfa = 1 tatap muka. Data harian lama tetap terpisah.</span></div><span>'+esc($("attendanceDate").value)+'</span>';
}

function canEditMeeting(){return !!selectedClass?.can_manage&&!!selectedMeeting&&!attendanceSaving&&!attendanceDataMismatch&&(!attendanceSavedCount||attendanceEditMode)}
function rowControls(r){const disabled=canEditMeeting()?"":"disabled";const status=r.attendance_status||"BELUM_DIABSEN";return `<select data-field="status" data-id="${r.enrollment_id}" ${disabled}>${statusOptions(status)}</select>`}
function renderTable(){
  const data=filteredRows();
  if(!data.length){$("attendanceBody").innerHTML='<tr><td colspan="7"><div class="empty-state">Tidak ada siswa yang cocok.</div></td></tr>';$("attendanceCards").innerHTML='<div class="empty-state">Tidak ada siswa yang cocok.</div>';return}
  const disabled=canEditMeeting()?"":"disabled";
  $("attendanceBody").innerHTML=data.map((r,i)=>`<tr><td>${r.roll_number??"-"}</td><td><div class="student-name">${esc(r.full_name)}</div><div class="student-sub">NIS ${esc(r.nis||"-")} · NISN ${esc(r.nisn||"-")}</div></td><td>${esc(r.gender||"-")}</td><td>${rowControls(r)}<div style="margin-top:4px"><span class="st-badge st-${r.attendance_status}">${statusLabel(r.attendance_status)}</span></div></td><td><input data-field="arrival" data-id="${r.enrollment_id}" type="time" value="${esc(r.arrival_time||"")}" ${disabled}></td><td><input data-field="late" data-id="${r.enrollment_id}" type="number" min="0" value="${Number(r.late_minutes||0)}" style="width:70px" ${disabled}></td><td><input data-field="note" data-id="${r.enrollment_id}" type="text" value="${esc(r.note||"")}" placeholder="Catatan" ${disabled}></td></tr>`).join("");
  $("attendanceCards").innerHTML=data.map((r,i)=>`<article class="student-att-card"><div class="top"><div><h4>${esc(r.full_name)}</h4><p>No. ${r.roll_number??"-"} · NIS ${esc(r.nis||"-")}</p></div><span class="st-badge st-${r.attendance_status}">${statusLabel(r.attendance_status)}</span></div><div class="fields"><label><span>Status</span>${rowControls(r)}</label><label><span>Jam Datang</span><input data-field="arrival" data-id="${r.enrollment_id}" type="time" value="${esc(r.arrival_time||"")}" ${disabled}></label><label><span>Terlambat (menit)</span><input data-field="late" data-id="${r.enrollment_id}" type="number" min="0" value="${Number(r.late_minutes||0)}" ${disabled}></label><label class="full"><span>Catatan</span><input data-field="note" data-id="${r.enrollment_id}" type="text" value="${esc(r.note||"")}" ${disabled}></label></div></article>`).join("");
  bindRowInputs()
}
function bindRowInputs(){
  document.querySelectorAll("[data-field]").forEach(el=>{
    const evt=el.tagName==="SELECT"?"change":"input";
    el.addEventListener(evt,()=>{
      const r=rows.find(x=>x.enrollment_id===el.dataset.id);if(!r)return;
      if(!canEditMeeting())return;
      const f=el.dataset.field;
      attendanceIsDraft=true;
      attendanceNotice("Perubahan pada formulir ini BELUM DISIMPAN. Tekan Simpan Absensi.","warn");
      if(f==="status"){
        r.attendance_status=el.value;
        if(!["HADIR","TERLAMBAT"].includes(el.value))r.arrival_time=null;
        if(el.value!=="TERLAMBAT")r.late_minutes=0;
        renderStats();renderTable()
      }else if(f==="arrival")r.arrival_time=el.value||null;
      else if(f==="late")r.late_minutes=Math.max(0,Number(el.value||0));
      else if(f==="note")r.note=el.value||null;
      updateSaveInfo()
    })
  })
}
function setSaveMessage(text,state=""){const outer=$("saveInfo"),dot=$("saveDot");const span=outer.querySelector("span");if(span)span.textContent=text;dot.className="save-dot"+(state?" "+state:"")}
function updateSaveInfo(){
  const editBtn=$("editAttendanceBtn"),saveBtn=$("saveBtn"),context=$("attendanceContextLabel");
  const valid=!!selectedClass&&!!selectedMeeting;
  const allowed=valid&&!!selectedClass.can_manage;
  if(context)context.textContent=valid?"Tanggal "+$("attendanceDate").value+" · "+selectedClass.class_name+" · "+selectedMeeting.subject_name+" · Jam "+(selectedMeeting.slot_code||selectedMeeting.sequence_no):"Pilih tanggal, kelas dan jam tatap muka."; 
  if(editBtn){editBtn.hidden=false;editBtn.disabled=!allowed||attendanceSaving||attendanceDataMismatch;editBtn.textContent=attendanceEditMode?"Batalkan Edit":"Edit Absensi";}
  if(!valid){setSaveMessage("Pilih kelas dan tatap muka terlebih dahulu.","warn");saveBtn.disabled=true;["markAllPresent","markEmptyPresent","markEmptyAbsent"].forEach(id=>$(id).disabled=true);return;}
  const marked=rows.filter(r=>r.attendance_status!=="BELUM_DIABSEN").length;
  const viewing=attendanceSavedCount>0&&!attendanceEditMode;
  setSaveMessage(attendanceDataMismatch?"Perbedaan data terdeteksi. Klik Muat Ulang Data sebelum mengubah absensi.":attendanceIsDraft?selectedClass.class_name+" · "+marked+"/"+rows.length+" belum disimpan":selectedClass.class_name+" · "+attendanceSavedCount+"/"+rows.length+" tercatat di database"+(viewing?" · Tekan Edit Absensi untuk koreksi":""),attendanceDataMismatch||attendanceIsDraft?"warn":attendanceSavedCount?"good":"warn");
  const disabled=!canEditMeeting();
  saveBtn.disabled=disabled;saveBtn.textContent=attendanceSavedCount>0?"Simpan Perubahan":"Simpan Absensi";
  ["markAllPresent","markEmptyPresent","markEmptyAbsent"].forEach(id=>$(id).disabled=disabled||attendanceSavedCount>0);
}
async function toggleEditAttendance(){
  if(!selectedClass?.can_manage||!selectedMeeting||attendanceSaving)return;
  if(attendanceEditMode){
    if(attendanceIsDraft&&!confirm("Batalkan perubahan yang belum disimpan dan muat ulang data asli dari Supabase?"))return;
    try{await loadAttendance()}catch(err){attendanceNotice("Gagal membatalkan edit: "+(err.message||err),"error")}
    return;
  }
  attendanceEditMode=true;
  attendanceNotice("MODE EDIT AKTIF. Tanggal "+$("attendanceDate").value+" · "+selectedClass.class_name+" · "+selectedMeeting.subject_name+" · Jam "+(selectedMeeting.slot_code||selectedMeeting.sequence_no)+". Koreksi status siswa lalu tekan Simpan Perubahan.","warn");
  renderAll();
}
function renderAll(){renderStats();renderClassInfo();renderTable();updateSaveInfo()}

function markRows(mode){
  if(!canEditMeeting()||attendanceSavedCount>0)return;
  attendanceIsDraft=true;
  attendanceNotice("Perubahan belum disimpan. Tekan tombol Simpan Absensi.","warn");
  rows.forEach(r=>{
    if(mode==="ALL_PRESENT"||r.attendance_status==="BELUM_DIABSEN"){
      r.attendance_status=mode==="EMPTY_ABSENT"?"ALFA":"HADIR";
      r.late_minutes=0;
      if(r.attendance_status!=="HADIR")r.arrival_time=null
    }
  });
  renderAll()
}



async function saveAttendance(){
  if(!canEditMeeting())return;
  const items=rows.filter(r=>r.attendance_status!=="BELUM_DIABSEN")
    .filter(r=>attendanceSavedCount===0||attendanceSavedBaseline.get(r.enrollment_id)!==JSON.stringify([r.attendance_status||"",r.arrival_time||"",Number(r.late_minutes||0),r.note||""]))
    .map(r=>({
    enrollment_id:r.enrollment_id,status:r.attendance_status,arrival_time:r.arrival_time||null,
    late_minutes:Number(r.late_minutes||0),note:r.note||null
  }));
  if(!items.length){attendanceNotice(attendanceSavedCount>0?"Tidak ada perubahan status siswa untuk disimpan.":"Belum ada status absensi untuk disimpan.","info");return}
  const meeting=selectedMeeting,date=$("attendanceDate").value;
  attendanceSaving=true;const btn=$("saveBtn");btn.disabled=true;btn.textContent="Menyimpan...";
  attendanceNotice("Menyimpan "+items.length+" data ke Supabase...","info");
  let count;
  try{
    count=Number(await api.db.rpc("save_student_meeting_attendance",{
      p_schedule_id:meeting.schedule_id,p_date:date,p_items:items
    }));
    if(!Number.isInteger(count)||count!==items.length)
      throw Error("Jumlah yang disimpan server tidak sesuai permintaan.");
  }catch(err){
    attendanceNotice("PENYIMPANAN GAGAL: "+(err.message||err),"error");
    alert("Gagal menyimpan absensi: "+(err.message||err));
    return;
  }finally{
    attendanceSaving=false;btn.textContent="Simpan Absensi";updateSaveInfo();
  }
  // Simpan berhasil di server. Pemeriksaan tampilan tidak boleh dilaporkan sebagai gagal menyimpan.
  try{
    const verified=await api.db.rpc("get_student_meeting_roster_v2",{
      p_schedule_id:meeting.schedule_id,p_date:date
    })||[];
    const byId=new Map(verified.map(r=>[r.enrollment_id,r]));
    const unmatched=items.filter(x=>byId.get(x.enrollment_id)?.attendance_status!==x.status);
    if(unmatched.length)throw Error(unmatched.length+" data belum cocok saat pemeriksaan ulang");
    if(selectedMeeting?.schedule_id===meeting.schedule_id&&$("attendanceDate").value===date){
      rows=verified;
      attendanceSavedCount=verified.filter(r=>r.attendance_status!=="BELUM_DIABSEN").length;
      attendanceSavedBaseline=new Map(verified.map(r=>[r.enrollment_id,JSON.stringify([r.attendance_status||"",r.arrival_time||"",Number(r.late_minutes||0),r.note||""])]));
      attendanceIsDraft=false;attendanceEditMode=false;
      renderAll();
    }
    attendanceNotice("✓ BERHASIL DISIMPAN DAN DIVERIFIKASI: "+count+" siswa · "+
      meeting.subject_name+" · Jam "+(meeting.slot_code||meeting.sequence_no)+
      " · "+date+". Pilih jam yang sama untuk melihat data kembali.","success");
  }catch(err){
    attendanceNotice("✓ Server telah menerima "+count+" catatan, tetapi pemeriksaan ulang belum berhasil: "+
      (err.message||err)+". Tekan Muat Ulang pada jam yang sama.","warn");
  }
  try{
    await refreshTodayProgress();
    await attendanceRefreshMeetingProgress();
    renderTodayClasses();meetingReportInvalidate();
  }catch(err){console.warn("Progres tatap muka gagal diperbarui:",err)}
  if(String(profile?.role).toUpperCase()==="SUPER_ADMIN")void refreshAdminTeacherMonitor();
  attendanceRemember();
}

/* Rekap Alfa berdasarkan tatap muka: 1 baris absensi per sesi jadwal, bukan per hari. */
let meetingReportRows=[],meetingReportKey="",meetingReportLoading=false;
function meetingReportCsvCell(value){
 let raw=String(value??"").replace(/[\r\n\u0000-\u001f]+/g," ").trim();
 if(/^[=+\-@]/.test(raw))raw="'"+raw;
 return '"'+raw.replaceAll('"','""')+'"';
}
function meetingReportKeyNow(){
 return [selectedClass?.class_id||"",$("meetingReportStart").value,$("meetingReportEnd").value,
  $("meetingReportScope").value==="SUBJECT"?(selectedMeeting?.subject_id||""):"ALL"].join("|");
}
function meetingReportInvalidate(){
 meetingReportRows=[];meetingReportKey="";
 $("meetingReportDownload").disabled=true;
 $("meetingReportRows").innerHTML='<tr><td colspan="9">Tampilkan ulang rekap kelas dan periode yang dipilih.</td></tr>';
}
function meetingReportFormatDate(date){
 return new Intl.DateTimeFormat("id-ID",{day:"numeric",month:"long",year:"numeric",timeZone:"UTC"}).format(new Date(date+"T12:00:00Z"));
}
async function meetingReportLoad(){
 if(meetingReportLoading)return;
 if(!selectedClass){$("meetingReportCaption").textContent="Pilih kelas terlebih dahulu.";return}
 const start=$("meetingReportStart").value,end=$("meetingReportEnd").value;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(start)||!/^\d{4}-\d{2}-\d{2}$/.test(end)||end<start){
  $("meetingReportCaption").textContent="Tanggal rekap tidak valid.";return;
 }
 const subject=$("meetingReportScope").value==="SUBJECT"?selectedMeeting?.subject_id||null:null;
 if($("meetingReportScope").value==="SUBJECT"&&!subject){
  $("meetingReportCaption").textContent="Pilih tatap muka terlebih dahulu untuk memfilter mata pelajaran.";return;
 }
 const className=selectedClass.class_name,subjectName=subject?selectedMeeting.subject_name:"Semua mata pelajaran";
 const key=meetingReportKeyNow();
 meetingReportLoading=true;meetingReportInvalidate();
 const btn=$("meetingReportLoad");btn.disabled=true;btn.textContent="Menghitung...";
 $("meetingReportCaption").textContent="Menghitung catatan tatap muka yang tersimpan...";
 try{
  const result=await api.db.rpc("get_student_meeting_summary",{
   p_class_id:selectedClass.class_id,p_start:start,p_end:end,p_subject_id:subject
  });
  if(!Array.isArray(result))throw Error("Format data rekap tidak sesuai.");
  if(meetingReportKeyNow()!==key)return;
  meetingReportRows=result;meetingReportKey=key;
  $("meetingReportRows").innerHTML=result.map((r,i)=>'<tr><td>'+esc(r.roll_number??i+1)+'</td><td><strong>'+
   esc(r.full_name)+'</strong><div class="student-sub">NIS '+esc(r.nis||"-")+' · NISN '+esc(r.nisn||"-")+'</div></td><td>'+
   Number(r.total_meetings||0)+'</td><td>'+Number(r.hadir_count||0)+'</td><td>'+Number(r.terlambat_count||0)+
   '</td><td>'+Number(r.izin_count||0)+'</td><td>'+Number(r.sakit_count||0)+
   '</td><td class="meeting-report-alfa">'+Number(r.alfa_count||0)+'</td><td>'+Number(r.alfa_dates||0)+'</td></tr>').join("")||
   '<tr><td colspan="9">Belum ada siswa aktif dalam kelas ini.</td></tr>';
  const totalAlfa=result.reduce((sum,r)=>sum+Number(r.alfa_count||0),0);
  const totalRecords=result.reduce((sum,r)=>sum+Number(r.total_meetings||0),0);
  $("meetingReportCaption").textContent=className+" · "+subjectName+" · "+
    meetingReportFormatDate(start)+" s.d. "+meetingReportFormatDate(end)+" · "+
    result.length+" siswa · "+totalAlfa+" Alfa dari "+totalRecords+
    " catatan tatap muka tersimpan. Data lama tidak termasuk.";
  $("meetingReportDownload").disabled=!result.length;
 }catch(err){$("meetingReportCaption").textContent="Gagal memuat rekap tatap muka: "+(err.message||err)}
 finally{meetingReportLoading=false;btn.disabled=false;btn.textContent="Tampilkan"}
}
function meetingReportDownload(){
 if(!meetingReportRows.length||meetingReportKey!==meetingReportKeyNow()){
  $("meetingReportCaption").textContent="Tampilkan rekap terlebih dahulu sebelum mengunduh.";return;
 }
 const headings=["No","Nama Siswa","NIS","NISN","Tatap Muka Tercatat","Hadir","Terlambat","Izin","Sakit","Alfa TM","Tanggal Ada Alfa (Bukan Hari Alfa RDM)"];
 const data=[headings,...meetingReportRows.map(r=>[
  r.roll_number??"",r.full_name||"",r.nis||"",r.nisn?("'"+r.nisn):"",r.total_meetings||0,r.hadir_count||0,
  r.terlambat_count||0,r.izin_count||0,r.sakit_count||0,r.alfa_count||0,r.alfa_dates||0
 ])];
 data.push(["CATATAN","Satu Alfa TM berarti satu pertemuan terjadwal, bukan satu hari Alfa rapor."]);
 data.push(["CATATAN","Data historis dan kehadiran harian RDM tidak digabung otomatis."]);
 const csv="\ufeff"+data.map(row=>row.map(meetingReportCsvCell).join(",")).join("\r\n");
 const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
 const a=document.createElement("a");a.href=url;
 a.download="Rekap_Tatap_Muka_"+String(selectedClass.class_name||"Kelas").replace(/[^a-zA-Z0-9]+/g,"_")+
 "_"+$("meetingReportStart").value+"_"+$("meetingReportEnd").value+".csv";
 document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);
}
function initMeetingReport(){
 const today=localISODate();
 $("meetingReportStart").value=today.slice(0,8)+"01";
 $("meetingReportEnd").value=today;
 for(const id of ["meetingReportStart","meetingReportEnd","meetingReportScope"])
  $(id).addEventListener("change",meetingReportInvalidate);
 $("meetingReportLoad").onclick=meetingReportLoad;
 $("meetingReportDownload").onclick=meetingReportDownload;
}

// Laporan kelas khusus Super Admin: memakai RPC rekap existing (read only, dibatasi
// akses kelas pada server). Tidak menghitung hari tanpa catatan sebagai ALFA.
const recapNameSort=new Intl.Collator("id-ID",{sensitivity:"base",numeric:true,ignorePunctuation:true});
let adminRecapBusy=false,adminRecapObjectUrl=null;
const ADMIN_RECAP_FIELDS=["hadir_count","terlambat_count","izin_count","sakit_count","alfa_count","total_records"];
function adminRecapMonthRange(key){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(key))throw Error("Pilih bulan rekap yang valid.");
 const [year,month]=key.split("-").map(Number);
 if(year<2020||year>2100)throw Error("Tahun tidak valid.");
 const first=key+"-01";
 const dayEnd=new Date(Date.UTC(year,month,0)).getUTCDate();
 const end=key+"-"+String(dayEnd).padStart(2,"0");
 const today=localISODate();
 if(first>today)throw Error("Bulan yang dipilih belum dimulai. Pilih bulan sekarang atau sebelumnya.");
 return {first,last:end>today?today:end};
}
function adminRecapMonthName(key){
 const [year,month]=key.split("-").map(Number);
 return new Intl.DateTimeFormat("id-ID",{month:"long",year:"numeric",timeZone:"Asia/Jakarta"})
  .format(new Date(Date.UTC(year,month-1,15)));
}
function adminRecapSort(data){
 return [...data].sort((a,b)=>recapNameSort.compare(String(a.full_name||"").trim(),String(b.full_name||"").trim())||
  (Number(a.roll_number??99999)-Number(b.roll_number??99999))||
  recapNameSort.compare(String(a.nis||""),String(b.nis||"")));
}
function adminRecapNum(value){
 const n=Number(value);return Number.isFinite(n)&&n>=0?n:0;
}
function adminRecapSums(rows){
 const total={students:rows.length};
 for(const key of ADMIN_RECAP_FIELDS)total[key]=rows.reduce((s,r)=>s+adminRecapNum(r[key]),0);
 total.attendance_percentage=total.total_records?
  Math.round(10000*(total.hadir_count+total.terlambat_count)/total.total_records)/100:0;
 return total;
}
function adminRecapPercentage(row){
 if(!adminRecapNum(row.total_records))return "";
 return adminRecapNum(row.attendance_percentage).toFixed(2);
}
function adminRecapCsvCell(value,textCode=false){
 let v=String(value??"").replace(/[\r\n\u0000-\u001f]+/g," ").trim();
 if(/^[\s]*[=+\-@]/.test(v)||textCode&&/^0\d+$/.test(v))v="'"+v;
 return '"'+v.replaceAll('"','""')+'"';
}
function adminRecapCsvLine(values){
 return values.map((v,i)=>adminRecapCsvCell(v,i===4||i===5)).join(";");
}
function adminRecapFilename(classLabel,key){
 return "Rekap_Absensi_Siswa_"+String(classLabel||"Kelas").replace(/[^a-zA-Z0-9]+/g,"_").slice(0,64)+"_"+key+".csv";
}
function adminRecapStatus(message,error=false){
 const node=$("adminRecapStatus");node.textContent=message;node.style.color=error?"#a12b23":"#3d6650";
}
function adminRecapRelease(){
 if(adminRecapObjectUrl){URL.revokeObjectURL(adminRecapObjectUrl);adminRecapObjectUrl=null}
 const link=$("adminRecapManualLink");link.classList.add("hidden");link.removeAttribute("href");
}
function adminRecapGetClass(){
 return classes.find(c=>c.class_id===$("classFilter").value)||null;
}
function adminRecapUpdateLinks(){
 if(String(profile?.role).toUpperCase()!=="SUPER_ADMIN")return;
 const currentClass=adminRecapGetClass(),key=$("adminRecapMonth").value;
 $("adminRecapClassBtn").disabled=adminRecapBusy||!currentClass;
 $("adminRecapAllBtn").disabled=adminRecapBusy||!classes.length;
 const link=$("adminRecapReportLink");
 const qs=new URLSearchParams();
 if(currentClass)qs.set("class",currentClass.class_id);
 if(/^\d{4}-\d{2}$/.test(key))qs.set("month",key);
 link.href="absensi-siswa-laporan.html"+(qs.toString()?"?"+qs.toString():"");
}
async function adminRecapFetch(cls,range){
 const records=await api.db.rpc("get_student_attendance_summary",{
  p_class_id:cls.class_id,p_subject_id:null,p_date_from:range.first,p_date_to:range.last
 });
 if(!Array.isArray(records))throw Error("Data kelas "+cls.class_name+" tidak valid.");
 return adminRecapSort(records);
}
function adminRecapCsvRows(results,key){
 const lines=[
  ["REKAP ABSENSI SISWA MA NURUL ISLAM"],
  ["Periode",adminRecapMonthName(key)],
  ["Keterangan","Hanya menghitung presensi yang disimpan. Hari tanpa catatan bukan otomatis ALFA."],
  [],
  ["Kelas","Wali Kelas","No. Absen","Nama Siswa","NIS","NISN",
   "Hadir","Terlambat","Izin","Sakit","Alfa","Total Catatan","Kehadiran (%)"]
 ];
 const schoolTotals={students:0};
 ADMIN_RECAP_FIELDS.forEach(k=>schoolTotals[k]=0);
 for(const {cls,records} of results){
  const sum=adminRecapSums(records);
  records.forEach(r=>lines.push([
   cls.class_name||"",cls.homeroom_teacher||"",r.roll_number??"",r.full_name||"",r.nis||"",r.nisn||"",
   ...ADMIN_RECAP_FIELDS.map(k=>adminRecapNum(r[k])),adminRecapPercentage(r)
  ]));
  lines.push([cls.class_name,"TOTAL KELAS ("+sum.students+" SISWA)","","","","",
   ...ADMIN_RECAP_FIELDS.map(k=>sum[k]),sum.total_records?sum.attendance_percentage.toFixed(2):""]);
  schoolTotals.students+=sum.students;
  ADMIN_RECAP_FIELDS.forEach(k=>schoolTotals[k]+=sum[k]);
 }
 if(results.length>1){
  const pct=schoolTotals.total_records?
   (100*(schoolTotals.hadir_count+schoolTotals.terlambat_count)/schoolTotals.total_records).toFixed(2):"";
  lines.push(["SEMUA KELAS","TOTAL MADRASAH ("+schoolTotals.students+" SISWA)","","","","",
   ...ADMIN_RECAP_FIELDS.map(k=>schoolTotals[k]),pct]);
 }
 return lines;
}
function adminRecapSave(results,key){
 adminRecapRelease();
 const data=adminRecapCsvRows(results,key);
 const csv="\ufeffsep=;\r\n"+data.map(adminRecapCsvLine).join("\r\n");
 adminRecapObjectUrl=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
 const link=$("adminRecapManualLink");
 link.href=adminRecapObjectUrl;
 link.download=adminRecapFilename(results.length===1?results[0].cls.class_name:"Semua_Kelas",key);
 link.classList.remove("hidden");
 link.click();
}
async function adminRecapDownload(allClasses=false){
 if(String(profile?.role).toUpperCase()!=="SUPER_ADMIN"){
  adminRecapStatus("Unduhan gabungan seluruh kelas hanya tersedia untuk Super Admin.",true);
  return;
 }
 if(adminRecapBusy)return;
 const selected=adminRecapGetClass();
 const targets=allClasses?[...classes]:selected?[selected]:[];
 if(!targets.length){adminRecapStatus("Pilih kelas terlebih dahulu.",true);return}
 const monthKey=$("adminRecapMonth").value;
 let range;
 try{range=adminRecapMonthRange(monthKey)}
 catch(err){adminRecapStatus(err.message,true);return}
 adminRecapBusy=true;adminRecapRelease();adminRecapUpdateLinks();
 const results=[];
 try{
  for(let i=0;i<targets.length;i++){
   const cls=targets[i];
   adminRecapStatus("Menghitung rekap "+(i+1)+"/"+targets.length+" — "+cls.class_name+"...");
   const records=await adminRecapFetch(cls,range);
   results.push({cls,records});
  }
  adminRecapSave(results,monthKey);
  const count=results.reduce((total,x)=>total+x.records.length,0);
  adminRecapStatus("CSV "+results.length+" kelas ("+count+" siswa) siap diunduh. Jika belum muncul, gunakan tautan unduh manual di bawah. Semua nilai berasal dari catatan presensi yang telah disimpan.");
 }catch(err){
  adminRecapRelease();
  adminRecapStatus("Unduhan dibatalkan karena rekap belum lengkap: "+(err.message||err)+". Tidak ada file parsial yang dibuat.",true);
 }finally{
  adminRecapBusy=false;adminRecapUpdateLinks();
 }
}
function adminRecapInit(){
 const role=String(profile?.role||"").toUpperCase();
 if(role!=="GURU"&&role!=="WALI_KELAS")$("teacherRecapLinkBtn").hidden=true;
 if(role!=="SUPER_ADMIN")return;
 $("adminRecapPanel").classList.remove("hidden");
 const month=$("adminRecapMonth");
 month.value=localISODate().slice(0,7);
 month.max=month.value;
 month.onchange=()=>{if(adminRecapBusy){adminRecapStatus("Unduhan sedang diproses untuk bulan sebelumnya.");return}adminRecapRelease();adminRecapUpdateLinks()};
 $("adminRecapClassBtn").onclick=()=>adminRecapDownload(false);
 $("adminRecapAllBtn").onclick=()=>adminRecapDownload(true);
 window.addEventListener("pagehide",adminRecapRelease);
 adminRecapUpdateLinks();
}

$("attendanceDate").value=localISODate();
$("classFilter").addEventListener("change",()=>chooseClass($("classFilter").value));
$("meetingFilter").addEventListener("change",()=>{
  selectedMeeting=availableMeetings.find(m=>m.schedule_id===$("meetingFilter").value)||null;
  attendanceRemember();meetingReportInvalidate();
  void loadAttendance().catch(err=>attendanceNotice("Gagal memuat absensi: "+(err.message||err),"error"));
});
$("attendanceDate").addEventListener("change",async()=>{
   if(String(profile?.role).toUpperCase()==="SUPER_ADMIN")void refreshAdminTeacherMonitor();
  await refreshTodayProgress();
  renderTodayClasses();
  if(isTeacherMode){
    const groups=scheduleGroups();
    const currentValid=groups.some(g=>g.class_id===selectedClass?.class_id);
    if(!currentValid&&groups.length){
      const unfinished=groups.find(g=>!todayProgress.get(g.class_id)?.complete&&classes.some(c=>c.class_id===g.class_id&&c.can_manage));
      const id=unfinished?.class_id||groups[0].class_id;
      if(classes.some(c=>c.class_id===id)){$("classFilter").value=id;await chooseClass(id);return}
    }
  }
  await chooseClass(selectedClass?.class_id||"");
});
$("searchInput").addEventListener("input",renderTable);
$("statusFilter").addEventListener("change",renderTable);
$("markAllPresent").addEventListener("click",()=>markRows("ALL_PRESENT"));
$("markEmptyPresent").addEventListener("click",()=>markRows("EMPTY_PRESENT"));
$("markEmptyAbsent").addEventListener("click",()=>markRows("EMPTY_ABSENT"));
$("reloadBtn").addEventListener("click",async()=>{
  try{await loadAttendance();await refreshTodayProgress();await attendanceRefreshMeetingProgress();
    renderTodayClasses();
    if(String(profile?.role).toUpperCase()==="SUPER_ADMIN")void refreshAdminTeacherMonitor();
  }catch(err){attendanceNotice("Gagal memuat ulang: "+(err.message||err),"error")}
});
$("saveBtn").addEventListener("click",saveAttendance);
$("editAttendanceBtn").addEventListener("click",toggleEditAttendance);
$("openLastSavedAttendanceBtn").addEventListener("click",openLatestSavedAttendance);

(async function boot(){
  try{
    api=await window.simanisReady;
    const session=await api.auth.getSession();if(!session){location.replace("index.html");return}
    const user=await api.auth.getUser();if(!user){location.replace("index.html");return}
    profile=await loadProfile(user);
    applyTeacherUI();
    adminRecapInit();
    initMeetingReport();
    initAdminTeacherMonitor();
    $("sideUserName").textContent=profile.full_name||user.email||"Pengguna";
    $("sideUserRole").textContent=formatRole(profile.role);
    $("headerUser").textContent=profile.full_name||user.email||"Pengguna";
    $("currentDate").textContent=localDateID();
    await loadMenu();
    await loadPersonalSchedule();
    await loadClasses();
    const buildIndicator=$("attendanceUiVersion");if(buildIndicator)buildIndicator.textContent="Versi terbaru aktif · 5 Des 2026 v7";
    // Hide a stale 8-second boot warning once initialization actually succeeded.
    document.getElementById("absensiInlineBootNotice")?.remove();
    $("logoutBtn").addEventListener("click",async()=>{await api.auth.signOut();location.replace("index.html")})
  }catch(err){
    console.error(err);
    alert("Absensi Siswa gagal dimuat: "+(err.message||err))
  }finally{
    $("loading")?.classList.add("hidden")
  }
})();

/* Pengisian absensi SISWA per guru & kelas, sumber arsip pengiriman yang dilindungi RPC. */
let adminTeacherMonitorData=[],adminTeacherMonitorFilter="sent",adminTeacherMonitorBusy=false;
function adminTeacherMonitorWib(value){
  if(!value)return "—";
  const d=new Date(value);
  return Number.isNaN(d.getTime())?"—":new Intl.DateTimeFormat("id-ID",{timeZone:"Asia/Jakarta",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",hour12:false}).format(d)+" WIB";
}
function renderAdminTeacherMonitor(){
  if(String(profile?.role).toUpperCase()!=="SUPER_ADMIN")return;
  const all=adminTeacherMonitorData;
  const group=new Map();
  for(const r of all){
    if(!group.has(r.teacher_id))group.set(r.teacher_id,[]);
    group.get(r.teacher_id).push(r);
  }
  const isSent=r=>r.attendance_state==="SELESAI"||r.attendance_state==="SEBAGIAN";
  $("adminMonitorTeachersSubmitted").textContent=[...group.values()].filter(entries=>entries.some(isSent)).length.toLocaleString("id-ID");
  $("adminMonitorTeachersComplete").textContent=[...group.values()].filter(entries=>entries.length>0&&entries.every(r=>r.attendance_state==="SELESAI")).length.toLocaleString("id-ID");
  $("adminMonitorClassesComplete").textContent=all.filter(r=>r.attendance_state==="SELESAI").length.toLocaleString("id-ID");
  $("adminMonitorClassesPending").textContent=all.filter(r=>r.attendance_state==="BELUM_MENGIRIM").length.toLocaleString("id-ID");
  document.querySelectorAll("[data-monitor-filter]").forEach(btn=>{
    const active=btn.dataset.monitorFilter===adminTeacherMonitorFilter;
    btn.classList.toggle("active",active);
    btn.setAttribute("aria-pressed",String(active));
  });
  const search=$("adminTeacherMonitorSearch").value.trim().toLocaleLowerCase("id-ID");
  const filtered=all.filter(r=>{
    const st=r.attendance_state;
    const matches=adminTeacherMonitorFilter==="all"||
      (adminTeacherMonitorFilter==="sent"&&isSent(r))||
      (adminTeacherMonitorFilter==="complete"&&st==="SELESAI")||
      (adminTeacherMonitorFilter==="pending"&&st==="BELUM_MENGIRIM");
    return matches&&(!search||[r.teacher_name,r.class_name,r.subject_names].some(t=>String(t||"").toLocaleLowerCase("id-ID").includes(search)));
  });
  filtered.sort((a,b)=>{
    if(adminTeacherMonitorFilter==="sent"||adminTeacherMonitorFilter==="complete"){
      const diff=(new Date(b.submitted_at||0))-(new Date(a.submitted_at||0));
      if(diff)return diff;
    }
    return String(a.teacher_name||"").localeCompare(String(b.teacher_name||""),"id")||String(a.class_name||"").localeCompare(String(b.class_name||""),"id");
  });
  const messages={sent:"Belum ada guru mengirim absensi pada tanggal ini.",complete:"Belum ada kelas dengan pengisian lengkap.",pending:"Semua kelas pada jadwal telah dikirim.",all:"Belum ada jadwal atau arsip absensi pada tanggal ini."};
  $("adminTeacherMonitorRows").innerHTML=filtered.length?filtered.map((r,i)=>{
    const st=r.attendance_state;
    const cls=st==="SELESAI"?"done":st==="SEBAGIAN"?"partial":"";
    const label=st==="SELESAI"?"Selesai":st==="SEBAGIAN"?"Sebagian":"Belum Mengirim";
    const count=st==="BELUM_MENGIRIM"?"—":Number(r.marked_count||0)+" / "+Number(r.student_count||0);
    return `<tr><td>${i+1}</td><td><strong>${esc(r.teacher_name||"-")}</strong></td><td>${esc(r.class_name||"-")}</td><td>${esc(r.subject_names||"-")}</td><td>${esc(count)}</td><td>${esc(adminTeacherMonitorWib(r.submitted_at))}</td><td><span class="admin-teacher-monitor-status ${cls}">${esc(label)}</span></td></tr>`;
  }).join(""):`<tr><td colspan="7" class="admin-teacher-monitor-empty">${esc(search?"Tidak ditemukan nama guru, kelas, atau mata pelajaran yang cocok.":messages[adminTeacherMonitorFilter])}</td></tr>`;
}
async function refreshAdminTeacherMonitor(){
  if(String(profile?.role).toUpperCase()!=="SUPER_ADMIN"||adminTeacherMonitorBusy)return;
  const btn=$("adminTeacherMonitorRefresh");adminTeacherMonitorBusy=true;btn.disabled=true;
  $("adminTeacherMonitorError").hidden=true;
  try{
    const date=$("attendanceDate").value||localISODate();
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error("Tanggal absensi tidak valid.");
    const result=await api.db.rpc("superadmin_student_meeting_monitor",{p_date:date});
    if(!Array.isArray(result))throw Error("Format data pengiriman absensi tidak sesuai.");
    // Jangan tampilkan hasil tanggal lama jika tanggal berubah selama permintaan berlangsung.
    if($("attendanceDate").value!==date)return;
    adminTeacherMonitorData=result;
    $("adminTeacherMonitorDate").textContent="Tanggal absensi: "+new Intl.DateTimeFormat("id-ID",{day:"numeric",month:"long",year:"numeric",timeZone:"UTC"}).format(new Date(date+"T12:00:00Z"));
    renderAdminTeacherMonitor();
    $("adminTeacherMonitorUpdated").textContent="Diperbarui "+adminTeacherMonitorWib(new Date().toISOString())+" · Rekap guru per tatap muka (mata pelajaran dan jam).";
  }catch(err){
    $("adminTeacherMonitorError").textContent="Gagal memuat laporan guru: "+(err?.message||String(err));
    $("adminTeacherMonitorError").hidden=false;
    $("adminTeacherMonitorRows").innerHTML='<tr><td colspan="7" class="admin-teacher-monitor-empty">Data belum dapat dimuat. Klik Muat Ulang.</td></tr>';
  }finally{adminTeacherMonitorBusy=false;btn.disabled=false}
}
function initAdminTeacherMonitor(){
  if(String(profile?.role).toUpperCase()!=="SUPER_ADMIN")return;
  $("adminTeacherAttendanceMonitor").hidden=false;
  document.querySelectorAll("[data-monitor-filter]").forEach(btn=>btn.addEventListener("click",()=>{
    adminTeacherMonitorFilter=btn.dataset.monitorFilter;
    renderAdminTeacherMonitor();
  }));
  $("adminTeacherMonitorSearch").addEventListener("input",renderAdminTeacherMonitor);
  $("adminTeacherMonitorRefresh").addEventListener("click",refreshAdminTeacherMonitor);
  void refreshAdminTeacherMonitor();
  setInterval(()=>{if(!document.hidden)void refreshAdminTeacherMonitor()},60000);
}

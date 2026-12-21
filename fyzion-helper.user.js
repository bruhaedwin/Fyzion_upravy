// ==UserScript==
// @name         Fyzion+
// @namespace    local.fyzion.helpers
// @version      2.1.4
// @homepageURL  https://github.com/bruhaedwin/Fyzion_upravy
// @updateURL    https://raw.githubusercontent.com/bruhaedwin/Fyzion_upravy/main/fyzion-helper.user.js
// @downloadURL  https://raw.githubusercontent.com/bruhaedwin/Fyzion_upravy/main/fyzion-helper.user.js
// @description  Fyzion+ – volné termíny, objednávání, terapeuti, porady, svátky, FT poukazy a vzhled.
// @match        https://app.fyzion.cz/*
// @run-at       document-start
// @grant        none
// @sandbox      raw
// ==/UserScript==

(() => {
  'use strict';
  // FYZION_RELEASE_2_1_4
  const ZONE = 'Europe/Prague';
  const MIN = 60000;
  const MAX_AGE = 120000;
  const TIMEOUTS=Object.freeze({search:180000,preview:60000,preparation:120000,control:10000,form:30000,settle:24000});
  const partsCache=new Map(),localTimeCache=new Map();
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  });
  function parts(ms) {
    if(partsCache.has(ms))return partsCache.get(ms);
    const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map(x => [x.type, x.value]));
    const result=Object.freeze({ date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}:${p.second}` });
    if(partsCache.size>=24000)partsCache.clear();
    partsCache.set(ms,result);return result;
  }
  function calendarWeekLabel(dates){
    const weeks=new Map();
    for(const date of [...new Set(dates)].sort()){
      if(!/^\d{4}-\d{2}-\d{2}$/.test(date))continue;
      const day=new Date(date+'T12:00:00Z');
      if(!Number.isFinite(day.getTime())||day.toISOString().slice(0,10)!==date)continue;
      day.setUTCDate(day.getUTCDate()+4-(day.getUTCDay()||7));
      const year=day.getUTCFullYear();
      const week=Math.ceil(((day-Date.UTC(year,0,1,12))/86400000+1)/7);
      weeks.set(year+'-'+week,week);
    }
    const values=[...weeks.values()];
    if(!values.length)return'';
    if(values.length>2)return'Liché i sudé týdny';
    return values.map(week=>`${week%2?'Lichý':'Sudý'} týden (${week}.)`).join(' / ');
  }
  function localMs(date, time) {
    const key=date+'T'+time;
    if(localTimeCache.has(key))return localTimeCache.get(key);
    const target = Date.parse(`${date}T${time}Z`);
    if (!Number.isFinite(target)) throw Error('Neplatné datum nebo čas.');
    const offsets = new Set();
    for (const delta of [-36, 0, 36]) {
      const sample = target + delta * 3600000;
      const p = parts(sample);
      offsets.add(Date.parse(`${p.date}T${p.time}Z`) - sample);
    }
    const matches = [...offsets].map(o => target - o).filter(ms => {
      const p = parts(ms); return p.date === date && p.time === time;
    });
    if (matches.length !== 1) throw Error('Nejednoznačný nebo neexistující čas při změně letního času.');
    if(localTimeCache.size>=5000)localTimeCache.clear();
    localTimeCache.set(key,matches[0]);
    return matches[0];
  }
  function nextDay(date) { return new Date(Date.parse(`${date}T12:00:00Z`) + 86400000).toISOString().slice(0, 10); }
  function addDays(date, count) { return new Date(Date.parse(`${date}T12:00:00Z`) + count * 86400000).toISOString().slice(0, 10); }
  // FYZION_CZ_HOLIDAYS_THERAPISTS_V1
  // FYZION_EASTER_GUARD_V1 (included in the single integrated holiday rule)
  function czEasterHoliday(date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return '';
    const y = Number(date.slice(0,4));
    if (y < 1583 || y > 9998) return '';
    const a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),e=b%4;
    const f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3);
    const h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4;
    const l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451);
    const n=h+l-7*m+114;
    const sunday=y+'-'+String(Math.floor(n/31)).padStart(2,'0')+'-'+String(n%31+1).padStart(2,'0');
    return date===addDays(sunday,-2)?'Velký pátek':date===addDays(sunday,1)?'Velikonoční pondělí':'';
  }
  function czHolidayBusy(from,to) {
    const blocks=[];
    for(let date=parts(from).date;localMs(date,'00:00:00')<to;date=nextDay(date)) {
      if(czPublicHoliday(date)) blocks.push([localMs(date,'00:00:00'),localMs(nextDay(date),'00:00:00')]);
    }
    return blocks;
  }
  const CZ_FIXED_HOLIDAYS = Object.freeze({
    '01-01':'Nový rok / Den obnovy samostatného českého státu',
    '05-01':'Svátek práce', '05-08':'Den vítězství',
    '07-05':'Cyril a Metoděj', '07-06':'Den upálení mistra Jana Husa',
    '09-28':'Den české státnosti', '10-28':'Den vzniku samostatného československého státu',
    '11-17':'Den boje za svobodu a demokracii', '12-24':'Štědrý den',
    '12-25':'1. svátek vánoční', '12-26':'2. svátek vánoční'
  });
  function czPublicHoliday(date) {
    if (typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)) return '';
    const ms=Date.parse(date+'T12:00:00Z');
    if(!Number.isFinite(ms)||new Date(ms).toISOString().slice(0,10)!==date)return '';
    return CZ_FIXED_HOLIDAYS[date.slice(5)] || czEasterHoliday(date);
  }
  function holidayInInterval(from,to) {
    if(!Number.isFinite(from)||!Number.isFinite(to)||from>=to)return '';
    for(let date=parts(from).date;localMs(date,'00:00:00')<to;date=nextDay(date)) {
      const holiday=czPublicHoliday(date);if(holiday)return holiday;
    }
    return '';
  }
  function parseVisitDate(raw) {
    const value=String(raw||'').trim();
    const match=/^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})$/.exec(value);
    return match?match[3]+'-'+match[2].padStart(2,'0')+'-'+match[1].padStart(2,'0'):value;
  }
  // FYZION_MEETING_BLOCKS_V1 – local, one-off calendar blocks, no event creation.
  const meetingTimePattern=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
  function validateMeetingBlocks(value) {
    if(!Array.isArray(value)||value.length>100)throw Error('Povoleno nejvýše 100 blokací porad.');
    const seen=new Set();
    return value.map(b=>{
      if(!b||typeof b!=='object'||Array.isArray(b)||typeof b.id!=='string'||!b.id||b.id.length>100||seen.has(b.id))throw Error('Neplatný identifikátor blokace.');
      seen.add(b.id);
      if(typeof b.title!=='string'||!b.title.trim()||b.title.trim().length>80)throw Error('Název porady musí mít 1–80 znaků.');
      if(typeof b.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(b.date)||b.date<'1900-01-01'||b.date>'9998-12-31'||!calendarWeekLabel([b.date]))throw Error('Vyberte platné datum porady.');
      if(typeof b.start!=='string'||typeof b.end!=='string'||!meetingTimePattern.test(b.start)||!meetingTimePattern.test(b.end)||b.start>=b.end)throw Error('Čas konce musí být později než čas začátku v témže dni.');
      const start=localMs(b.date,b.start+':00'),end=localMs(b.date,b.end+':00');
      if(start>=end)throw Error('Neplatný interval porady.');
      if(b.therapistIds!==null&&(!Array.isArray(b.therapistIds)||!b.therapistIds.length||b.therapistIds.length>500||b.therapistIds.some(id=>typeof id!=='string'||!id||id.length>200)))throw Error('Vyberte alespoň jednoho terapeuta, nebo všechny.');
      return{id:b.id,title:b.title.trim(),date:b.date,start:b.start,end:b.end,therapistIds:b.therapistIds===null?null:[...new Set(b.therapistIds)]};
    });
  }
  let activeMeetingBlocks=[];
  function meetingRules(blocking){return Array.isArray(blocking?.meetingBlocks)?blocking.meetingBlocks:activeMeetingBlocks;}
  function meetingBusy(resourceId,from,to,blocks=activeMeetingBlocks,unknownMatches=false) {
    if(!Number.isFinite(from)||!Number.isFinite(to)||from>=to)return [];
    const first=parts(from).date,last=parts(to-1).date;
    return blocks.filter(b=>b.date>=first&&b.date<=last&&(b.therapistIds===null||b.therapistIds.includes(resourceId)||unknownMatches&&!resourceId))
      .map(b=>({...b,from:localMs(b.date,b.start+':00'),to:localMs(b.date,b.end+':00')}))
      .filter(b=>b.from<to&&b.to>from).sort((a,b)=>a.from-b.from||a.to-b.to||a.id.localeCompare(b.id));
  }
  function meetingConflict(resourceId,from,to,blocks=activeMeetingBlocks,unknownMatches=false){
    return meetingBusy(resourceId,from,to,blocks,unknownMatches)[0]||null;
  }
  function meetingMessage(block){return block.title+' · '+block.date+' '+block.start+'–'+block.end+' · '+calendarWeekLabel([block.date])+' – rezervace během porady je zablokována.';}
  // FYZION_NATIVE_MEETINGS_V1: learn an explicitly performed native blocking-event creation.
  const NATIVE_MEETING_KEY='fyzion-plus-native-meeting-profile-v1';
  const nativeMeetingTitle='Porada';
  const nativeMeetingRoute=path=>/^\/v1\/[a-zA-Z0-9_/-]{1,250}\/?$/.test(path)&&!path.includes('//')&&/(calendar|events?|time[-_]?off|absenc|availab|block|schedule|office[-_]?hours|holiday|vacation|leave)/i.test(path)&&!/(patients?|clients?|visits?|payments?|billing|invoices?|users\/preferences)/i.test(path);
  const nativeProfileScope=resources=>JSON.stringify([...new Set((resources||[]).map(r=>r.id))].sort());
  const nativeKeys={
    title:new Set(['title','name','subject','summary','event_name','event_title','label','description','text','note','notes','comment','reason','availability_description']),
    user:new Set(['user','user_id','user_ids','userId','userIds','therapist','therapist_id','therapist_ids','resource','resource_id','resource_ids','resourceId','resourceIds','calendar_user','calendar_user_id','calendar_user_ids','physiotherapist','physiotherapist_id','physiotherapist_ids','employee_id','employee_ids','assigned_user_id']),
    start:new Set(['start','start_at','starts_at','start_datetime','datetime_start','start_date_time','date_from','from','from_datetime','datetime_from','startDate','startDateTime','dateTimeStart','from_date','start_time','startTime','time_from','from_time','starts','start_date','date_start']),
    end:new Set(['end','end_at','ends_at','end_datetime','datetime_end','end_date_time','date_to','to','to_datetime','datetime_to','endDate','endDateTime','dateTimeEnd','to_date','end_time','endTime','time_to','to_time','ends','end_date','date_end']),
    date:new Set(['date','day','event_date']),
    constant:new Set(['timeOffType','extraOfficeHoursRoomId','type','type_id','event_type','event_type_id','typeId','eventType','eventTypeId','calendar_event_type','calendar_event_type_id','kind','category','category_id','color','colour','background_color','text_color','display','blocking','is_blocking','is_available','is_full_day','all_day','allDay','full_day','is_all_day','whole_day','is_whole_day','isWholeDay','wholeDay','isAllDay','fullDay','is_recurring','repeat','recurring','recurrence','recurrence_settings','note','notes','description','comment','patient','patient_id','client','client_id','visit','visit_id','service','service_id','room','room_id','location','location_id','branch','branch_id','organization','organization_id','clinic','clinic_id','workplace','workplace_id','timezone','time_zone','duration','duration_minutes','length']),
  };
  function nativeMeetingMoment(block,key){return localMs(block.date,block[key]+':00');}
  function nativeMeetingNonblockingType(type){return /(visit|appointment|patient|extraofficehours|workinghours|overtime|prescas|irregularworking)/i.test(String(type||'').replace(/[^a-zA-Z0-9]/g,''));}
  // The time-off form can carry an extra-hours room value even when saving ordinary leave.
  // Never reuse a real room identifier; retain only explicit no-room sentinels.
  function nativeMeetingRoomKind(value){
    if(value===null||value==='')return 'empty';
    if(typeof value==='string'&&/^(?:0|-1|null|undefined|none|nil|empty|no[_-]?room|no[_-]?room[_-]?selected|not[_-]?selected|00000000-0000-0000-0000-000000000000)$/i.test(value))return 'sentinel';
    if(typeof value==='string'&&value.length<=200&&/^[a-zA-Z0-9_{}-]+$/.test(value))return 'nonempty-id';
    return 'unsupported';
  }
  function nativeMeetingVerifiedLeaveType(type){
    const t=String(type||'').replace(/[^a-zA-Z0-9]/g,'').toLowerCase();
    return !nativeMeetingNonblockingType(t)&&/^(?:timeoff(?:event)?|usertimeoff|vacation(?:event)?|absence(?:event)?|leave(?:event)?|holiday(?:event)?|unavailability|unavailable|outofoffice|dayoff|volno|dovolena)$/.test(t);
  }
  function nativeMeetingDateSide(key,value,block){
    if(nativeKeys.start.has(key))return 'start';
    if(nativeKeys.end.has(key))return 'end';
    // Fyzion time-off uses date as the complete start timestamp, not just a day.
    return key==='date'&&value!==block.date?'start':null;
  }
  function nativeMeetingTimeTag(value,block,side){
    const ms=nativeMeetingMoment(block,side),day=block.date,hm=block[side],hms=hm+':00';
    if(typeof value==='string'){
      const local=/^(\d{4}-\d{2}-\d{2})([T ])(\d{2}:\d{2})(?::(\d{2})(\.(0{1,6}))?)?$/.exec(value);
      if(local&&(!local[4]||local[4]==='00')){
        const utc=new Date(ms).toISOString();
        const isLocal=local[1]===day&&local[3]===hm;
        const isUTC=local[1]===utc.slice(0,10)&&local[3]===utc.slice(11,16);
        if(isLocal||isUTC){
          const style=(isLocal?'local':'utc')+(local[2]==='T'?'T':'Space');
          return side+'-'+style+(!local[4]?'Hm':local[6]?'Ms'+local[6].length:'');
        }
      }
      // An explicit zone is verified against the actual calendar instant.
      const zoned=/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value);
      if(zoned){try{if(instant(value.replace(' ','T'))===ms)return side+'-iso';}catch(_){}}
      if(value===hm||value===hms)return side+(value.length===5?'-hm':'-hms');
      if(value===day)return side+'-date';
    }
    if(value===ms)return side+'-milliseconds';
    if(value===ms/1000)return side+'-seconds';
    return null;
  }
  function nativeMeetingEventMatches(event,block,id,eventType=null){
    if(!event)return false;
    const ext=event.extendedProps||{};
    const description=[event.title,event.description,event.note,event.comment,event.reason,ext.title,ext.name,ext.description,ext.note,ext.notes,ext.comment,ext.reason,ext.text,ext.availability_description];
    if(!description.some(v=>typeof v==='string'&&normalize(v)==='porada'))return false;
    const type=ext.event_type;
    if(typeof type!=='string'||!type||nativeMeetingNonblockingType(type)||eventType&&type!==eventType)return false;
    const ids=Array.isArray(event.resourceIds)?event.resourceIds:[event.resourceId||ext.user_id];
    if(!ids.some(value=>value!=null&&String(value)===String(id)))return false;
    try{return instant(event.start)===nativeMeetingMoment(block,'start')&&instant(event.end)===nativeMeetingMoment(block,'end');}catch(_){return false;}
  }
  function learnNativeMeetingProfile(url,payload,block,id,resources,eventType){
    const u=new URL(url);if(u.origin!=='https://api.fyzion.cz'||u.search||u.hash||!nativeMeetingRoute(u.pathname))throw Error('Nepodporovaný typ požadavku události.');
    if(!resources.some(r=>r.id===id)||typeof eventType!=='string'||!eventType||nativeMeetingNonblockingType(eventType))throw Error('Nativní blokující událost nebyla ověřena.');
    if(!payload||Object.getPrototypeOf(payload)!==Object.prototype||Object.keys(payload).length>45)throw Error('Nepodporovaná struktura nativní události.');
    let wrapper=null;
    const keys=Object.keys(payload);
    if(keys.length===1&&['data','event','calendar_event','availability','time_off','timeOff'].includes(keys[0])&&payload[keys[0]]&&Object.getPrototypeOf(payload[keys[0]])===Object.prototype){wrapper=keys[0];payload=payload[wrapper];if(Object.keys(payload).length>45)throw Error('Příliš mnoho polí události.');}
    const fields={},seen=new Set();let userInPath=false;
    const partsPath=u.pathname.split('/');
    const pathSlots=partsPath.map(p=>{if(p===id){if(userInPath)throw Error('ID terapeuta je v cestě nejednoznačné.');userInPath=true;return '{therapist}';}
      if(/^\d+$/.test(p)||/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(p)||/^[0-9a-f]{16,}$/i.test(p)||p.length>48||/\d/.test(p)&&p!=='v1'&&!/^[a-z]+-v\d+$/i.test(p))throw Error('Neověřený identifikátor v cestě.');return p;});
    for(const [key,value] of Object.entries(payload)){
      let tag=null;
      if(nativeKeys.title.has(key)&&typeof value==='string'&&normalize(value)==='porada')tag='title';
      else if(nativeKeys.user.has(key)&&(value===id||typeof value==='number'&&String(value)===id))tag=typeof value==='number'?'user-number':'user';
      else if(nativeKeys.user.has(key)&&Array.isArray(value)&&value.length===1&&String(value[0])===id&&['number','string'].includes(typeof value[0]))tag=typeof value[0]==='number'?'user-array-number':'user-array';
      else if(nativeMeetingDateSide(key,value,block))tag=nativeMeetingTimeTag(value,block,nativeMeetingDateSide(key,value,block));
      else if(nativeKeys.date.has(key)&&value===block.date)tag='date';
      if(tag){fields[key]={tag};seen.add(tag);continue;}
      if(/^(?:is_full_day|all_day|allDay|full_day|is_all_day|whole_day|is_whole_day|isWholeDay|wholeDay|isAllDay|fullDay)$/.test(key)&&value===true)throw Error('Je zaškrtnutý Celý den. Pro naučení vytvořte nové časované Volno a Celý den vypněte.');
      if(nativeKeys.title.has(key)&&typeof value==='string'&&['volno','volno (dovolena)','dovolena','time off','time_off','absence','unavailability'].includes(normalize(value))){fields[key]={tag:'native-label',value};continue;}
      if(nativeKeys.user.has(key))throw Error('ID terapeuta ve vzorku neodpovídá jedinému vybranému terapeutovi: '+key+'.');
      if(nativeMeetingDateSide(key,value,block)||nativeKeys.date.has(key))throw Error('Datum nebo čas nativní události neodpovídá zadanému vzorku: '+key+'.');
      if(!nativeKeys.constant.has(key))throw Error('Neznámé pole nativní události: '+key+'.');
      if(key==='timeOffType'){
        // Keep only the enum from the successful, read-back verified blocking form.
        if(typeof value!=='string'||!value||value.length>60||!/^[a-zA-Z0-9_-]+$/.test(value)||/(extra|working|workhours|officehours|overtime|available)/i.test(value)&&!/^unavailable$/i.test(value))throw Error('Neověřený blokující typ timeOffType.');
        if(/(extraofficehours|workinghours|overtime)/i.test(eventType))throw Error('Typ události není Volno.');
        fields[key]={tag:'constant',value};continue;
      }
      if(key==='extraOfficeHoursRoomId'){
        const kind=nativeMeetingRoomKind(value);
        if(kind==='empty'){fields[key]={tag:'constant',value};continue;}
        // This special case is restricted to the verified time-off form with explicit therapist
        // array. In unrelated schemas, a nonempty room field is still rejected.
        if(!/\/time[-_]?off(?:\/|$)/i.test(u.pathname)||!nativeMeetingVerifiedLeaveType(eventType)||
           !Object.hasOwn(payload,'timeOffType')||!Array.isArray(payload.userIds)||payload.userIds.length!==1||
           String(payload.userIds[0])!==id||kind==='unsupported')throw Error('Neověřená vazba na místnost (extraOfficeHoursRoomId). Použijte běžné Volno bez místnosti.');
        // Known empty/no-room placeholders are kept byte-for-byte; an actual room ID is
        // replaced by the empty string rather than saved or transferred to another therapist.
        fields[key]={tag:'constant',value:kind==='sentinel'?value:''};continue;
      }
      // A fixed native availability label can coexist with the exact Porada description.
      // All other notes, patient, visit, location and branch IDs may never be copied.
      if(/^(?:type|type_id|event_type|event_type_id|typeId|eventType|eventTypeId|calendar_event_type|calendar_event_type_id|kind|category|category_id|color|colour|background_color|text_color|display|timezone|time_zone)$/.test(key)){
        if(typeof value==='string'&&value.length<=80&&/^[\p{L}\p{N} _#-]+$/u.test(value)||value===null||typeof value==='number'&&Number.isSafeInteger(value))fields[key]={tag:'constant',value};
        else throw Error('Neověřená hodnota pole '+key+'.');
      }else if(/^(duration|duration_minutes|length)$/.test(key)){
        const minutes=(nativeMeetingMoment(block,'end')-nativeMeetingMoment(block,'start'))/MIN;
        if(value===minutes||value===String(minutes))fields[key]={tag:typeof value==='number'?'duration':'duration-string'};
        else throw Error('Neověřená jednotka délky.');
      }else if(/^(blocking|is_blocking)$/.test(key)){
        if(value!==true)throw Error('Událost v nativním požadavku není blokující.');fields[key]={tag:'constant',value};
      }else if(value===null||value===''||value===false||Array.isArray(value)&&value.length===0||value&&Object.getPrototypeOf(value)===Object.prototype&&Object.keys(value).length===0)fields[key]={tag:'constant',value};
      else throw Error('Nativní událost obsahuje další hodnotu v poli '+key+'. Založte jednoduchou jednorázovou blokaci bez klienta, místnosti a dalších vazeb.');
    }
    const hasStart=[...seen].some(tag=>/^start-(?:iso|(?:local|utc)(?:T|Space)(?:Hm|Ms[1-6])?|milliseconds|seconds)$/.test(tag))||(seen.has('start-hm')||seen.has('start-hms'))&&(seen.has('date')||seen.has('start-date'));
    const hasEnd=[...seen].some(tag=>/^end-(?:iso|(?:local|utc)(?:T|Space)(?:Hm|Ms[1-6])?|milliseconds|seconds)$/.test(tag))||(seen.has('end-hm')||seen.has('end-hms'))&&(seen.has('date')||seen.has('end-date')||seen.has('start-date'));
    if(!seen.has('title')||!hasStart||!hasEnd||!userInPath&&![...seen].some(x=>x.startsWith('user')))throw Error('Název, terapeut nebo začátek a konec nebyly v požadavku jednoznačně rozpoznány.');
    return {schema:1,path:pathSlots.join('/'),fields,wrapper,scope:nativeProfileScope(resources),eventType};
  }
  function nativeMeetingRequest(profile,block,id,resources){
    if(!profile||profile.schema!==1||profile.scope!==nativeProfileScope(resources)||!resources.some(r=>r.id===id))throw Error('Změnil se seznam terapeutů. Naučte zápis pro tuto pobočku znovu.');
    if(!/^[a-zA-Z0-9_-]{1,200}$/.test(id))throw Error('Nepodporované ID terapeuta.');
    const path=String(profile.path).replace('{therapist}',id);
    if(!nativeMeetingRoute(path)||String(profile.path).split('{therapist}').length>2)throw Error('Neplatná cesta události.');
    if(!profile.fields||Object.keys(profile.fields).length>45)throw Error('Neplatný profil události.');
    const payload={};const numberId=()=>{const n=Number(id);if(!Number.isSafeInteger(n)||String(n)!==id)throw Error('ID terapeuta neodpovídá naučenému formátu.');return n;};
    const duration=(nativeMeetingMoment(block,'end')-nativeMeetingMoment(block,'start'))/MIN;
    for(const [key,field]of Object.entries(profile.fields)){
      const tag=field?.tag;let value;
      if(tag==='title'&&nativeKeys.title.has(key))value=nativeMeetingTitle;
      else if(tag==='native-label'&&nativeKeys.title.has(key))value=field.value;
      else if(nativeKeys.user.has(key)&&['user','user-number','user-array','user-array-number'].includes(tag))value=tag==='user'?id:tag==='user-number'?numberId():tag==='user-array'?[id]:[numberId()];
      else if(tag==='date'&&nativeKeys.date.has(key))value=block.date;
      else if(/^(start|end)-(iso|hm|hms|date|(?:local|utc)(?:T|Space)(?:Hm|Ms[1-6])?|milliseconds|seconds)$/.test(tag||'')){
        const [side,kind]=tag.split('-');if(!nativeKeys[side].has(key)&&!(side==='start'&&key==='date'&&kind!=='date'))throw Error('Neplatné mapování data.');
        value=kind==='iso'?new Date(nativeMeetingMoment(block,side)).toISOString():kind==='milliseconds'?nativeMeetingMoment(block,side):kind==='seconds'?nativeMeetingMoment(block,side)/1000:(/^(?:local|utc)/.test(kind))?(kind.startsWith('utc')?new Date(nativeMeetingMoment(block,side)).toISOString().slice(0,10):block.date)+(kind.includes('T')?'T':' ')+(kind.startsWith('utc')?new Date(nativeMeetingMoment(block,side)).toISOString().slice(11,16):block[side])+(kind.endsWith('Hm')?'':':00')+(kind.includes('Ms')?'.'+'0'.repeat(Number(kind.slice(-1))):''):kind==='date'?block.date:kind==='hm'?block[side]:block[side]+':00';
      }else if((tag==='duration'||tag==='duration-string')&&/^(duration|duration_minutes|length)$/.test(key))value=tag==='duration'?duration:String(duration);
      else if(tag==='constant'&&nativeKeys.constant.has(key))value=field.value;
      else throw Error('Neplatné pole naučené události.');
      payload[key]=value;
    }
    // Re-learn the generated request so edited/corrupt local profiles cannot copy unrelated data.
    if(profile.wrapper!=null&&!['data','event','calendar_event','availability','time_off','timeOff'].includes(profile.wrapper))throw Error('Neplatný obal požadavku.');
    const body=profile.wrapper?{[profile.wrapper]:payload}:payload;
    const expected=learnNativeMeetingProfile('https://api.fyzion.cz'+path,body,block,id,resources,profile.eventType);
    if(expected.path!==profile.path||expected.wrapper!==(profile.wrapper??null)||JSON.stringify(expected.fields)!==JSON.stringify(profile.fields))throw Error('Naučený formát je neplatný, proveďte naučení znovu.');
    return {url:'https://api.fyzion.cz'+path,payload:body};
  }
  async function synchronizeNativeMeeting(block,resources,profile,read,write,progress=()=>{},pause=()=>Promise.resolve()){
    const target=block.therapistIds===null?resources.map(r=>r.id):[...block.therapistIds];
    const ids=[...new Set(target)];if(!ids.length||ids.some(id=>!resources.some(r=>r.id===id)))throw Error('Terapeuti porady nejsou dostupní v aktuální pobočce.');
    // Prepare the full batch before the first write.
    const requests=ids.map(id=>[id,nativeMeetingRequest(profile,block,id,resources)]);
    let verified=[],failed=[],unattempted=[];
    for(const [index,[id,request]] of requests.entries()){
      progress(verified.length,ids.length,id);
      try{
        const before=await read(block,[id]);const matching=before.filter(e=>nativeMeetingEventMatches(e,block,id,profile.eventType));
        if(matching.length){verified.push({id,status:'existing'});continue;}
        // An event with the same exact title/time but a different type must be inspected manually.
        if(before.some(e=>nativeMeetingEventMatches(e,block,id)))throw Error('Stejná porada má jiný nativní typ; zkontrolujte ji ručně.');
        let writeError=null;
        try{await write(request);}catch(e){writeError=e;}
        let found=false;
        for(let attempt=0;attempt<3;attempt++){if(attempt)await pause();const after=await read(block,[id]);if(after.some(e=>nativeMeetingEventMatches(e,block,id,profile.eventType))){found=true;break;}}
        if(!found)throw Error(writeError?'Zápis nebyl potvrzen: '+writeError.message:'Serverová událost není po zápisu ověřena.');
        verified.push({id,status:'created'});
      }catch(e){failed.push({id,message:e.message});unattempted=requests.slice(index+1).map(([id])=>id);break;}
    }
    progress(verified.length,ids.length,null);
    return {verified,failed,unattempted,total:ids.length};
  }

  function voucherFirstBefore(enabled, date) {
    if (!enabled) return Infinity;
    const parsed = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(`${date}T12:00:00Z`) : NaN;
    if (!Number.isFinite(parsed) || date.startsWith('0000') || new Date(parsed).toISOString().slice(0, 10) !== date)
      throw Error('Vyberte platné datum v poli Vystavení FT poukazu.');
    // Exclusive midnight after the inclusive 40th calendar day (Prague time).
    const deadline = addDays(date, 41);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(deadline)) throw Error('Datum vystavení FT poukazu je mimo podporovaný rozsah.');
    return localMs(deadline, '00:00:00');
  }
  function voucherVisitStatus(issued,visitValue){
    const parse=value=>{
      const raw=String(value||'').trim();
      const match=/^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})$/.exec(raw);
      const date=match?`${match[3]}-${match[2].padStart(2,'0')}-${match[1].padStart(2,'0')}`:raw;
      const ms=/^\d{4}-\d{2}-\d{2}$/.test(date)?Date.parse(date+'T12:00:00Z'):NaN;
      return Number.isFinite(ms)&&!date.startsWith('0000')&&new Date(ms).toISOString().slice(0,10)===date?{date,ms}:null;
    };
    if(!issued)return{kind:'missing',text:'Vyplňte datum vystavení FT poukazu pro kontrolu 40denní lhůty.'};
    const start=parse(issued),visit=parse(visitValue);
    if(!start)return{kind:'invalid',text:'Datum vystavení FT poukazu není platné.'};
    if(!visit)return{kind:'invalid',text:'Zadejte platné datum návštěvy pro výpočet lhůty.'};
    const days=Math.round((visit.ms-start.ms)/86400000);
    if(days<0)return{kind:'before',days,text:`Návštěva je ${-days} dní před vystavením FT poukazu. Zkontrolujte data.`};
    if(days>40)return{kind:'late',days,remaining:40-days,text:`Od vystavení FT poukazu: ${days} dní. Lhůta 40 dní pro první návštěvu je překročena o ${days-40} dní.`};
    return{kind:'ok',days,remaining:40-days,text:`Od vystavení FT poukazu: ${days} dní z 40. ${days===40?'Poslední den lhůty první návštěvy.':`Do konce lhůty zbývá ${40-days} dní.`}`};
  }
  function rangeChunks(date, days) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isInteger(days) || days < 1 || days > 180)
      throw Error('Vyberte datum a rozsah 1–180 dní.');
    const chunks = [];
    for (let i = 0; i < days; i += 7) chunks.push({ from: localMs(addDays(date, i), '00:00:00'),
      to: localMs(addDays(date, Math.min(days, i + 7)), '00:00:00') });
    return chunks;
  }
  // FYZION_BLOCK_ALL_EXCEPT_OVERTIME_V1
  // Každá událost blokuje čas. Jediná výjimka: přesně pojmenovaný Přesčas
  // typu ExtraOfficeHours. Zachováváme příznaky a metadata ostatních událostí.
  function normalizeStrictAvailability(event) {
    if (event.extendedProps?.event_type !== 'ExtraOfficeHours') return event;
    if (normalize(event.title) === 'prescas') return event;
    return {...event, extendedProps:{...event.extendedProps, event_type:'time_off'}};
  }
  function availabilityOnly(values) {
    return values.map(normalizeStrictAvailability).map(e => ({ start: e.start, end: e.end, resourceId: e.resourceId,
      resourceIds: e.resourceIds, display: e.display, recurrence_settings: e.recurrence_settings,
      isLunch:isLunchEvent(e),extendedProps: { user_id: e.extendedProps?.user_id, event_type: e.extendedProps?.event_type } }));
  }
  async function loadRange({ date, days, resourceId, getEvents, check = () => {}, progress = () => {} }) {
    const chunks=rangeChunks(date,days),batches=new Array(chunks.length);
    const loaded=Date.now();let next=0,done=0,failure=null;
    progress(0,chunks.length);
    const worker=async()=>{
      while(!failure){
        const index=next++;if(index>=chunks.length)return;
        try{
          check();const body=await getEvents(chunks[index],resourceId);check();
          if(failure)return;
          batches[index]=availabilityOnly(arrayOf(body));progress(++done,chunks.length);
        }catch(error){failure=error;return;}
      }
    };
    await Promise.all(Array.from({length:Math.min(3,chunks.length)},worker));
    if(failure)throw failure;
    check();const events=batches.flat();
    if(Date.now()-loaded>=MAX_AGE)throw Error('Načtená data jsou příliš stará. Zopakujte hledání.');
    progress(chunks.length, chunks.length);
    return { events, from: chunks[0].from, to: chunks[chunks.length - 1].to, loaded };
  }
  function arrayOf(body) {
    if (Array.isArray(body)) return body;
    if (body && Array.isArray(body.results) && body.next === null &&
        (body.count === undefined || body.count === body.results.length)) return body.results;
    throw Error('Neznámý nebo stránkovaný formát odpovědi. Termíny nelze ověřit.');
  }
  function instant(value) {
    const match=typeof value==='string'&&/^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value);
    if(!match)throw Error('Událost nemá jednoznačný čas.');
    const day=Date.parse(match[1]+'T12:00:00Z');
    if(!Number.isFinite(day)||new Date(day).toISOString().slice(0,10)!==match[1])throw Error('Událost obsahuje neplatné datum.');
    const n = Date.parse(value);
    if (!Number.isFinite(n)) throw Error('Událost obsahuje neplatný čas.');
    return n;
  }
  function merge(items) {
    const out = [];
    for (const [a, b] of items.sort((x, y) => x[0] - y[0])) {
      const last = out[out.length - 1];
      if (last && a <= last[1]) last[1] = Math.max(last[1], b);
      else out.push([a, b]);
    }
    return out;
  }
  const normalize = text => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/["']/g, '').trim();
  // Branch filters are now native to Fyzion. All non-overtime events remain busy.
  function isUnavailableEvent(event){return isLunchEvent(event)||event.extendedProps?.event_type==='ExtraOfficeHours'&&Object.hasOwn(event,'title')&&normalize(event.title)!=='prescas';}
  function isLunchEvent(event){
    return event.isLunch===true||/(^|[^a-z0-9])obed(?=$|[^a-z0-9])/.test(normalize(event.title));
  }
  const monthNames = ['leden', 'unor', 'brezen', 'duben', 'kveten', 'cerven', 'cervenec', 'srpen', 'zari', 'rijen', 'listopad', 'prosinec'];
  const englishMonths = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  function pickerPeriod(picker) {
    const nav = picker.querySelector('.q-date__navigation');
    if (!nav) throw Error('Výběr data nemá ovládání měsíce.');
    const texts = [...nav.querySelectorAll('button')].map(b => normalize(b.textContent));
    const month = texts.map(t => Math.max(monthNames.indexOf(t), englishMonths.indexOf(t))).find(m => m >= 0);
    const years = texts.filter(t => /^\d{4}$/.test(t));
    if (month === undefined || years.length !== 1) throw Error('Nerozpoznaný měsíc nebo rok ve výběru data.');
    return Number(years[0]) * 12 + month;
  }
  async function waitFor(read, message, timeout = TIMEOUTS.control) {
    const until = Date.now() + timeout;
    while (Date.now() < until) {
      const value = read();
      if (value) return value;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw Error(message);
  }
  async function choosePickerDate(picker, date) {
    const [year, month, day] = date.split('-').map(Number), target = year * 12 + month - 1;
    for (let step = 0; step < 120; step++) {
      const current = pickerPeriod(picker);
      if (current === target) {
        const buttons = [...picker.querySelectorAll('.q-date__calendar-item--in button')].filter(b => b.textContent.trim() === String(day));
        if (buttons.length !== 1 || buttons[0].disabled || buttons[0].getAttribute('aria-disabled') === 'true')
          throw Error('Požadovaný den nelze ve výběru data zvolit.');
        buttons[0].click();
        return;
      }
      const next = current < target;
      const labels = next ? ['pristi mesic', 'next month'] : ['predchozi mesic', 'previous month'];
      const arrows = [...picker.querySelectorAll('.q-date__navigation button')].filter(b => labels.includes(normalize(b.getAttribute('aria-label'))));
      if (arrows.length !== 1 || arrows[0].disabled) throw Error('Nelze přepnout měsíc ve výběru data.');
      arrows[0].click();
      await waitFor(() => pickerPeriod(picker) !== current, 'Výběr data nereaguje na přepnutí měsíce.');
      // Nechat doběhnout animaci, aby čísla dnů patřila novému měsíci.
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    throw Error('Termín je příliš daleko od otevřeného kalendáře.');
  }
  function workRules(resource) {
    const name=String(resource.title||resource.id||'Terapeut');
    if(!Array.isArray(resource.businessHours))throw Error(`${name}: chybí pracovní rozvrh.`);
    const rules=[];
    for(const rule of resource.businessHours){
      if(!rule||!Array.isArray(rule.daysOfWeek))throw Error(`${name}: neočekávaný seznam pracovních dnů (${JSON.stringify(rule?.daysOfWeek)??'chybí'}).`);
      if(!rule.daysOfWeek.length)continue;
      const days=rule.daysOfWeek.map(d=>typeof d==='string'&&/^[0-6]$/.test(d)?Number(d):d);
      if(days.some(d=>!Number.isInteger(d)||d<0||d>6))throw Error(`${name}: neplatné dny pracovního rozvrhu (${JSON.stringify(rule.daysOfWeek).slice(0,100)}).`);
      rules.push({...rule,daysOfWeek:days});
    }
    return rules;
  }
  function validatePatientPreferences(prefs){
    if(!prefs||!Array.isArray(prefs.days)||!prefs.days.length||prefs.days.some(d=>!Number.isInteger(d)||d<0||d>6))throw Error('V možnostech pacienta vyberte alespoň jeden platný den.');
    for(const value of [prefs.from,prefs.to])if(typeof value!=='string'||value!==''&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(value))throw Error('Neplatný čas v možnostech pacienta.');
    if(prefs.from&&prefs.to&&prefs.from>=prefs.to)throw Error('Čas Od musí být dříve než Do.');
    return{days:[...new Set(prefs.days)],from:prefs.from,to:prefs.to};
  }
  function extraOfficePeriods(resource, events, from, to, blocking) {
    const periods=[];
    for(const e of events){
      if(e.extendedProps?.event_type!=='ExtraOfficeHours'||isUnavailableEvent(e,blocking))continue;
      const ids=Array.isArray(e.resourceIds)?e.resourceIds:[e.resourceId||e.extendedProps?.user_id];
      if(!ids.length||ids.some(id=>typeof id!=='string'||!id))throw Error('Nepravidelnou pracovní dobu nelze přiřadit terapeutovi.');
      if(!ids.includes(resource.id))continue;
      const start=instant(e.start),end=instant(e.end);
      if(start>=end)throw Error('Nepravidelná pracovní doba má neplatnou délku.');
      const a=Math.max(from,start),b=Math.min(to,end);
      if(a<b)periods.push([a,b]);
    }
    return periods;
  }
  function patientAllows(slot,prefs){
    if(!prefs)return true;
    const start=parts(slot.start),end=parts(slot.end),day=new Date(start.date+'T12:00:00Z').getUTCDay();
    if(!prefs.days.includes(day)||parts(slot.end-1).date!==start.date)return false;
    const seconds=time=>{const [h,m,s=0]=time.split(':').map(Number);return h*3600+m*60+s;};
    const endSeconds=end.date===start.date?seconds(end.time):86400;
    return seconds(start.time)>=(prefs.from?seconds(prefs.from):0)&&endSeconds<=(prefs.to?seconds(prefs.to):86400);
  }
  function findSlots({ resource, events, from, to, duration, now = Date.now(), limit = 150, patientPreferences=null, includeOvertime=true, blocking }) {
    if(patientPreferences)patientPreferences=validatePatientPreferences(patientPreferences);
    if (!Number.isInteger(duration) || duration < 1 || duration > 480) throw Error('Délka musí být 1–480 minut.');
    if (!(from < to) || to - from > 180 * 86400000 + 3600000) throw Error('Podporované období je nejvýše 180 dnů.');
    if (!Array.isArray(resource.businessHours)) throw Error('Chybí pracovní rozvrh terapeuta.');
    const rules = workRules(resource);
    for (const r of rules) {
      if (!r || Object.keys(r).some(k => !['daysOfWeek', 'startTime', 'endTime', 'resourceId'].includes(k)))
        throw Error('Pracovní rozvrh obsahuje neověřená omezení.');
      if (!Array.isArray(r.daysOfWeek) || !r.daysOfWeek.length || r.daysOfWeek.some(d => !Number.isInteger(d) || d < 0 || d > 6))
        throw Error('Neplatné dny pracovního rozvrhu.');
      if (![r.startTime, r.endTime].every(t => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(t)))
        throw Error('Nepodporovaný čas pracovního rozvrhu.');
      if (r.resourceId && r.resourceId !== resource.id) throw Error('Rozvrh neodpovídá terapeutovi.');
      if (r.startTime >= r.endTime) throw Error('Noční nebo nulová směna zatím není podporována.');
    }
    const work = includeOvertime?extraOfficePeriods(resource,events,from,to,blocking):[];
    const busy = [...czHolidayBusy(from,to),...meetingBusy(resource.id,from,to,meetingRules(blocking)).map(b=>[b.from,b.to])];
    for (const e of events) {
      const ids = Array.isArray(e.resourceIds) ? e.resourceIds : [e.resourceId || e.extendedProps?.user_id];
      if (!ids.length || ids.some(id => typeof id !== 'string' || !id)) throw Error('Některé události nelze přiřadit terapeutovi.');
      if (!ids.includes(resource.id)) continue;
      if (e.extendedProps?.event_type === 'ExtraOfficeHours'&&!isUnavailableEvent(e,blocking)) continue;
      if (e.display === 'inverse-background' || e.recurrence_settings && (!e.start || !e.end))
        throw Error('Událost obsahuje nepodporované pravidlo dostupnosti.');
      const a = instant(e.start), b = instant(e.end);
      if (a >= b) throw Error('Událost má neplatnou délku.');
      busy.push([a, b]); // Každý záznam blokuje čas, bez ohledu na typ, barvu či kapacitu.
    }
    const blocked = merge(busy);
    for (let date = parts(from).date; localMs(date, '00:00:00') < to; date = nextDay(date)) {
      const dow = new Date(`${date}T12:00:00Z`).getUTCDay();
      for (const r of rules.filter(r => r.daysOfWeek.includes(dow))) {
        const a = Math.max(from, localMs(date, r.startTime));
        const b = Math.min(to, localMs(date, r.endTime));
        if (a < b) work.push([a, b]);
      }
    }
    const output = [];
    let more = false,blockedIndex=0;
    for (const [a, b] of merge(work)) {
      for (let start = Math.ceil(Math.max(a, now) / (15 * MIN)) * 15 * MIN; start + duration * MIN <= b; start += 15 * MIN) {
        const end = start + duration * MIN;
        while(blockedIndex<blocked.length&&blocked[blockedIndex][1]<=start)blockedIndex++;
        const collision=blockedIndex<blocked.length&&blocked[blockedIndex][0]<end;
        if (!collision&&patientAllows({start,end},patientPreferences)) {
          if (output.length === limit) { more = true; break; }
          output.push({ start, end });
        }
      }
      if (more) break;
    }
    return { slots: output, more };
  }
  function findAllSlots({ resources, events, from, to, duration, now = Date.now(), limit = 10000, patientPreferences=null, includeOvertime=true, blocking }) {
    const slots = [], ids = new Set();
    const byResource=new Map(resources.map(r=>[r?.id,[]]));
    if(resources.length)for(const event of events){
      const eventIds=Array.isArray(event.resourceIds)?event.resourceIds:[event.resourceId||event.extendedProps?.user_id];
      if(!eventIds.length||eventIds.some(id=>typeof id!=='string'||!id))throw Error('Některé události nelze přiřadit terapeutovi.');
      for(const id of new Set(eventIds))byResource.get(id)?.push(event);
    }
    let more = false;
    for (const resource of resources) {
      if (!resource || typeof resource.id !== 'string' || !resource.id || ids.has(resource.id)) throw Error('Neplatný seznam terapeutů.');
      ids.add(resource.id);
      let result;
      try { result = findSlots({ resource, events:byResource.get(resource.id), from, to, duration, now, limit, patientPreferences, includeOvertime, blocking }); }
      catch (e) { throw Error(`${resource.title || 'Terapeut'}: ${e.message}`); }
      more ||= result.more;
      slots.push(...result.slots.map(slot => ({ ...slot, resourceId: resource.id, title: String(resource.title || 'Terapeut') })));
    }
    slots.sort((a, b) => a.start - b.start || a.title.localeCompare(b.title, 'cs') || a.resourceId.localeCompare(b.resourceId));
    return { slots: slots.slice(0, limit), more: more || slots.length > limit };
  }
  const PLUS_TIME_CSS = "/* Fyzion: casy pod udalostmi a nepruhlednym volnem.\n   Zkusebni varianta pro osu 00:00-24:00 po 15 minutach.\n   Pridat do existujiciho stylu omezeneho na web Fyzionu. */\n.fc:has(.fc-timegrid-slots tr:first-child [data-time=\"00:00:00\"]):has(.fc-timegrid-slots tr:last-child [data-time=\"23:45:00\"]):has(.fc-timegrid-slots tr:nth-child(96):last-child) .fc-timegrid-col:not(.fc-timegrid-axis) .fc-timegrid-col-frame::before {\n  content: \"\";\n  position: absolute;\n  inset: 0;\n  z-index: 0;\n  pointer-events: none;\n  background-image: url(\"data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%22240%22%20height%3D%222765%22%20viewBox%3D%220%200%20240%202765%22%20preserveAspectRatio%3D%22none%22%3E%3Cg%20font-family%3D%22Arial%2Csans-serif%22%20font-size%3D%2210%22%20fill%3D%22%23777777%22%3E%3Ctext%20x%3D%226%22%20y%3D%2212%22%3E00%3A00%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%2240.802%22%3E00%3A15%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%2269.604%22%3E00%3A30%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%2298.406%22%3E00%3A45%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%22127.208%22%3E01%3A00%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%22156.01%22%3E01%3A15%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%22184.812%22%3E01%3A30%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%22213.615%22%3E01%3A45%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%22242.417%22%3E02%3A00%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%22271.219%22%3E02%3A15%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%22300.021%22%3E02%3A30%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%22328.823%22%3E02%3A45%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%22357.625%22%3E03%3A00%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%22386.427%22%3E03%3A15%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%22415.229%22%3E03%3A30%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%22444.031%22%3E03%3A45%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%22472.833%22%3E04%3A00%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%22501.635%22%3E04%3A15%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%22530.437%22%3E04%3A30%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%22559.24%22%3E04%3A45%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%22588.042%22%3E05%3A00%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%22616.844%22%3E05%3A15%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%22645.646%22%3E05%3A30%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%22674.448%22%3E05%3A45%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%22703.25%22%3E06%3A00%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%22732.052%22%3E06%3A15%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%22760.854%22%3E06%3A30%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%22789.656%22%3E06%3A45%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%22818.458%22%3E07%3A00%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%22847.26%22%3E07%3A15%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%22876.062%22%3E07%3A30%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%22904.865%22%3E07%3A45%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%22933.667%22%3E08%3A00%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%22962.469%22%3E08%3A15%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%22991.271%22%3E08%3A30%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%221020.073%22%3E08%3A45%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%221048.875%22%3E09%3A00%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%221077.677%22%3E09%3A15%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%221106.479%22%3E09%3A30%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%221135.281%22%3E09%3A45%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%221164.083%22%3E10%3A00%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%221192.885%22%3E10%3A15%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%221221.687%22%3E10%3A30%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%221250.49%22%3E10%3A45%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%221279.292%22%3E11%3A00%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%221308.094%22%3E11%3A15%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%221336.896%22%3E11%3A30%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%221365.698%22%3E11%3A45%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%221394.5%22%3E12%3A00%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%221423.302%22%3E12%3A15%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%221452.104%22%3E12%3A30%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%221480.906%22%3E12%3A45%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%221509.708%22%3E13%3A00%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%221538.51%22%3E13%3A15%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%221567.312%22%3E13%3A30%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%221596.115%22%3E13%3A45%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%221624.917%22%3E14%3A00%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%221653.719%22%3E14%3A15%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%221682.521%22%3E14%3A30%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%221711.323%22%3E14%3A45%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%221740.125%22%3E15%3A00%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%221768.927%22%3E15%3A15%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%221797.729%22%3E15%3A30%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%221826.531%22%3E15%3A45%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%221855.333%22%3E16%3A00%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%221884.135%22%3E16%3A15%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%221912.937%22%3E16%3A30%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%221941.74%22%3E16%3A45%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%221970.542%22%3E17%3A00%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%221999.344%22%3E17%3A15%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%222028.146%22%3E17%3A30%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%222056.948%22%3E17%3A45%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%222085.75%22%3E18%3A00%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%222114.552%22%3E18%3A15%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%222143.354%22%3E18%3A30%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%222172.156%22%3E18%3A45%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%222200.958%22%3E19%3A00%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%222229.76%22%3E19%3A15%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%222258.562%22%3E19%3A30%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%222287.365%22%3E19%3A45%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%222316.167%22%3E20%3A00%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%222344.969%22%3E20%3A15%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%222373.771%22%3E20%3A30%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%222402.573%22%3E20%3A45%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%222431.375%22%3E21%3A00%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%222460.177%22%3E21%3A15%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%222488.979%22%3E21%3A30%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%222517.781%22%3E21%3A45%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%222546.583%22%3E22%3A00%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%222575.385%22%3E22%3A15%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%222604.187%22%3E22%3A30%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%222632.99%22%3E22%3A45%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%222661.792%22%3E23%3A00%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%222690.594%22%3E23%3A15%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%222719.396%22%3E23%3A30%3C%2Ftext%3E%3Ctext%20x%3D%226%22%20y%3D%222748.198%22%3E23%3A45%3C%2Ftext%3E%3C%2Fg%3E%3C%2Fsvg%3E\");\n  background-repeat: no-repeat;\n background-size: 240px 100%;\nbackground-position: left top;\n}";
  const PLUS_VERSION = '2.1.4';
  const PLUS_KEY = 'fyzion-plus-preferences-v1';
  const PLUS_DEFAULTS = Object.freeze({rangeExpanded:true,nearestVisit:true,voucherCounter:true,therapistAutoHide:true,calendarWeekLabel:true,includeOvertime:true,firstWithin40:false,seriesModule:false,seriesCount:5,seriesSingle:true,therapistsModule:true,bookingModule:true,hideNativeVisitButton:false,showPreparationMessages:true,contrast:true,hidePopup:true,timeLabels:true,hideVisitStatus:true,insuranceCodes:true,hatch:true,cashHighlight:true,
    offColor:'#bfc3ca',hatchColor:'#b9ddf5',cashColor:'#ffe0a3',duration:30,days:90,position:null,meetingBlocks:Object.freeze([])});
  function validatePreferences(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('Neplatné nastavení.');
    // Starší exporty mohou obsahovat rozestup; nově výpočet neomezuje.
    const {seriesSpacing:legacySpacing,nativeTherapistPicker:legacyNativePicker,blockTs:legacyTs,blockBorovany:legacyBorovany,...current}=input;
    if (Object.keys(current).some(k => !Object.hasOwn(PLUS_DEFAULTS,k))) throw Error('Soubor obsahuje neznámé nastavení.');
    const out = {...PLUS_DEFAULTS,...current};
    for (const k of ['rangeExpanded','nearestVisit','voucherCounter','therapistAutoHide','calendarWeekLabel','includeOvertime','firstWithin40','seriesModule','seriesSingle','therapistsModule','bookingModule','hideNativeVisitButton','showPreparationMessages','contrast','hidePopup','timeLabels','hideVisitStatus','insuranceCodes','hatch','cashHighlight']) if (typeof out[k] !== 'boolean') throw Error('Neplatný přepínač nastavení.');
    if(!Number.isInteger(out.seriesCount)||out.seriesCount<1||out.seriesCount>30)throw Error('Počet termínů musí být 1–30.');
    for (const k of ['offColor','hatchColor','cashColor']) if (!/^#[0-9a-f]{6}$/i.test(out[k])) throw Error('Neplatná barva.');
    if (![15,30,45,60].includes(out.duration) || !Number.isInteger(out.days) || out.days<1 || out.days>180) throw Error('Neplatná délka nebo rozsah hledání.');
    if (out.position !== null && (typeof out.position !== 'object' || Array.isArray(out.position) ||
      Object.keys(out.position).sort().join(',') !== 'x,y' || ![out.position.x,out.position.y].every(v=>Number.isFinite(v)&&v>=0&&v<=100000))) throw Error('Neplatná poloha panelu.');
    out.meetingBlocks=validateMeetingBlocks(out.meetingBlocks);
    return out;
  }
  const MODULE_KEYS=Object.freeze({
    report:'fyzion-plus-report-print-v1',ft:'fyzion-plus-ft-overview-v1',
    therapist:'fyzion-plus-quick-nearest-therapist-v1',collapsed:'fyzion-plus-quick-nearest-collapsed-v2',
    enabled:'fyzion-plus-quick-nearest-enabled-v2',filter:'fyzion-plus-quick-nearest-filter-v3'
  });
  function validateModuleSettings(input){
    if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Neplatné nastavení modulů.');
    const {report,ft,quick}=input;
    if(!report||typeof report.enabled!=='boolean'||typeof report.cleanEditor!=='boolean'||![9,9.5,10,10.5,11,12].includes(report.size))throw Error('Neplatné nastavení tisku.');
    if(!ft||typeof ft.count!=='boolean'||typeof ft.deadline!=='boolean')throw Error('Neplatné nastavení FT poukazů.');
    if(!quick||typeof quick.therapist!=='string'||!quick.therapist.trim()||quick.therapist.length>200||typeof quick.collapsed!=='boolean'||typeof quick.enabled!=='boolean')throw Error('Neplatné nastavení rychlého hledání.');
    return{report:{enabled:report.enabled,size:report.size,cleanEditor:report.cleanEditor},ft:{count:ft.count,deadline:ft.deadline},
      quick:{therapist:quick.therapist,collapsed:quick.collapsed,enabled:quick.enabled,filter:validatePatientPreferences(quick.filter)}};
  }
  function readModuleSettings(storage){
    const get=key=>{try{return storage.getItem(key);}catch(_){return null;}};
    const json=key=>{try{return JSON.parse(get(key)||'null');}catch(_){return null;}};
    let report={enabled:true,size:10.5,cleanEditor:true},ft={count:true,deadline:true},quick={therapist:'__all__',collapsed:false,enabled:true,filter:{days:[0,1,2,3,4,5,6],from:'',to:''}};
    const r=json(MODULE_KEYS.report),f=json(MODULE_KEYS.ft),q=json(MODULE_KEYS.filter),id=get(MODULE_KEYS.therapist);
    if(r&&typeof r.enabled==='boolean'&&[9,9.5,10,10.5,11,12].includes(r.size))report={enabled:r.enabled,size:r.size,cleanEditor:r.cleanEditor!==false};
    if(f&&typeof f.count==='boolean'&&typeof f.deadline==='boolean')ft={count:f.count,deadline:f.deadline};
    if(typeof id==='string'&&id.trim()&&id.length<=200)quick.therapist=id;
    quick.collapsed=get(MODULE_KEYS.collapsed)==='1';quick.enabled=get(MODULE_KEYS.enabled)!=='0';
    if(q)try{quick.filter=validatePatientPreferences(q);}catch(_){}
    return validateModuleSettings({report,ft,quick});
  }
  function moduleSettingEntries(input){
    const m=validateModuleSettings(input);
    return[[MODULE_KEYS.report,JSON.stringify(m.report)],[MODULE_KEYS.ft,JSON.stringify(m.ft)],[MODULE_KEYS.therapist,m.quick.therapist],
      [MODULE_KEYS.collapsed,m.quick.collapsed?'1':'0'],[MODULE_KEYS.enabled,m.quick.enabled?'1':'0'],[MODULE_KEYS.filter,JSON.stringify(m.quick.filter)]];
  }
  function writeSettingsAtomically(storage,entries){
    const before=entries.map(([key])=>[key,storage.getItem(key)]);
    try{for(const [key,value]of entries)storage.setItem(key,value);}
    catch(e){for(const [key,value]of before)try{if(value===null)storage.removeItem(key);else storage.setItem(key,value);}catch(_){}
      throw Error('Import se nepodařilo uložit. Zkontrolujte úložiště prohlížeče.');}
  }
  function recoverStoredPreferences(raw){
    let stored;
    try{stored=JSON.parse(raw||'{}');}catch(_){return{settings:validatePreferences({}),warning:'Uložené nastavení je poškozené. Ověřte zejména blokace porad a obnovte zálohu.'};}
    if(!stored||typeof stored!=='object'||Array.isArray(stored))return{settings:validatePreferences({}),warning:'Uložené nastavení je poškozené. Ověřte blokace porad.'};
    if(!Object.hasOwn(stored,'rangeExpanded')&&stored.days===40)stored.days=90;
    try{return{settings:validatePreferences(stored),warning:''};}catch(_){}
    const recovered={},invalid=[];
    for(const key of Object.keys(PLUS_DEFAULTS)){
      if(!Object.hasOwn(stored,key))continue;
      try{recovered[key]=validatePreferences({[key]:stored[key]})[key];}
      catch(_){
        invalid.push(key);
        if(key==='meetingBlocks'&&Array.isArray(stored[key])){
          const valid=[];
          for(const row of stored[key].slice(0,100))try{const b=validateMeetingBlocks([row])[0];if(!valid.some(x=>x.id===b.id))valid.push(b);}catch(_){}
          recovered.meetingBlocks=valid;
        }
      }
    }
    const warning=invalid.length?'Nastavení obsahovalo neplatné položky: '+invalid.join(', ')+'. Platné hodnoty a platné blokace byly zachovány. Zkontrolujte blokace/import zálohy.':'Starší nebo neznámé položky byly bezpečně vynechány.';
    return{settings:validatePreferences(recovered),warning};
  }

  function validateBundle(body) {
    if (!body || body.app !== 'Fyzion+' || body.schema !== 1) throw Error('Vyberte export nastavení Fyzion+.');
    if (!Array.isArray(body.hiddenTherapistIds) || body.hiddenTherapistIds.length>1000 ||
      body.hiddenTherapistIds.some(id=>typeof id!=='string'||!id||id.length>200)) throw Error('Neplatný seznam terapeutů.');
    return {settings:validatePreferences(body.settings), hiddenTherapistIds:[...new Set(body.hiddenTherapistIds)],moduleSettings:body.moduleSettings===undefined?null:validateModuleSettings(body.moduleSettings)};
  }
  // Read assigned tags only; event titles and notes must never trigger highlighting.
  function hasCashTag(event) {
    const cash = tag => typeof tag?.name === 'string' && tag.name.normalize('NFC').trim().toLocaleUpperCase('cs-CZ') === 'KEŠ';
    if ([...event.querySelectorAll('.tag-pill__text')].some(node => cash({name:node.textContent}))) return true;
    // TagsList may collapse tags behind +N. Read its existing Vue props without fetching or changing them.
    for (const node of event.querySelectorAll('.object-tags,.tags-list')) {
      let component=node.__vueParentComponent;
      for(let depth=0;component&&depth<4;depth++,component=component.parent){
        const props=component.props;
        if(Array.isArray(props?.tags)&&props.tags.some(cash))return true;
        if(Array.isArray(props?.tagSources)&&props.tagSources.some(source=>Array.isArray(source?.tags)&&source.tags.some(cash)))return true;
      }
    }
    return false;
  }
  function insuranceCode(value){
    const s=String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
    const rules=[['111',/\bvzp\b|\bvseobecna zdravotni pojistovna\b/],['201',/\bvozp\b|\bvojenska\b/],['205',/\bcpzp\b|\bceska prumyslova\b/],['207',/\bozp\b|\boborova\b/],['209',/\bzps\b|\bskoda\b/],['211',/\bzpmv(?:cr)?\b|\bzp mv(?: cr)?\b|\bministerstva vnitra\b/],['213',/\brbp\b|\brevirni bratr ska\b|\brevirni bratr ska pokladna\b|\brevirni bratrska\b/]];
    const matches=rules.filter(([code,pattern])=>pattern.test(s)||new RegExp('(?:^| )'+code+'(?: |$)').test(s));
    return matches.length===1?matches[0][0]:null;
  }
  const insuranceEdits=new Map();
  function syncInsuranceCodes(settings,scope=document){
    const cells=new Set();
    if(settings.insuranceCodes&&/^\/patients\/?$/.test(location.pathname)){
      for(const table of scope.querySelectorAll('table')){
        const headers=[...table.querySelectorAll('thead tr:last-child th')];
        const header=headers.find(h=>/^pojistovn(?:a|y)$/.test(h.textContent.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase()));
        if(!header)continue;
        for(const row of table.querySelectorAll('tbody tr')){const cell=row.cells[header.cellIndex];if(cell&&cell.colSpan===1)cells.add(cell);}
      }
    }
    for(const [cell,edit] of insuranceEdits){
      if(cells.has(cell)&&edit.node.isConnected&&cell.contains(edit.node)&&edit.node.data===edit.code&&cell.textContent.trim()===edit.code)continue;
      if(edit.node.data===edit.code&&cell.contains(edit.node))edit.node.data=edit.original;
      if(cell.getAttribute('title')===edit.label){if(edit.title===null)cell.removeAttribute('title');else cell.setAttribute('title',edit.title);}
      insuranceEdits.delete(cell);
    }
    for(const cell of cells){
      if(insuranceEdits.has(cell)||cell.querySelector('input,select,textarea,button,a,[contenteditable=true]'))continue;
      const walker=cell.ownerDocument.createTreeWalker(cell,4),nodes=[];let node;
      while((node=walker.nextNode()))if(node.data.trim())nodes.push(node);
      if(nodes.length!==1)continue;
      node=nodes[0];const original=node.data,label=original.trim(),code=insuranceCode(label);
      if(!code||label===code)continue;
      insuranceEdits.set(cell,{node,original,label,code,title:cell.getAttribute('title')});
      cell.setAttribute('title',label);node.data=code;
    }
  }
  function syncCashEvents(settings, scope=document) {
    for(const event of scope.querySelectorAll('.fc-event')){
      const marked=settings.cashHighlight&&hasCashTag(event);
      if(event.classList.contains('fyzion-plus-cash-event')!==marked)event.classList.toggle('fyzion-plus-cash-event',marked);
    }
  }
  // Client visits: only inspect visible visit tables, never modify server data.
  function visitRowTime(text, now=Date.now()) {
    const m=String(text).match(/\b(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})\b|\b(\d{4})-(\d{2})-(\d{2})\b/);
    if(!m)return null;
    const date=m[4]?`${m[4]}-${m[5]}-${m[6]}`:`${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`;
    const t=String(text).slice(m.index+m[0].length).match(/^\s*(?:[,·–-]\s*)?(\d{1,2}):(\d{2})\b/);
    if(!t&&date<parts(now).date)return null;
    try{const ms=localMs(date,t?`${t[1].padStart(2,'0')}:${t[2]}:00`:'23:59:59');return ms>=now?ms:null;}catch(_){return null;}
  }
  function nearestVisitRow(rows,now=Date.now()) {
    let best=null;
    for(const row of rows){
      const text=row.textContent||'';
      if(/\b(?:zrušen[áéýaoy]?|stornován[áéýaoy]?|nedostavil[aa]?|nepřišel|nepřišla)\b/iu.test(text.normalize('NFC')) || /zrušen|stornován/i.test(text))continue;
      const cells=[...row.querySelectorAll('td,[role="cell"]')];
      const time=visitRowTime(cells.map(c=>c.innerText||c.textContent).join(' '),now);
      if(time!==null&&(!best||time<best.time))best={row,time};
    }
    return best?.row||null;
  }
  function installNearestVisit(getSettings){
    const cls='fyzion-plus-nearest-visit';let context='',marked=null,queued=false,job=0,started=false,internal=false, running=false, blocked=false, foundTime=null;
    const style=document.createElement('style');style.textContent=`.${cls}>td,.${cls}>[role="cell"]{background:#e2f5e9!important;color:#163d2b!important}.${cls}>:first-child{box-shadow:inset 4px 0 #24965a}`;document.head.append(style);
    const visible=n=>!!n?.getClientRects().length&&getComputedStyle(n).visibility!=='hidden'&&!n.closest('[aria-hidden="true"], [hidden]');
    const clean=t=>String(t||'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    function active(){
      const patient=patientCardKey(location.pathname);if(!patient||/\/new\/?$/.test(location.pathname))return '';
      const tab=[...document.querySelectorAll('[role="tab"],.q-tab,a')].find(n=>visible(n)&&clean(n.textContent)==='navstevy'&&n.matches('[aria-selected="true"],.q-tab--active,.router-link-active,[aria-current="page"]'));
      return (tab||/\/(?:visits|appointments)\/?$/i.test(location.pathname))?patient:'';
    }
    function table(){const ts=[...document.querySelectorAll('table,[role="table"],[role="grid"]')].filter(visible).filter(t=>{const h=clean([...t.querySelectorAll('th,[role="columnheader"]')].map(n=>n.textContent).join(' '));return /datum|termin|cas|zacatek/.test(h)&&/terapeut|sluzba|navstev|stav|mistnost|vykon/.test(h);});return ts.length===1?ts[0]:null;}
    function rows(t){return [...t.querySelectorAll('tbody tr,[role="row"]')].filter(r=>visible(r)&&r.querySelector('td,[role="cell"]'));}
    function rowText(r){return [...r.querySelectorAll('td,[role="cell"]')].map(c=>c.innerText||c.textContent).join(' ');}
    function pager(t){
      for(let root=t.parentElement,depth=0;root&&depth<8;root=root.parentElement,depth++){
        const nodes=[...root.querySelectorAll('span,div,p')].filter(n=>visible(n)&&/^\s*\d+\s*\/\s*\d+\s*$/.test(n.textContent));
        for(const n of nodes){const m=n.textContent.match(/(\d+)\s*\/\s*(\d+)/);for(let p=n.parentElement;p&&root.contains(p);p=p.parentElement){
          const buttons=[...p.querySelectorAll('button,[role="button"]')].filter(visible);const before=buttons.filter(b=>b.compareDocumentPosition(n)&4),after=buttons.filter(b=>n.compareDocumentPosition(b)&4);
          if(before.length&&after.length)return {page:+m[1],total:+m[2],prev:before.at(-1),next:after[0],root:p,scope:root};if(p===root)break;
        }}
      }return null;
    }
    function clear(){if(marked){marked.classList.remove(cls);marked.removeAttribute('data-fyzion-nearest');if(marked.title==='Nejbližší návštěva')marked.removeAttribute('title');}marked=null;}
    let panel=null, hideTimer=null;
    function progress(message,done=false){
      clearTimeout(hideTimer);
      if(!panel){panel=document.createElement('div');panel.style.cssText='position:fixed;top:76px;right:20px;z-index:2147483640;width:280px;padding:12px 14px;background:#fff;color:#194438;border:1px solid #b8d9cb;border-radius:9px;box-shadow:0 4px 18px #0002;font:13px system-ui';panel.innerHTML='<div style="display:flex;align-items:center;gap:8px"><span data-message style="flex:1"></span><button type="button" style="border:0;background:transparent;color:inherit;cursor:pointer;font-size:18px" aria-label="Zastavit hledání">×</button></div><progress style="width:100%;height:8px;accent-color:#24965a;margin-top:8px"></progress>';panel.querySelector('button').onclick=()=>{job++;running=false;blocked=true;hideProgress();};document.body.append(panel);}
      panel.querySelector('[data-message]').textContent=message;const bar=panel.querySelector('progress');if(done){bar.max=1;bar.value=1;hideTimer=setTimeout(hideProgress,2200);}else bar.removeAttribute('value');
    }
    function hideProgress(){clearTimeout(hideTimer);panel?.remove();panel=null;}
    const sleep=ms=>new Promise(r=>setTimeout(r,ms));
    const valid=id=>id===job&&getSettings().nearestVisit&&active()===context;
    const signature=t=>rows(t).map(rowText).join('\n');
    async function move(dir,id){const t=table(),p=t&&pager(t);if(!p||!valid(id))return false;const b=p[dir],target=p.page+(dir==='next'?1:-1),old=signature(t);if(!b||b.disabled||b.getAttribute('aria-disabled')==='true')return false;
      internal=true;try{b.click();}finally{internal=false;}
      let last='',stable=0;for(let i=0;i<100&&valid(id);i++){await sleep(50);const nt=table(),np=nt&&pager(nt);if(!nt||np?.page!==target||nt.closest('[aria-busy="true"]'))continue;const s=signature(nt);if(!s||s===old){stable=0;continue;}if(s===last)stable++;else{last=s;stable=0;}if(stable>=1)return true;}return false;
    }
    // Increase page size through the native control, if the table exposes one.
    async function expandPage(id){
      const t=table(),p=t&&pager(t);if(!p||p.total<=1)return false;
      const controls=[...p.scope.querySelectorAll('select,[role="combobox"],.q-select,.v-select,[aria-haspopup="listbox"]')].filter(n=>visible(n)&&n.compareDocumentPosition(p.prev)&4);
      const control=controls.find(n=>n.matches('select')? [...n.options].filter(o=>/^\d+$/.test(o.textContent.trim())).length>=2:/^\s*\d+\s*(?:arrow_drop_down|expand_more)?\s*$/.test(n.innerText||n.textContent));
      if(!control)return false;
      const old=signature(t);let chosen=false;
      if(control.matches('select')){const opts=[...control.options].filter(o=>/^\d+$/.test(o.textContent.trim())&&!o.disabled);opts.sort((a,b)=>+b.textContent-+a.textContent);if(opts[0]&&control.value!==opts[0].value){control.value=opts[0].value;control.dispatchEvent(new Event('change',{bubbles:true}));chosen=true;}}
      else {
        const selector='[role="option"],.q-menu .q-item,.v-overlay .v-list-item';const existing=new Set([...document.querySelectorAll(selector)].filter(visible));
        control.click();let opts=[];for(let i=0;i<12&&valid(id);i++){await sleep(50);opts=[...document.querySelectorAll(selector)].filter(n=>visible(n)&&!existing.has(n)&&/^\d+$/.test((n.innerText||n.textContent).trim())&&!n.matches('[aria-disabled="true"],.disabled'));if(opts.length>=2)break;}
        if(!valid(id))return false;
        opts.sort((a,b)=>+b.textContent.trim()-+a.textContent.trim());if(opts.length>=2){opts[0].click();chosen=true;}else{control.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));return false;}
      }
      if(!chosen)return false;
      let last='',stable=0;for(let i=0;i<35&&valid(id);i++){await sleep(50);const nt=table(),np=nt&&pager(nt);if(!nt||nt.closest('[aria-busy="true"]'))continue;const sig=signature(nt);if(!sig||sig===old)continue;if(sig===last)stable++;else{last=sig;stable=0;}if(stable>=1)return true;}return false;
    }
    function bounds(t){const times=rows(t).map(r=>visitRowTime(rowText(r),0));if(!times.length||times.some(x=>x===null))return null;return {min:Math.min(...times),max:Math.max(...times),desc:times.every((x,i)=>!i||x<=times[i-1]),asc:times.every((x,i)=>!i||x>=times[i-1])};}
    function mark(r){clear();marked=r;r.classList.add(cls);r.setAttribute('data-fyzion-nearest','true');if(!r.title)r.title='Nejbližší návštěva';r.scrollIntoView({block:'center',inline:'nearest',behavior:'auto'});}
    async function search(id){
      const now=Date.now();let best=null;
      try{
        let t=table();if(!t)throw Error('Tabulka návštěv zatím není dostupná');
        running=true;progress('Hledám nejbližší návštěvu…');
        if(pager(t)?.total>1)await expandPage(id);
        if(!valid(id))return;
        t=table();if(!t)throw Error('Tabulka zmizela');
        let p=pager(t);
        const total=p?.total||1;
        if(!Number.isInteger(total)||total<1||total>250)throw Error('Příliš mnoho stránek; použijte větší velikost stránky.');
        // Unknown/changed sorting may place the next visit on any page, including earlier pages.
        // Scan every page after choosing the maximum native page size; never silently skip pages.
        while(p&&p.page>1&&valid(id)){
          progress('Přecházím na začátek · '+p.page+'/'+p.total);
          if(!await move('prev',id))throw Error('Stránkování');
          t=table();p=t&&pager(t);
          if(!p||p.total!==total)throw Error('Stránkování se změnilo');
        }
        for(let page=1;page<=total&&valid(id);page++){
          t=table();if(!t)throw Error('Tabulka zmizela');
          p=pager(t);
          if(total>1&&(!p||p.page!==page||p.total!==total))throw Error('Stránkování se změnilo');
          progress('Hledám termín · strana '+page+'/'+total);
          const r=nearestVisitRow(rows(t),now),time=r&&visitRowTime(rowText(r),now);
          if(r&&time!==null&&(!best||time<best.time))best={time,page};
          if(page<total&&!await move('next',id))throw Error('Stránkování');
        }
        if(!valid(id))return;
        if(!best){progress('Žádná nadcházející návštěva',true);return;}
        while((p=table()&&pager(table()))&&p.page!==best.page&&valid(id)){
          progress('Otevírám termín · '+p.page+'/'+p.total);
          if(p.total!==total||!await move(p.page>best.page?'prev':'next',id))throw Error('Stránkování');
        }
        if(!valid(id))return;
        t=table();const r=t&&nearestVisitRow(rows(t),now);
        if(!r||visitRowTime(rowText(r),now)!==best.time)throw Error('Výsledek se změnil');
        foundTime=best.time;mark(r);progress('Nejbližší návštěva nalezena',true);
      }catch(e){if(valid(id)){progress('Hledání nedokončeno – zkuste tlačítko znovu',true);console.warn('Fyzion+ návštěvy:',e);}}
      finally{if(id===job)running=false;}
    }

    let jump=null;
    function launch(){if(!context||running)return;blocked=false;started=true;foundTime=null;const id=++job;running=true;setTimeout(()=>{if(valid(id))search(id);else if(id===job)running=false;},60);}
    function sync(){queued=false;const key=getSettings().nearestVisit?active():'';if(key!==context){job++;hideProgress();clear();context=key;started=false;running=false;blocked=false;foundTime=null;}
      if(!key){jump?.remove();jump=null;return;}
      const t=table();if(!t)return;
      if(!jump){jump=document.createElement('button');jump.type='button';jump.textContent='↳ Nejbližší termín';jump.style.cssText='position:fixed;right:20px;bottom:90px;z-index:2147483639;background:#16734c;color:white;border:0;border-radius:8px;padding:9px 14px;cursor:pointer;font:600 13px system-ui;box-shadow:0 2px 8px #0002';jump.onclick=()=>{if(running)return;if(marked?.isConnected&&foundTime>=Date.now()){mark(marked);return;}launch();};document.body.append(jump);}
      if(!started&&!blocked&&rows(t).length)launch();
      if(!running&&foundTime!==null&&!marked?.isConnected&&!blocked){const r=nearestVisitRow(rows(t));if(r&&visitRowTime(rowText(r))===foundTime)mark(r);}
    }
    function schedule(){if(!queued){queued=true;requestAnimationFrame(sync);}}
    new MutationObserver(schedule).observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['aria-selected','aria-hidden','class','hidden']});
    document.addEventListener('click',e=>{if(!internal&&e.isTrusted){const tab=e.target.closest('[role="tab"],.q-tab,a');if(tab&&clean(tab.textContent)==='navstevy'&&context&&!running){started=false;blocked=false;} }if(!internal&&started&&e.isTrusted){const t=table(),p=t&&pager(t);if(p&&(p.prev.contains(e.target)||p.next.contains(e.target))){job++;running=false;blocked=true;hideProgress();clear();}}schedule();},true);window.addEventListener('popstate',schedule);setInterval(schedule,1000);schedule();
  }

  function makeAppearance(settings, href) {
    const path=new URL(href).pathname;
    let css='';
    if(path.startsWith('/calendar/physiotherapists')) {
      if(settings.contrast) css+=`.fc{--fc-non-business-color:${settings.offColor}}.fc .fc-non-business{background:${settings.offColor}!important;opacity:1!important}\n`;
      if(settings.hidePopup) css+='.bubble:has(.bubble__actions):has(.bubble__name){display:none!important}\n';
      if(settings.timeLabels) css+=PLUS_TIME_CSS+'\n';
      if(settings.hatch) css+=`.fc-timegrid-event:has(.hatched-overlay){background-color:${settings.hatchColor}!important;border-color:#6ba9d1!important}.fc-timegrid-event:has(.hatched-overlay) .fc-event-main{color:#172b3a!important}\n`;
    }
    if(/^\/calendar(?:\/|$)/.test(path)&&settings.cashHighlight){
      const rgb=settings.cashColor.slice(1).match(/../g).map(value=>parseInt(value,16)/255).map(value=>value<=0.04045?value/12.92:((value+0.055)/1.055)**2.4);
      const luminance=rgb[0]*0.2126+rgb[1]*0.7152+rgb[2]*0.0722;
      const ink=luminance>0.179?'#000000':'#ffffff';
      // Later and equally specific rules give KEŠ precedence over hatch background, keeping its pattern.
      css+=`.fc .fc-event.fyzion-plus-cash-event{background-color:${settings.cashColor}!important;border-color:${settings.cashColor}!important}.fc .fc-event.fyzion-plus-cash-event .fc-event-main{color:${ink}!important}\n`;
    }
    if(path.startsWith('/patients')&&settings.hideVisitStatus) css+='.visit-status-selector-wrap{display:none!important}\n';
    return css;
  }

  function workingResourceStatus(resource,events,now=Date.now(),blocking){
    const date=parts(now).date,day=new Date(date+'T12:00:00Z').getUTCDay();
    const from=localMs(date,'00:00:00'),to=localMs(nextDay(date),'00:00:00');
    // Probíhající návštěva je důvodem k zobrazení i mimo pravidelný rozvrh.
    // Samotné volno/přestávka se za práci nepovažuje.
    for(const event of events){
      if(isUnavailableEvent(event,blocking)||event.extendedProps?.event_type==='ExtraOfficeHours'||event.extendedProps?.event_type==='time_off'||event.display==='background'||event.display==='inverse-background')continue;
      const ids=Array.isArray(event.resourceIds)?event.resourceIds:[event.resourceId||event.extendedProps?.user_id];
      if(!ids.includes(resource.id))continue;
      const start=instant(event.start),end=instant(event.end);
      if(start>=end)throw Error('Událost terapeuta má neplatný čas.');
      if(start<=now&&now<end)return{working:true,reason:'Právě má probíhající událost ('+parts(start).time.slice(0,5)+'–'+parts(end).time.slice(0,5)+'), včetně událostí mimo pracovní dobu.'};
    }
    const holiday=czPublicHoliday(date);
    if(holiday)return{working:false,reason:holiday+' – svátek, bez právě probíhající návštěvy.'};
    const rules=workRules(resource);
    try{findSlots({resource:{...resource,businessHours:rules},events:[],from,to,duration:1,now:from,limit:1});}
    catch(e){throw Error((resource.title||resource.id||'Terapeut')+': '+e.message);}
    const today=rules.filter(r=>r.daysOfWeek.includes(day));
    const periods=merge([...today.map(r=>[localMs(date,r.startTime),localMs(date,r.endTime)]),...extraOfficePeriods(resource,events,from,to,blocking)]);
    const hours=periods.map(([a,b])=>parts(a).time.slice(0,5)+'–'+parts(b).time.slice(0,5)).join(', ');
    if(!periods.length)return{working:false,reason:'Dnes nemá nastavenou pracovní dobu.'};
    if(!periods.some(([a,b])=>a<=now&&now<b))return{working:false,reason:'Mimo dnešní pracovní dobu ('+hours+').'};
    for(const e of events){
      if(e.extendedProps?.event_type!=='time_off'&&!isUnavailableEvent(e,blocking))continue;
      const ids=Array.isArray(e.resourceIds)?e.resourceIds:[e.resourceId||e.extendedProps?.user_id];
      if(!ids.length||ids.some(id=>typeof id!=='string'||!id))throw Error('Blokaci volna nelze přiřadit terapeutovi.');
      if(!ids.includes(resource.id))continue;
      const start=instant(e.start),end=instant(e.end);
      if(start>=end)throw Error('Blokace volna má neplatný čas.');
      if(start<=now&&now<end)return{working:false,reason:'Právě má volno nebo přestávku ('+parts(start).time.slice(0,5)+'–'+parts(end).time.slice(0,5)+').'};
    }
    return{working:true,reason:'Právě pracuje ('+hours+').'};
  }
  function workingResources(resources,events,now=Date.now(),blocking){
    return resources.filter(resource=>workingResourceStatus(resource,events,now,blocking).working);
  }
  function todayEventStatus(resource,events,now=Date.now()){
    const date=parts(now).date,from=localMs(date,'00:00:00'),to=localMs(nextDay(date),'00:00:00');
    let count=0;
    for(const event of events){
      const ids=Array.isArray(event.resourceIds)?event.resourceIds:[event.resourceId||event.extendedProps?.user_id];
      if(!ids.length||ids.some(id=>typeof id!=='string'||!id))throw Error('Událost nelze přiřadit terapeutovi.');
      if(!ids.includes(resource.id))continue;
      const start=instant(event.start),end=instant(event.end);
      if(start>=end)throw Error('Událost terapeuta má neplatný čas.');
      if(start<to&&end>from)count++;
    }
    return{working:count>0,reason:count?`Dnes má ${count} událostí (minulých, aktuálních nebo budoucích).`:'Dnes nemá žádnou událost.'};
  }
  function seriesSeparated(earlier,later){
    return later.start>=earlier.end&&parts(later.start).date>=addDays(parts(earlier.end-1).date,2);
  }
  function planSeries(slots,count,singleTherapist,firstBefore=Infinity) {
    if(!Number.isInteger(count)||count<1||count>30)throw Error('Počet termínů musí být 1–30.');
    if(typeof singleTherapist!=='boolean')throw Error('Neplatná volba terapeuta pro sérii.');
    if(firstBefore!==Infinity&&!Number.isFinite(firstBefore))throw Error('Neplatný limit první návštěvy.');
    const sorted=[...slots].sort((a,b)=>a.start-b.start||String(a.title).localeCompare(String(b.title),'cs')||String(a.resourceId).localeCompare(String(b.resourceId)));
    const groups=new Map();
    for(const slot of sorted){
      if(!Number.isFinite(slot.start)||!Number.isFinite(slot.end)||slot.end<=slot.start||typeof slot.resourceId!=='string'||!slot.resourceId)
        throw Error('Série obsahuje neplatný termín.');
      const key=singleTherapist?slot.resourceId:'combined';
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(slot);
    }
    const plans=[],partialCandidates=[];let availableCount=0;
    const record=selected=>{
      availableCount=Math.max(availableCount,selected.length);
      if(selected.length===count){plans.push(selected);return true;}
      if(selected.length)partialCandidates.push(selected);
      return false;
    };
    for(const candidates of groups.values()){
      const days=new Set(),selected=[];
      for(const slot of candidates){
        if(!selected.length&&slot.start>=firstBefore)break;
        const date=parts(slot.start).date;
        if(days.has(date))continue;
        if(selected.length&&!seriesSeparated(selected[selected.length-1],slot))continue;
        selected.push({...slot,seriesPosition:selected.length+1});days.add(date);
        if(selected.length===count)break;
      }
      record(selected);
    }
    plans.sort((a,b)=>a[a.length-1].end-b[b.length-1].end||a[0].start-b[0].start||String(a[0].title).localeCompare(String(b[0].title),'cs'));
    partialCandidates.sort((a,b)=>b.length-a.length||a[a.length-1].end-b[b.length-1].end||a[0].start-b[0].start);
    const seen=new Set(),perResource=new Map(),partialPlans=[];
    for(const plan of partialCandidates){
      const signature=plan.map(s=>`${s.resourceId}:${s.start}`).join('|'),key=singleTherapist?plan[0].resourceId:'combined';
      if(seen.has(signature)||(perResource.get(key)||0)>=(singleTherapist?3:5))continue;
      seen.add(signature);perResource.set(key,(perResource.get(key)||0)+1);partialPlans.push(plan);
      if(partialPlans.length===10)break;
    }
    return{plans,partialPlans,availableCount};
  }
  function groupSlotsByDay(slots) {
    const groups=new Map();
    for(const slot of [...slots].sort((a,b)=>a.start-b.start||String(a.title).localeCompare(String(b.title),'cs'))){
      const date=parts(slot.start).date;
      if(!groups.has(date))groups.set(date,{date,slots:[],times:new Map(),therapists:new Set()});
      const group=groups.get(date);group.slots.push(slot);group.times.set(parts(slot.start).time,slot.start);group.therapists.add(slot.resourceId);
    }
    return [...groups.values()].map(g=>({date:g.date,slots:g.slots,preview:[...g.times.values()].slice(0,3),moreTimes:Math.max(0,g.times.size-3),therapistCount:g.therapists.size}));
  }
  function seriesStatus(plan,count,firstBefore=Infinity){
    const positions=plan.map(s=>s.seriesPosition);
    const validPositions=positions.every((p,i)=>Number.isInteger(p)&&p>=1&&p<=count&&(i===0||p>positions[i-1]));
    const validOrder=plan.every((s,i)=>Number.isFinite(s.start)&&Number.isFinite(s.end)&&s.end>s.start&&(i===0||seriesSeparated(plan[i-1],s)));
    const firstLate=!!plan.length&&plan[0].start>=firstBefore;
    return{complete:plan.length===count&&validPositions&&validOrder&&!firstLate,firstLate};
  }
  function seriesAdditions(slots,plan,count,firstBefore=Infinity){
    if(plan.length>=count)return[];
    const last=plan.reduce((latest,slot)=>!latest||slot.start>latest.start?slot:latest,null);
    const found=[];
    for(const candidate of slots){
      if(last&&(candidate.start<=last.start||!seriesSeparated(last,candidate)))continue;
      if(!last&&candidate.start>=firstBefore)continue;
      if(plan.some(s=>parts(s.start).date===parts(candidate.start).date||candidate.start<s.end&&candidate.end>s.start))continue;
      found.push({...candidate,seriesPosition:plan.length+1});
    }
    return found.sort((a,b)=>a.start-b.start||String(a.title).localeCompare(String(b.title),'cs'));
  }
  function alternativeAllowed(candidate,current,plan,index,firstBefore=Infinity,mode=null) {
    if(candidate.resourceId===current.resourceId&&candidate.start===current.start&&candidate.end===current.end)return false;
    const sameDay=parts(candidate.start).date===parts(current.start).date;
    if(mode==='time'&&(!sameDay||candidate.start===current.start))return false;
    if(mode==='day'&&sameDay)return false;
    if(!plan)return candidate.start<firstBefore;
    if(index===0&&candidate.start>=firstBefore)return false;
    const date=parts(candidate.start).date;
    for(let i=0;i<plan.length;i++)if(i!==index){
      if(parts(plan[i].start).date===date)return false;
      if(candidate.start<plan[i].end&&candidate.end>plan[i].start)return false;
    }
    if(index>0&&!seriesSeparated(plan[index-1],candidate))return false;
    if(index+1<plan.length&&!seriesSeparated(candidate,plan[index+1]))return false;
    return true;
  }
  function patientCardKey(pathname) {
    const match = /^\/patients\/(?:detail\/)?([0-9]+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\/|$)/i.exec(pathname);
    return match ? match[1] : null;
  }
  function previewModel(slot, resource, events, now = Date.now(), includeOvertime=true, blocking) {
    if (!slot || slot.resourceId !== resource.id || !Number.isFinite(slot.start) || !Number.isFinite(slot.end) || slot.end <= slot.start)
      throw Error('Neplatný termín náhledu.');
    const date = parts(slot.start).date;
    const from = localMs(date, '00:00:00'), to = localMs(nextDay(date), '00:00:00');
    const duration = (slot.end - slot.start) / MIN;
    const result = findSlots({ resource, events, from: slot.start, to: slot.end, duration, now, limit: 2, includeOvertime, blocking });
    const free = result.slots.some(s => s.start === slot.start && s.end === slot.end);
    const busy = events.filter(e => (e.extendedProps?.event_type!=='ExtraOfficeHours'||isUnavailableEvent(e,blocking)) && (Array.isArray(e.resourceIds) ? e.resourceIds : [e.resourceId || e.extendedProps?.user_id]).includes(resource.id))
      .map(e => ({ start: instant(e.start), end: instant(e.end),isLunch:isLunchEvent(e) }))
      .filter(e => e.start < to && e.end > from).map(e => ({start: Math.max(from,e.start),end: Math.min(to,e.end),isLunch:e.isLunch}));
    if(czPublicHoliday(date))busy.push({start:from,end:to,isLunch:false});
    for(const block of meetingBusy(resource.id,from,to,meetingRules(blocking)))busy.push({start:Math.max(from,block.from),end:Math.min(to,block.to),isLunch:false,meetingTitle:block.title});
    const weekday=new Date(date+'T12:00:00Z').getUTCDay();
    const working=czPublicHoliday(date)?[]:merge([...(includeOvertime?extraOfficePeriods(resource,events,from,to,blocking):[]),...workRules(resource).filter(rule=>rule.daysOfWeek.includes(weekday))
      .map(rule=>[Math.max(from,localMs(date,rule.startTime)),Math.min(to,localMs(date,rule.endTime))])
      .filter(([start,end])=>start<end)]).map(([start,end])=>({start,end}));
    return { date, from, to, free, busy, working };
  }
  if (typeof window === 'undefined') {
    if (typeof module !== 'undefined') module.exports = { nativeMeetingEventMatches,learnNativeMeetingProfile,nativeMeetingRequest,nativeProfileScope,synchronizeNativeMeeting,serviceForDuration, serviceNameMatches, serviceOptionMatches, retryVisitPreparation, recoverStoredPreferences, validateModuleSettings, readModuleSettings, moduleSettingEntries, writeSettingsAtomically, availabilityOnly, normalizeStrictAvailability, voucherFirstBefore, validateMeetingBlocks, meetingBusy, meetingConflict, meetingMessage, czPublicHoliday, czHolidayBusy, holidayInInterval, parseVisitDate, visitRowTime, nearestVisitRow, insuranceCode, syncInsuranceCodes, hasCashTag, syncCashEvents, voucherVisitStatus, calendarWeekLabel, todayEventStatus, patientCardKey, previewModel, seriesSeparated, workingResourceStatus, seriesStatus, seriesAdditions, validatePatientPreferences, patientAllows, alternativeAllowed, groupSlotsByDay, planSeries, workingResources, validatePreferences, validateBundle, makeAppearance, PLUS_DEFAULTS, findSlots, findAllSlots, localMs, arrayOf, parts, rangeChunks, loadRange, pickerPeriod, choosePickerDate };
    return;
  }
  if (window.__fyzionFreeSlotsInstalled) return;
  window.__fyzionFreeSlotsInstalled = true;
  try {activeMeetingBlocks=validateMeetingBlocks(JSON.parse(localStorage.getItem(PLUS_KEY)||'{}').meetingBlocks||[]);}catch(_){}
  let redrawMeetingBlocks=()=>{};
  function updateActiveMeetings(blocks){activeMeetingBlocks=blocks;redrawMeetingBlocks();}

  // Local calendar and visit-form protection; no network writes.
  function installCzHolidayCalendarGuard() {
    const columns='.fc-timegrid-col[data-date],.fc-daygrid-day[data-date]';
    const headers='.fc-col-header-cell[data-date]';
    const selector=columns+','+headers;
    const style=document.createElement('style');
    style.textContent='[data-fyzion-cz-holiday].fc-timegrid-col,[data-fyzion-cz-holiday].fc-daygrid-day{background-color:rgba(185,65,65,.14)!important;}[data-fyzion-cz-holiday].fc-col-header-cell{background-color:rgba(185,65,65,.22)!important;} .fyzion-cz-holiday-label{display:block;color:#a52a35;font-size:12px;font-weight:700;white-space:normal;text-align:center;}';
    function refresh(){
      if(!style.isConnected && document.documentElement)document.documentElement.append(style);
      const calendar=/^\/calendar(?:\/|$)/.test(location.pathname);
      for(const node of document.querySelectorAll(selector+',[data-fyzion-cz-holiday]')){
        const name=calendar&&node.matches(selector)?czPublicHoliday(node.dataset.date||''):'';
        if(name){
          if(node.dataset.fyzionCzHoliday!==name)node.dataset.fyzionCzHoliday=name;
          if(node.matches(headers)&&!node.querySelector('.fyzion-cz-holiday-label')){
            const label=document.createElement('span');label.className='fyzion-cz-holiday-label';label.textContent='🔒 '+name;node.append(label);
          } else if(node.matches(headers)){
            const label=node.querySelector('.fyzion-cz-holiday-label');if(label&&label.textContent!=='🔒 '+name)label.textContent='🔒 '+name;
          }
        }else if(node.hasAttribute('data-fyzion-cz-holiday')){
          node.removeAttribute('data-fyzion-cz-holiday');node.querySelector('.fyzion-cz-holiday-label')?.remove();
        }
      }
    }
    let queued=false;
    function schedule(){if(!queued){queued=true;requestAnimationFrame(()=>{queued=false;refresh();});}}
    const observer=new MutationObserver(schedule);
    function start(){if(!document.documentElement){setTimeout(start,30);return;}observer.observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['data-date']});schedule();}
    start();
    let lastAlert=0;
    function stop(event,name){event.preventDefault();event.stopImmediatePropagation();if(Date.now()-lastAlert>700){lastAlert=Date.now();alert(name+' – rezervace je ve Fyzion+ zablokována.');}}
    function calendarGuard(event){
      if(!/^\/calendar(?:\/|$)/.test(location.pathname)||!(event.target instanceof Element))return;
      if(event.target.closest('.fc-event,.fc-more-link,button,input,a,[role="button"]'))return;
      let col=event.target.closest(columns);
      if(!col&&event.target.closest('.fc-timegrid-body')&&Number.isFinite(event.clientX)){
        col=[...document.querySelectorAll(columns)].find(node=>{const r=node.getBoundingClientRect();return r.width>0&&r.height>0&&event.clientX>=r.left&&event.clientX<r.right&&event.clientY>=r.top&&event.clientY<r.bottom;});
      }
      const name=col&&czPublicHoliday(col.dataset.date||'');if(name)stop(event,name);
    }
    for(const type of ['pointerdown','mousedown','click','touchstart'])document.addEventListener(type,calendarGuard,{capture:true,passive:false});
    function formHoliday(form){return formHolidayConflict(form);}
    document.addEventListener('submit',event=>{const name=formHoliday(event.target);if(name)stop(event,name);},true);
    document.addEventListener('click',event=>{const button=event.target instanceof Element?event.target.closest('button,[role="button"]'):null;if(!button)return;
      if(button.getAttribute('type')!=='submit'&&!/^uložit(?:\s|$)/i.test(button.textContent.trim()))return;
      const name=formHoliday(button.form||button.closest('form.q-form'));if(name)stop(event,name);
    },true);
  }
  installCzHolidayCalendarGuard();

  function formHolidayConflict(form){
    if(!form?.matches('form.q-form')||![...form.querySelectorAll('.q-field__before p')].some(p=>normalize(p.textContent).replace(/\*/g,'').trim()==='klient'))return '';
    const group=form.querySelector('.date-time__input-group');if(!group)return '';
    const inputs=[...group.querySelectorAll('input:not([type="hidden"])')];
    const dates=[...new Set(inputs.map(i=>parseVisitDate(i.value)).filter(v=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&calendarWeekLabel([v])))];
    if(dates.length!==1)return '';
    const date=dates[0],holiday=czPublicHoliday(date);if(holiday)return holiday;
    const startValues=[...new Set(inputs.map(i=>timeMinute(i.value)).filter(n=>Number.isFinite(n)&&n<1440))];
    if(startValues.length!==1)return '';
    let duration;
    try{duration=Number(visitField(form,'Délka (min.)').querySelector('input,select')?.value);}catch(_){}
    if(!Number.isInteger(duration)||duration<1||duration>1440)return '';
    const mins=startValues[0],time=String(Math.floor(mins/60)).padStart(2,'0')+':'+String(mins%60).padStart(2,'0')+':00';
    try{const from=localMs(date,time);return holidayInInterval(from,from+duration*MIN);}catch(_){return '';}
  }
  function timeMinute(raw){
    const m=/^(\d{1,2}):([0-5]\d)(?::[0-5]\d)?$/.exec(String(raw||'').trim());
    if(!m||Number(m[1])>24||Number(m[1])===24&&m[2]!=='00')return NaN;
    return Number(m[1])*60+Number(m[2]);
  }
  function visitTherapistId(form,resources){
    let field;
    try{field=visitField(form,'Terapeut');}catch(_){return null;}
    const candidates=[...field.querySelectorAll('input,select')].map(e=>e.value).filter(Boolean);
    const byId=resources.filter(r=>candidates.includes(r.id));
    if(byId.length===1)return byId[0].id;
    const names=[...field.querySelectorAll('.q-field__native .ellipsis,.q-chip__content,.q-field__native > span')].map(e=>normalize(e.textContent).replace(/\s+/g,' '));
    names.push(...candidates.map(x=>normalize(x).replace(/\s+/g,' ')));
    const byName=resources.filter(r=>names.includes(normalize(r.title).replace(/\s+/g,' ')));
    return byName.length===1?byName[0].id:null;
  }
  function formMeetingConflict(form,resources,blocks=activeMeetingBlocks){
    if(!blocks.length||!form?.matches('form.q-form')||![...form.querySelectorAll('.q-field__before p')].some(p=>normalize(p.textContent).replace(/\*/g,'').trim()==='klient'))return '';
    const group=form.querySelector('.date-time__input-group');if(!group)return '';
    const inputs=[...group.querySelectorAll('input:not([type="hidden"])')];
    const dates=[...new Set(inputs.map(i=>parseVisitDate(i.value)).filter(v=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&calendarWeekLabel([v])))];
    if(dates.length!==1)return '';
    const date=dates[0],resourceId=visitTherapistId(form,resources||[]);
    const relevant=blocks.filter(b=>b.therapistIds===null||!resourceId||b.therapistIds.includes(resourceId));
    if(!relevant.length)return '';
    const unknown=(!resourceId?' Terapeuta nelze jednoznačně ověřit; vyberte jej ve formuláři.':'');
    const minuteValues=[...new Set(inputs.map(i=>timeMinute(i.value)).filter(n=>Number.isFinite(n)&&n<1440))];
    if(minuteValues.length!==1){
      return relevant.some(b=>b.date===date)?'Na toto datum je naplánována porada. Nelze ověřit čas návštěvy.'+unknown:'';
    }
    const mins=minuteValues[0],clock=String(Math.floor(mins/60)).padStart(2,'0')+':'+String(mins%60).padStart(2,'0')+':00';
    let from;
    try{from=localMs(date,clock);}catch(_){return relevant.some(b=>b.date===date)?'Čas nelze jednoznačně ověřit kvůli poradě na tento den.':'';}
    let duration;
    try{duration=Number(visitField(form,'Délka (min.)').querySelector('input,select')?.value);}catch(_){}
    if(!Number.isInteger(duration)||duration<1||duration>1440){
      const possible=relevant.find(b=>b.date===date&&timeMinute(b.end)>mins);
      return possible?'Nelze ověřit délku návštěvy před blokací: '+meetingMessage(possible)+unknown:'';
    }
    const conflict=meetingConflict(resourceId,from,from+duration*MIN,relevant,true);
    return conflict?meetingMessage(conflict)+(conflict.therapistIds===null?'':unknown):'';
  }
  function installMeetingCalendarGuard(){
    const columnSelector='.fc-timegrid-col[data-date]';
    const overlaySelector='.fyzion-meeting-overlay';
    const style=document.createElement('style');style.id='fyzion-meeting-calendar-style';
    style.textContent='.fyzion-meeting-overlay{position:absolute;left:1px;right:1px;z-index:2;pointer-events:none;overflow:hidden;border:1px solid #9255aa99;border-left:3px solid #8b4eab;border-radius:4px;background:repeating-linear-gradient(135deg,#eddbf677,#eddbf677 8px,#f9effb66 8px,#f9effb66 16px);color:#54246e;font:bold 11px/1.3 Arial,sans-serif;padding:3px 4px;box-sizing:border-box}.fc-timegrid-col-frame[data-fyzion-meeting-frame]{position:relative}';
    function routeOK(){return /^\/calendar(?:\/|$)/.test(location.pathname);}
    function columns(){return [...document.querySelectorAll(columnSelector)].filter(c=>c.getClientRects().length);}
    function resourceForColumn(col){return col.dataset.resourceId||col.closest('[data-resource-id]')?.dataset.resourceId||null;}
    function rowsForColumn(col){
      const grid=col.closest('.fc-timegrid')||document;
      const seen=new Set(),rows=[];
      for(const row of grid.querySelectorAll('.fc-timegrid-slot-lane[data-time],.fc-timegrid-slots tr[data-time]')){
        const value=timeMinute(row.dataset.time),r=row.getBoundingClientRect();
        if(!Number.isFinite(value)||r.height<=0||seen.has(value))continue;
        seen.add(value);rows.push({minute:value,top:r.top,bottom:r.bottom});
      }
      return rows.sort((a,b)=>a.minute-b.minute);
    }
    function yAtMinute(rows,minute){
      if(!rows.length)return null;
      const first=rows[0],last=rows[rows.length-1],step=rows.length>1?rows[1].minute-first.minute:15;
      if(minute<=first.minute)return first.top;
      if(minute>=last.minute+step)return last.bottom;
      for(let i=0;i<rows.length;i++){
        const row=rows[i],next=rows[i+1],end=next?.minute??row.minute+step;
        if(minute>=row.minute&&minute<=end)return row.top+(row.bottom-row.top)*(minute-row.minute)/(end-row.minute);
      }
      return null;
    }
    function refresh(){
      if(!document.documentElement)return;
      if(!style.isConnected)document.documentElement.append(style);
      const used=new Set();
      if(routeOK()&&activeMeetingBlocks.length){
        for(const col of columns()){
          const resourceId=resourceForColumn(col);
          const matches=activeMeetingBlocks.filter(b=>b.date===col.dataset.date&&(b.therapistIds===null||resourceId&&b.therapistIds.includes(resourceId)));
          if(!matches.length)continue;
          const frame=col.querySelector('.fc-timegrid-col-frame');if(!frame)continue;
          const rows=rowsForColumn(col);if(!rows.length)continue;
          const r=frame.getBoundingClientRect();
          for(const b of matches){
            const y1=yAtMinute(rows,timeMinute(b.start)),y2=yAtMinute(rows,timeMinute(b.end));
            if(y1===null||y2===null)continue;
            const top=Math.max(0,y1-r.top),bottom=Math.min(r.height,y2-r.top);
            if(bottom<=top)continue;
            let overlay=[...frame.querySelectorAll(overlaySelector)].find(x=>x.dataset.meetingId===b.id);
            if(!overlay){overlay=document.createElement('div');overlay.className='fyzion-meeting-overlay';overlay.dataset.meetingId=b.id;overlay.setAttribute('aria-hidden','true');frame.setAttribute('data-fyzion-meeting-frame','');frame.append(overlay);}
            const label=b.title+' · '+b.start+'–'+b.end+' · '+calendarWeekLabel([b.date]);
            if(overlay.textContent!==label)overlay.textContent=label;
            if(overlay.title!==label)overlay.title=label;
            const pos=Math.round(top*10)/10+'px',height=Math.round((bottom-top)*10)/10+'px';
            if(overlay.style.top!==pos)overlay.style.top=pos;
            if(overlay.style.height!==height)overlay.style.height=height;
            used.add(overlay);
          }
        }
      }
      for(const node of document.querySelectorAll(overlaySelector))if(!used.has(node)){const frame=node.parentElement;node.remove();if(!frame?.querySelector(overlaySelector))frame?.removeAttribute('data-fyzion-meeting-frame');}
    }
    let queued=false;
    function schedule(){if(!queued){queued=true;requestAnimationFrame(()=>{queued=false;refresh();});}}
    redrawMeetingBlocks=schedule;
    const observer=new MutationObserver(schedule);
    function start(){if(!document.documentElement){setTimeout(start,30);return;}observer.observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['data-date','data-resource-id','data-time']});schedule();}
    start();window.addEventListener('resize',schedule);window.addEventListener('scroll',schedule,true);
    // Fyzion can swap views without changing observed date attributes.
    setInterval(schedule,1500);
    let lastAlert=0;
    function stop(event,message){event.preventDefault();event.stopImmediatePropagation();if(Date.now()-lastAlert>700){lastAlert=Date.now();alert(message);}}
    function calendarGuard(event){
      if(!routeOK()||!activeMeetingBlocks.length||!(event.target instanceof Element))return;
      if(event.target.closest('.fc-event,.fc-more-link,button,input,a,[role="button"],.fc-daygrid-day'))return;
      const p=event.touches?.[0]||event;if(!Number.isFinite(p.clientX)||!Number.isFinite(p.clientY))return;
      let col=event.target.closest(columnSelector);
      if(!col&&event.target.closest('.fc-timegrid-body')){
        col=columns().find(c=>{const r=c.getBoundingClientRect();return p.clientX>=r.left&&p.clientX<r.right&&p.clientY>=r.top&&p.clientY<r.bottom;});
      }
      if(!col)return;
      const row=rowsForColumn(col).find(r=>p.clientY>=r.top&&p.clientY<r.bottom);
      if(!row)return;
      const resourceId=resourceForColumn(col);
      // The form verifies the whole requested duration, even if the click precedes the block.
      const block=activeMeetingBlocks.find(b=>b.date===col.dataset.date&&(b.therapistIds===null||resourceId&&b.therapistIds.includes(resourceId))&&row.minute>=timeMinute(b.start)&&row.minute<timeMinute(b.end));
      if(block)stop(event,meetingMessage(block));
    }
    for(const type of ['pointerdown','mousedown','touchstart','click'])document.addEventListener(type,calendarGuard,{capture:true,passive:false});
    document.addEventListener('submit',event=>{const reason=formMeetingConflict(event.target,state.resources||[]);if(reason)stop(event,reason);},true);
    document.addEventListener('click',event=>{
      const button=event.target instanceof Element?event.target.closest('button,[role="button"]'):null;
      if(!button||button.getAttribute('type')!=='submit'&&!/^uložit(?:\s|$)/i.test(button.textContent.trim()))return;
      const reason=formMeetingConflict(button.form||button.closest('form.q-form'),state.resources||[]);if(reason)stop(event,reason);
    },true);
  }

  const RESOURCE_CACHE_KEY='fyzion-plus-therapist-directory-v1';
  function readTherapistDirectory(){
    try{
      const value=JSON.parse(localStorage.getItem(RESOURCE_CACHE_KEY)||'null');
      if(!value||!Number.isFinite(value.saved)||Date.now()-value.saved>7*86400000||!Array.isArray(value.resources))return null;
      if(value.resources.some(r=>!r||typeof r.id!=='string'||typeof r.title!=='string'))return null;
      if(new Set(value.resources.map(r=>r.id)).size!==value.resources.length)return null;
      return value.resources.map(r=>({id:r.id,title:r.title}));
    }catch(_){return null;}
  }
  function saveTherapistDirectory(resources){
    try{localStorage.setItem(RESOURCE_CACHE_KEY,JSON.stringify({saved:Date.now(),resources:resources.map(r=>({id:r.id,title:r.title}))}));}catch(_){}
  }
  const state = { resources: readTherapistDirectory(), batch: null, transport: null, pending: new Set(), error: '', revision: 0, changes: 0, seq: 0, latestEvents: 0, latestResources: 0 };
  let render = () => {};
  installMeetingCalendarGuard();
  function classify(raw, method = 'GET') {
    try {
      const u = new URL(raw, location.href);
      if (u.origin !== 'https://api.fyzion.cz') return null;
      if (method.toUpperCase() !== 'GET') {
        state.batch = null; state.revision++; state.changes++; render(); return null;
      }
      if (u.pathname === '/v1/calendar-users/resources/') return { type: 'resources', url: u };
      if (u.pathname === '/v1/calendar-users/events/') return { type: 'events', url: u };
    } catch (_) { /* Nejde o sledovaný požadavek. */ }
    return null;
  }
  function begin(info) {
    const token = ++state.seq;
    state.pending.add(token); state.revision++;
    if (info.type === 'events') { state.latestEvents = token; state.batch = null; }
    else { state.latestResources = token; }
    state.error = ''; render(); return token;
  }
  function finish(info, token, status, body) {
    state.pending.delete(token);
    const latest = info.type === 'events' ? state.latestEvents : state.latestResources;
    if (token !== latest) { render(); return; }
    try {
      if (status !== 200) throw Error(`Načtení ${info.type} selhalo (${status}). Obnovte kalendář.`);
      if (info.transport) state.transport = info.transport;
      const values = arrayOf(body);
      if (info.type === 'resources') {
        const ids = new Set();
        state.resources = values.map(r => {
          if (!r || typeof r.id !== 'string' || ids.has(r.id)) throw Error('Neplatný seznam terapeutů.');
          ids.add(r.id);
          return { id: r.id, title: String(r.title || 'Terapeut'), businessHours: r.businessHours };
        });
        saveTherapistDirectory(state.resources);
      } else {
        if ([...info.url.searchParams.keys()].some(k => !['start', 'end', 'user_ids'].includes(k)))
          throw Error('Požadavek má neověřené filtry. Úplnost událostí nelze potvrdit.');
        const from = instant(info.url.searchParams.get('start'));
        const to = instant(info.url.searchParams.get('end'));
        const ids = info.url.searchParams.getAll('user_ids');
        if (!ids.length || !(from < to)) throw Error('Požadavek neurčuje ověřitelné období a terapeuty.');
        // Ukládáme pouze dostupnost. Jména pacientů ani poznámky nepřebíráme.
        const events = values.map(normalizeStrictAvailability).map(e => ({ start: e.start, end: e.end, resourceId: e.resourceId,
          resourceIds: e.resourceIds, display: e.display, recurrence_settings: e.recurrence_settings,
          isLunch:isLunchEvent(e),extendedProps: { user_id: e.extendedProps?.user_id, event_type: e.extendedProps?.event_type } }));
        state.batch = { from, to, ids, events, loaded: Date.now() };
      }
    } catch (e) {
      state.error = e.message;
      if (info.type === 'events') state.batch = null;
    }
    state.revision++; render();
  }
  let nativeMeetingTraining=null,nativeMeetingProfiles=[],nativeMeetingTrainingMessage='Nejdřív jednou naučte nativní zápis Porady.';
  // Preserve only structural information about an explicitly armed availability action.
  let nativeMeetingDiagnostic=null;
  function nativeMeetingDiagnosticPath(raw){
    try{
      const u=new URL(raw);
      return u.pathname.split('/').map((p,i)=>{
        if(!p||i===1&&/^v\d+$/.test(p))return p;
        return /^(?:calendar|calendar-users|calendar-events|users?|events?|availability|availabilities|time[-_]?off|absences?|blocks?|schedule|office-hours|holidays?|vacations?|leave|therapists?|physiotherapists?|create|edit|update|detail|list|bulk|batch|multiple|multi|admin|administration|organizations?|companies|clinics?|branches|all|create-many|add|mass|group|staff|employees?|resources?)$/i.test(p)?p:':id';
      }).join('/')+(u.search?'?[skryto]':'');
    }catch(_){return '[neznámá cesta]';}
  }
  function nativeMeetingObject(payload){
    if(!payload||Object.getPrototypeOf(payload)!==Object.prototype)return null;
    const keys=Object.keys(payload);
    if(keys.length===1&&['data','event','calendar_event','availability','time_off','timeOff'].includes(keys[0])&&payload[keys[0]]&&Object.getPrototypeOf(payload[keys[0]])===Object.prototype)return payload[keys[0]];
    return payload;
  }
  function nativeMeetingDiagnosticSummary(method,url,raw,status,kind,reason=''){
    let payload=null;try{if(typeof raw==='string'&&raw.length<=20000)payload=JSON.parse(raw);}catch(_){}
    const obj=nativeMeetingObject(payload);
    const safeKeys=Object.entries(obj||{}).slice(0,45).map(([k,v])=>({key:/^[A-Za-z_][A-Za-z0-9_-]{0,80}$/.test(k)?k:'[skryté pole]',type:v===null?'null':Array.isArray(v)?'array':typeof v}));
    return {method:String(method).toUpperCase(),path:nativeMeetingDiagnosticPath(url),status,format:kind,fields:safeKeys,popisPorada:!!obj&&Object.entries(obj).some(([k,v])=>nativeKeys.title.has(k)&&typeof v==='string'&&normalize(v)==='porada'),reason};
  }
  function nativeMeetingRecordDiagnostic(info,reason){
    nativeMeetingDiagnostic={version:'2.1.4',...nativeMeetingDiagnosticSummary(info.method,info.url,info.raw,info.status,info.kind,reason)};
    redrawNativeMeetingState();
  }

  try{const saved=JSON.parse(localStorage.getItem(NATIVE_MEETING_KEY)||'[]');nativeMeetingProfiles=Array.isArray(saved)?saved.slice(0,20):saved?.schema===1?[saved]:[];}catch(_){}
  function currentNativeMeetingProfile(){const scope=nativeProfileScope(state.resources);return nativeMeetingProfiles.find(p=>p?.schema===1&&p.scope===scope)||null;}
  let redrawNativeMeetingState=()=>{};
  function setNativeMeetingMessage(message){nativeMeetingTrainingMessage=message;redrawNativeMeetingState();}
  function nativeMeetingTrainingActive(){return nativeMeetingTraining&&Date.now()<nativeMeetingTraining.expires;}
  function candidateNativeMeetingURL(raw,method){
    if(!nativeMeetingTrainingActive()||!['POST','PUT','PATCH'].includes(String(method).toUpperCase()))return null;
    try{const u=new URL(raw,location.href);return u.origin==='https://api.fyzion.cz'&&nativeMeetingRoute(u.pathname)?u.href:null;}catch(_){return null;}
  }
  async function nativeMeetingRead(block,ids){
    if(!state.transport)throw Error('Nejdřív načtěte kalendář Fyzion.');
    const url=new URL('https://api.fyzion.cz/v1/calendar-users/events/');
    url.searchParams.set('start',new Date(localMs(block.date,'00:00:00')).toISOString());
    url.searchParams.set('end',new Date(localMs(nextDay(block.date),'00:00:00')).toISOString());
    for(const id of ids)url.searchParams.append('user_ids',id);
    return arrayOf(await readApi(url,state.transport,AbortSignal.timeout(20000)));
  }
  async function observeNativeMeetingWrite(training,url,raw,status,method='POST',kind='JSON'){
    if(nativeMeetingTraining!==training||!nativeMeetingTrainingActive()||training.processing)return;
    const info={method,url,raw,status,kind};
    let payload=null;
    try{if(typeof raw==='string'&&raw.length<=20000)payload=JSON.parse(raw);}catch(_){}
    const value=nativeMeetingObject(payload);
    const marker=!!value&&Object.entries(value).some(([k,v])=>nativeKeys.title.has(k)&&typeof v==='string'&&normalize(v)==='porada');
    if(String(method).toUpperCase()!=='POST'){
      nativeMeetingRecordDiagnostic(info,'úprava existující události; nevhodná pro naučení');
      setNativeMeetingMessage('Zachycená úprava existujícího volna ('+method+'). Naučení stále běží: vytvořte úplně NOVÉ Volno s vypnutým Celý den a popisem Porada. Staré Volno nemažte.');
      return;
    }
    if(!marker){
      nativeMeetingRecordDiagnostic(info,!value?'tělo není rozpoznaný JSON':'nenalezen popis Porada');
      setNativeMeetingMessage(!value?'Zachycený POST nemá rozpoznaný formát JSON. Zkopírujte diagnostiku.':'Zachycený POST neobsahuje rozpoznaný popis Porada. Vytvořte nové Volno s přesným popisem Porada nebo zkopírujte diagnostiku.');
      return;
    }
    if(status<200||status>=300){nativeMeetingRecordDiagnostic(info,'POST odmítnut');setNativeMeetingMessage('Fyzion odmítl založení Volna (HTTP '+status+'). Zkontrolujte formulář.');return;}
    if(new URL(url).search||new URL(url).hash){nativeMeetingRecordDiagnostic(info,'POST má neověřené parametry URL');setNativeMeetingMessage('Požadavek má neověřené parametry URL. Porada může být uložena, ale nelze bezpečně naučit další zápis. Zkopírujte diagnostiku.');return;}
    const fullDay=Object.entries(value).some(([key,v])=>/^(?:is_full_day|all_day|allDay|full_day|is_all_day|whole_day|is_whole_day|isWholeDay|wholeDay|isAllDay|fullDay)$/.test(key)&&v===true);
    if(fullDay){nativeMeetingRecordDiagnostic(info,'celodenní vzorek');setNativeMeetingMessage('Zachyceno celodenní Volno. Pro bezpečné naučení časovaných porad vytvořte nový vzorek s vypnutým Celý den a stejným časem jako v Poradách.');return;}
    training.processing=true;nativeMeetingRecordDiagnostic(info,'POST zachycen; ověřuji kalendář');
    nativeMeetingDiagnostic.stage='ověření kalendáře';
    nativeMeetingDiagnostic.timeOff={
      dateFormat:nativeMeetingTimeTag(value.date,training.block,'start'),
      endDateFormat:nativeMeetingTimeTag(value.endDate,training.block,'end'),
      userIdsCount:Array.isArray(value.userIds)?value.userIds.length:null,
      userIdsMatch:Array.isArray(value.userIds)&&value.userIds.length===1&&String(value.userIds[0])===String(training.id),
      roomEmpty:value.extraOfficeHoursRoomId==null||value.extraOfficeHoursRoomId==='',
      roomKind:nativeMeetingRoomKind(value.extraOfficeHoursRoomId),
      timeOffTypePresent:typeof value.timeOffType==='string'&&!!value.timeOffType
    };
    try{
      let matching=[],lastEvents=[];
      for(let attempt=0;attempt<3;attempt++){
        if(attempt)await new Promise(resolve=>setTimeout(resolve,500));
        if(nativeMeetingTraining!==training)return;
        lastEvents=await nativeMeetingRead(training.block,[training.id]);matching=lastEvents.filter(e=>nativeMeetingEventMatches(e,training.block,training.id));
        if(matching.length)break;
      }
      if(nativeMeetingTraining!==training)return;
      if(matching.length!==1){
        // Only structural property names and boolean checks; never store calendar event values.
        const near=lastEvents.filter(e=>{try{return instant(e.start)===nativeMeetingMoment(training.block,'start')&&instant(e.end)===nativeMeetingMoment(training.block,'end');}catch(_){return false;}});
        nativeMeetingDiagnostic.calendar={odpovidajiciCas:near.length,odpovidajiciPorada:matching.length,fields:[...new Set(near.flatMap(e=>Object.keys(e.extendedProps||{})).filter(k=>/^[A-Za-z_][A-Za-z0-9_-]{0,80}$/.test(k)))].slice(0,45)};
        throw Error('V kalendáři nebylo nalezeno právě jedno Volno s popisem Porada, stejným terapeutem a časem. Zkopírujte diagnostiku.');
      }
      nativeMeetingDiagnostic.stage='mapování požadavku';
      nativeMeetingDiagnostic.timeOff.calendarTypeVerifiedAsLeave=nativeMeetingVerifiedLeaveType(matching[0].extendedProps.event_type);
      const profile=learnNativeMeetingProfile(url,payload,training.block,training.id,training.resources,matching[0].extendedProps.event_type);
      nativeMeetingDiagnostic.stage='ověření generovaného požadavku';
      nativeMeetingDiagnostic.timeOff.roomCleared=nativeMeetingRoomKind(value.extraOfficeHoursRoomId)==='nonempty-id'&&profile.fields.extraOfficeHoursRoomId?.value==='';
      nativeMeetingRequest(profile,training.block,training.id,training.resources);
      if(nativeProfileScope(state.resources)!==profile.scope)throw Error('Při naučení se změnila pobočka nebo seznam terapeutů.');
      const next=[profile,...nativeMeetingProfiles.filter(p=>p?.scope!==profile.scope)].slice(0,20);localStorage.setItem(NATIVE_MEETING_KEY,JSON.stringify(next));nativeMeetingProfiles=next;
      nativeMeetingTraining=null;nativeMeetingDiagnostic.reason='naučeno a ověřeno';nativeMeetingDiagnostic.stage='hotovo';setNativeMeetingMessage('Naučeno a ověřeno v kalendáři. Další porady lze ukládat přímo do Fyzionu.'+(nativeMeetingDiagnostic.timeOff.roomCleared?' Nepotřebné ID místnosti bude při zápisu nahrazeno prázdnou hodnotou.':'')+' Nejprve ověřte zápis pro jednoho terapeuta.');
    }catch(e){if(nativeMeetingTraining===training){nativeMeetingTraining=null;if(nativeMeetingDiagnostic){
        nativeMeetingDiagnostic.reason='naučení odmítnuto ve fázi: '+(nativeMeetingDiagnostic.stage||'neznámá')+'; ověřte hlášku v panelu';
        const field=['extraOfficeHoursRoomId','timeOffType','userIds','endDate','date','color'].find(k=>new RegExp('(?:^|[^A-Za-z0-9_])'+k+'(?:$|[^A-Za-z0-9_])').test(String(e.message||'')));
        if(field)nativeMeetingDiagnostic.rejectedField=field;
      }setNativeMeetingMessage('Naučení nezdařilo: '+e.message+' Nativní událost mohla být uložena; zkontrolujte kalendář.');}}
  }
  function nativeMeetingFetchObservation(input,init){
    try{
      const raw=typeof input==='string'||input instanceof URL?String(input):input.url;
      const method=String(init?.method||input?.method||'GET').toUpperCase(),url=candidateNativeMeetingURL(raw,method);
      if(!url)return null;
      const training=nativeMeetingTraining,req=new Request(input instanceof Request?input.clone():input,init);
      const contentType=req.headers.get('content-type')||'';
      const kind=contentType.includes('json')?'JSON':contentType.includes('form')?'formulář':'jiný';
      return {training,url,method,kind,body:req.text().catch(()=>null)};
    }catch(_){return null;}
  }
  async function nativeMeetingWrite(request){
    if(!state.transport)throw Error('Chybí přihlášení k Fyzionu.');
    const u=new URL(request.url);if(u.origin!=='https://api.fyzion.cz'||!nativeMeetingRoute(u.pathname)||u.search||u.hash)throw Error('Nepovolený cíl zápisu.');
    const headers=new Headers(state.transport.headers);headers.set('Content-Type','application/json');
    const response=await originalFetch.call(window,u.href,{method:'POST',headers,credentials:state.transport.credentials,body:JSON.stringify(request.payload),signal:AbortSignal.timeout(20000)});
    state.batch=null;state.changes++;state.revision++;
    if(!response.ok)throw Error('Fyzion odmítl zápis (HTTP '+response.status+').');
  }
  const nativeMeetingXhr=new WeakMap();

  const originalFetch = window.fetch;
  function transportOf(request) {
    const headers = new Headers(request.headers);
    for (const name of ['if-none-match', 'if-modified-since', 'range', 'content-length', 'content-type']) headers.delete(name);
    return { headers, credentials: request.credentials || 'same-origin' };
  }
  window.fetch = function(input, init) {
    const observation=nativeMeetingFetchObservation(input,init);
    const info = classify(typeof input === 'string' || input instanceof URL ? String(input) : input.url,
      init?.method || input?.method || 'GET');
    if (!info) {
      let authRequest;
      try {const request=new Request(input,init);if(new URL(request.url).origin==='https://api.fyzion.cz'&&request.method==='GET')authRequest=transportOf(request);}catch(_){}
      const result=originalFetch.apply(this,arguments);
      if(observation)result.then(response=>observation.body.then(raw=>observeNativeMeetingWrite(observation.training,observation.url,raw,response.status,observation.method,observation.kind)),()=>{}).catch(()=>{});
      if(authRequest)result.then(response=>{if(response.ok){state.transport=authRequest;render();}},()=>{});
      return result;
    }
    try { info.transport = transportOf(new Request(input, init)); } catch (_) {}
    const token = begin(info);
    let promise;
    try { promise = originalFetch.apply(this, arguments); }
    catch (e) { finish(info, token, 0, null); throw e; }
    return promise.then(response => {
      response.clone().json().then(body => finish(info, token, response.status, body), () => finish(info, token, response.status, null));
      return response;
    }, e => { finish(info, token, 0, null); throw e; });
  };
  const originalOpen = XMLHttpRequest.prototype.open;
  const originalSend = XMLHttpRequest.prototype.send;
  const originalSetHeader = XMLHttpRequest.prototype.setRequestHeader;
  const xhrInfo = new WeakMap();
  XMLHttpRequest.prototype.open = function(method, url) {
    nativeMeetingXhr.delete(this);
    const observedURL=candidateNativeMeetingURL(url,method);if(observedURL)nativeMeetingXhr.set(this,{url:observedURL,training:nativeMeetingTraining,method:String(method).toUpperCase(),kind:'jiný'});
    let info = classify(String(url), method);
    if(!info){try{const u=new URL(String(url),location.href);if(u.origin==='https://api.fyzion.cz'&&String(method).toUpperCase()==='GET')info={type:'auth'};}catch(_){}}
    if (info) info.transport = { headers: new Headers(), credentials: 'same-origin' };
    xhrInfo.set(this, info);
    return originalOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.setRequestHeader = function(name, value) {
    const observed=nativeMeetingXhr.get(this);if(observed&&String(name).toLowerCase()==='content-type')observed.kind=String(value).includes('json')?'JSON':String(value).includes('form')?'formulář':'jiný';
    const info = xhrInfo.get(this);
    if (info) info.transport.headers.append(name, value);
    return originalSetHeader.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function() {
    const observation=nativeMeetingXhr.get(this),raw=arguments[0];
    if(observation)this.addEventListener('loadend',()=>{void observeNativeMeetingWrite(observation.training,observation.url,typeof raw==='string'&&raw.length<=20000?raw:null,this.status,observation.method,observation.kind);},{once:true});
    const info = xhrInfo.get(this);
    if (info) {
      info.transport.credentials = this.withCredentials ? 'include' : 'same-origin';
      if(info.type==='auth'){
        this.addEventListener('loadend',()=>{if(this.status>=200&&this.status<300){state.transport=info.transport;render();}},{once:true});
        return originalSend.apply(this,arguments);
      }
      const token = begin(info);
      this.addEventListener('loadend', () => {
        let body = null;
        try { body = this.responseType === 'json' ? this.response : JSON.parse(this.responseText); } catch (_) {}
        finish(info, token, this.status, body);
      }, { once: true });
    }
    return originalSend.apply(this, arguments);
  };
  async function readApi(url, transport, signal) {
    const u = new URL(url);
    if (u.origin !== 'https://api.fyzion.cz' || !['/v1/calendar-users/events/', '/v1/calendar-users/resources/'].includes(u.pathname))
      throw Error('Nepovolený zdroj dat.');
    const response = await originalFetch.call(window, u.href, { method: 'GET', headers: new Headers(transport.headers),
      credentials: transport.credentials, cache: 'no-store', signal });
    if (response.status === 401 || response.status === 403)
      throw Error('Přihlášení vypršelo nebo přístup nebyl povolen. Obnovte Fyzion a zkuste hledání znovu.');
    if (response.status !== 200) throw Error(`Načítání selhalo (${response.status}). Výsledky nebyly použity.`);
    return response.json();
  }
  async function closeTherapistMenu(combo) {
    if(combo.getAttribute('aria-expanded')!=='true')return;
    combo.focus();
    for(const type of ['keydown','keyup'])combo.dispatchEvent(new KeyboardEvent(type,{key:'Escape',code:'Escape',keyCode:27,which:27,bubbles:true}));
    await new Promise(resolve=>setTimeout(resolve,150));
    if(combo.getAttribute('aria-expanded')==='true')for(const type of ['mousedown','mouseup','click'])
      document.body.dispatchEvent(new MouseEvent(type,{bubbles:true,composed:true,button:0}));
    await waitFor(()=>combo.getAttribute('aria-expanded')!=='true','Nabídku terapeutů se nepodařilo zavřít.');
  }
  // FYZION_THERAPIST_FILTER_REPAIR_V1
  function fyzionNativeTherapistFields(resources) {
    if(!/^\/calendar(?:\/|$)/.test(location.pathname))return [];
    const visible=e=>!!e?.getClientRects().length&&getComputedStyle(e).visibility!=='hidden'&&!e.closest('[hidden],[aria-hidden="true"]');
    const hits=new Map();
    for(const field of new Set([...document.querySelectorAll('.q-select--multiple'),...document.querySelectorAll('.q-select[aria-multiselectable="true"],.q-select:has([role=combobox][aria-multiselectable="true"])')])){
      if(!visible(field)||field.closest('[role="dialog"]')||field.closest('form.q-form')?.querySelector('.date-time__input-group'))continue;
      const combo=field.querySelector('input[role="combobox"],[role="combobox"]');
      if(!combo||!field.querySelector('.q-field__control'))continue;
      const prior=hits.get(combo);if(!prior||prior.contains(field))hits.set(combo,field);
    }
    const fields=[...hits.values()];
    const named=fields.filter(field=>{
      const combo=field.querySelector('[role="combobox"]');
      const labels=[field.getAttribute('aria-label'),field.getAttribute('title'),combo.getAttribute('aria-label'),combo.getAttribute('placeholder'),
        ...[...field.querySelectorAll('.q-field__label,.q-field__before,.q-field__native .ellipsis,.q-field__native > span')].map(e=>e.textContent),field.closest('label')?.textContent,
        ...[...(combo.labels||[])].filter(l=>!l.contains(combo)).map(l=>l.textContent)];
      for(const node of [field,combo])for(const id of (node.getAttribute('aria-labelledby')||'').split(/\s+/).filter(Boolean))labels.push(document.getElementById(id)?.textContent);
      return labels.some(t=>/^(?:(?:vyber(?:te)?(?: si)?|vyberu|vybrat|zvolte|zvolit|filtr|zobrazit|zobrazeni)\s+)?(?:terapeut(?:i|y|a|u|uv)?|fyzioterapeut(?:i|y|a|u)?|therapists?|uzivatele|uzivatelu)(?:\b|:)/.test(normalize(t)));
    });
    if(named.length)return named;
    const known=new Set((resources||state.resources||[]).map(r=>normalize(r.title).replace(/\s+/g,' ')).filter(Boolean));
    return fields.filter(field=>[...field.querySelectorAll('.q-field__native .ellipsis,.q-chip__content')]
      .some(n=>known.has(normalize(n.textContent).replace(/\s+/g,' '))));
  }
  async function setTherapistSelection(resources, desiredIds, check, progress=()=>{}, additive=false) {
    const names=new Map(),wanted=new Set(desiredIds),resourceIds=new Set();
    for(const r of resources){
      const name=normalize(r.title).replace(/\s+/g,' ');
      if(!r.id||!name||names.has(name)||resourceIds.has(r.id))throw Error('Seznam obsahuje nejednoznačná jména nebo ID terapeutů. Výběr proveďte ručně.');
      names.set(name,r.id);resourceIds.add(r.id);
    }
    const visible=e=>e.getClientRects().length>0;
    const fields=fyzionNativeTherapistFields(resources);
    if(fields.length!==1)throw Error('Otevřete Kalendář. Filtr terapeutů se nepodařilo jednoznačně najít.');
    const field=fields[0],combo=field.querySelector('[role="combobox"]');
    if(!combo)throw Error('Chybí ovládání filtru terapeutů.');
    let list;
    try{
      if(combo.getAttribute('aria-expanded')!=='true')field.querySelector('.q-field__control').click();
      list=await waitFor(()=>{const l=document.getElementById(combo.getAttribute('aria-controls'));return l&&visible(l)&&l.querySelector('[role="option"]')?l:null;},'Nabídka terapeutů se neotevřela.');
      let scroller=null;
      for(let e=list;e&&e!==document.body;e=e.parentElement){
        if(e.scrollHeight>e.clientHeight+2&&/(auto|scroll|overlay)/.test(getComputedStyle(e).overflowY)){scroller=e;break;}
      }
      const readOptions=()=>{
        const live=document.getElementById(combo.getAttribute('aria-controls'));
        if(live&&visible(live))list=live;
        if(!list||!visible(list))return [];
        const ids=new Set();
        return [...list.querySelectorAll('[role="option"]')].map(element=>{
        const name=normalize(element.querySelector('.q-item__label')?.textContent).replace(/\s+/g,' '),id=names.get(name),selected=element.getAttribute('aria-selected');
        if(!id||ids.has(id))throw Error('Nabídka obsahuje neznámou nebo duplicitní položku. Výběr proveďte ručně.');
        ids.add(id);
        if(!['true','false'].includes(selected))throw Error('Nelze určit stav výběru terapeuta.');
        return{element,id,selected:selected==='true',disabled:element.getAttribute('aria-disabled')==='true'};
      });};
      async function scan(visit){
        const seen=new Set();
        if(scroller){scroller.scrollTop=0;scroller.dispatchEvent(new Event('scroll'));await new Promise(r=>setTimeout(r,100));}
        for(let page=0;page<250;page++){
          check();
          for(const option of readOptions())if(!seen.has(option.id)){seen.add(option.id);await visit(option);}
          if(!scroller||scroller.scrollTop+scroller.clientHeight>=scroller.scrollHeight-2)return seen;
          const before=scroller.scrollTop;scroller.scrollTop+=Math.max(1,Math.floor(scroller.clientHeight*.65));scroller.dispatchEvent(new Event('scroll'));
          await new Promise(r=>setTimeout(r,100));
          if(scroller.scrollTop===before)throw Error('Nelze projít celý seznam terapeutů.');
        }
        throw Error('Seznam terapeutů je příliš dlouhý.');
      }
      const available=await scan(async option=>{
        if(additive&&option.selected)wanted.add(option.id);
        if(option.disabled&&option.selected!==wanted.has(option.id))throw Error('Některého terapeuta nelze přepnout.');
      });
      if([...wanted].some(id=>!available.has(id)))throw Error('Požadovaný terapeut chybí v aktuálním filtru. Zkontrolujte pracoviště.');
      let changed=0;
      await scan(async option=>{
        if(option.selected===wanted.has(option.id))return;
        check();
        const currentOption=readOptions().find(o=>o.id===option.id);
        if(currentOption?.selected===wanted.has(option.id))return;
        if(!currentOption)throw Error('Položka terapeuta zmizela. Zkontrolujte částečný výběr ve filtru.');
        currentOption.element.click();changed++;progress(changed);
        await waitFor(()=>{
          check();const current=readOptions().find(o=>o.id===option.id);
          return current&&current.selected===wanted.has(option.id);
        },'Přepnutí terapeuta nebylo potvrzeno. Seznam může být změněn částečně.');
      });
      const actual=new Set();await scan(async option=>{if(option.selected)actual.add(option.id);});
      if(actual.size!==wanted.size||[...wanted].some(id=>!actual.has(id)))throw Error('Výběr neodpovídá zadání. Zkontrolujte filtr terapeutů.');
      return actual.size;
    }finally{await closeTherapistMenu(combo);}
  }
  async function ensureTherapistVisible(date, resourceId, title) {
    const hasColumn=()=>[...document.querySelectorAll('td.fc-timegrid-col[data-date][data-resource-id]')]
      .some(e=>e.dataset.date===date&&e.dataset.resourceId===resourceId);
    if(hasColumn())return;
    const expected=normalize(title).replace(/\s+/g,' '),resources=state.resources||[];
    if(!expected||resources.filter(r=>r.id===resourceId&&normalize(r.title).replace(/\s+/g,' ')===expected).length!==1)
      throw Error('Terapeuta nelze jednoznačně ověřit. Vyberte jeho sloupec ručně.');
    const path=location.pathname;
    const check=()=>{if(location.pathname!==path)throw Error('Kalendář se během výběru změnil.');};
    await setTherapistSelection(resources,[resourceId],check,()=>{},true);
    await waitFor(hasColumn,'Terapeut byl vybrán, ale jeho sloupec se neobjevil. Zkontrolujte zobrazení kalendáře.',10000);
  }
  async function navigateCalendarDate(date,check=()=>{}) {
    check();
    const visible = element => element.getClientRects().length > 0;
    const visiblePickers = () => [...document.querySelectorAll('.q-date__main')].filter(visible);
    let pickers = visiblePickers();
    if (pickers.length > 1) throw Error('Je otevřeno více výběrů data. Zavřete je a zkuste termín znovu.');
    if (!pickers.length) {
      const headers = [...document.querySelectorAll('.switcher__header.cursor-pointer')].filter(e => visible(e) && /\b\d{4}\b/.test(e.textContent));
      if (headers.length !== 1) throw Error('Otevřete stránku Kalendář. Ovládání data se nepodařilo jednoznačně najít.');
      headers[0].click();
      await waitFor(() => visiblePickers().length === 1, 'Výběr data se neotevřel.');
      pickers = visiblePickers();
    }
    const picker = pickers[0];
    await choosePickerDate(picker, date);
    check();
    const close = [...picker.querySelectorAll('.q-date__actions button')].find(b => ['zavrit', 'close'].includes(normalize(b.textContent)));
    if (visible(picker) && close && !close.disabled) close.click();
    await waitFor(() => [...document.querySelectorAll('td.fc-timegrid-col[data-date],th.fc-col-header-cell[data-date]')].some(e => e.dataset.date === date),
      'Den byl vybrán, ale jeho zobrazení v kalendáři se nepodařilo potvrdit. Zkontrolujte datum ručně.', 10000);
    await waitFor(() => !state.pending.size, 'Kalendář ještě nenačetl události. Zkontrolujte zvolený den.', 10000);
    check();
  }
  async function navigateToSlot(slot, resourceId) {
    const holiday=holidayInInterval(slot.start,slot.end);
    if(holiday)throw Error(holiday+' – rezervace ve svátek je zablokována.');
    const meeting=meetingConflict(resourceId,slot.start,slot.end);
    if(meeting)throw Error(meetingMessage(meeting));
    const date = parts(slot.start).date;
    await navigateCalendarDate(date);
    await ensureTherapistVisible(date, resourceId, slot.title);
    await waitFor(() => !state.pending.size, 'Kalendář ještě načítá události zapnutého terapeuta.', 10000);
    const clock = parts(slot.start).time;
    const rows = [...document.querySelectorAll('.fc-timegrid-slot-lane[data-time]')];
    const row = rows.filter(e => e.dataset.time <= clock).sort((a, b) => b.dataset.time.localeCompare(a.dataset.time))[0];
    if (row) row.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' });
    const column = [...document.querySelectorAll('td.fc-timegrid-col[data-date][data-resource-id]')].find(e => e.dataset.date === date && e.dataset.resourceId === resourceId);
    if (column) {
      const old = column.style.outline;
      column.style.outline = '2px solid #ed4374';
      setTimeout(() => { column.style.outline = old; }, 4000);
    }
    return column ? 'Kalendář otevřen na vybraném dni; sloupec terapeuta je dočasně zvýrazněn.' :
      'Kalendář otevřen na vybraném dni. Terapeut není v aktuálním zobrazení — vyberte jej ve filtru.';
  }
  // Přenos probíhá přes skutečné ovládací prvky; nikdy neodesílá formulář.
  const visitVisible = node => !!node && node.getClientRects().length > 0;
  function visitField(form, name) {
    const matches=[...form.querySelectorAll('label.q-field')].filter(label=>
      normalize(label.querySelector('.q-field__before p')?.textContent).replace(/\*/g,'').trim()===normalize(name));
    if(matches.length!==1)throw Error('Pole '+name+' není jednoznačné.');
    return matches[0];
  }
  function visitForm() {
    const forms=[...document.querySelectorAll('form.q-form')].filter(form=>visitVisible(form)&&
      form.querySelector('.date-time__input-group')&&[...form.querySelectorAll('.q-field__before p')].some(p=>normalize(p.textContent).replace(/\*/g,'').trim()==='klient'));
    if(forms.length>1)throw Error('Je otevřeno více formulářů návštěvy.');
    return forms[0];
  }
  function visitInput(input,value) {
    if(!input||input.disabled||input.readOnly)throw Error('Pole návštěvy nelze upravit.');
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);
    input.dispatchEvent(new Event('input',{bubbles:true}));
    input.dispatchEvent(new Event('change',{bubbles:true}));input.blur();
  }
  async function visitSelect(field, title, patientId=null, matchesTitle=null, matchesOption=null, check=()=>{}) {
    check();
    const matchesText=matchesTitle||((text)=>normalize(text)===normalize(title));
    const combo=field.querySelector('[role="combobox"]');
    if(!combo)throw Error('Výběrové pole není dostupné.');
    const current=field.querySelector('.q-field__native .ellipsis')?.textContent.trim();
    if(!patientId&&!matchesOption&&matchesText(current))return true;
    field.querySelector('.q-field__control').click();
    try {
      await waitFor(()=>{check();return combo.getAttribute('aria-expanded')==='true';},'Nabídka se neotevřela.');
      const matches=await waitFor(()=>{
        check();
        let list=document.getElementById(combo.getAttribute('aria-controls'));
        if(!list||!visitVisible(list)){
          const lists=[...document.querySelectorAll('[role="listbox"]')].filter(visitVisible);
          if(lists.length!==1)return null;
          list=lists[0];
        }
        let options=[...list.querySelectorAll('[role="option"]')].filter(visitVisible);
        if(!options.length)options=[...list.querySelectorAll('.q-item--clickable')].filter(visitVisible);
        const found=options.filter(option=>patientId ?
          option.getAttribute('data-patient-id')===patientId||[...option.querySelectorAll('a[href]')].some(a=>patientCardKey(new URL(a.href,location.href).pathname)===patientId) :
          matchesOption?matchesOption(option):matchesText(option.querySelector('.q-item__label:not(.q-item__label--caption)')?.textContent||option.textContent));
        if(found.length>1)throw Error('Nabídka obsahuje více shodných položek. Vyberte položku ručně.');
        return found.length===1?found:null;
      },'Požadovaná položka se v nabídce nenačetla nebo není dostupná. Vyberte jej ručně.',10000);
      check();matches[0].click();
      await waitFor(()=>{check();return combo.getAttribute('aria-expanded')!=='true';},'Výběr nebyl potvrzen.');
      await waitFor(()=>{check();return patientId ? !!field.querySelector('.q-field__native .ellipsis')?.textContent.trim() :
        matchesText(field.querySelector('.q-field__native .ellipsis')?.textContent);},
        'Formulář nepotvrdil vybranou položku.',10000);
      return true;
    } catch(error){if(matchesTitle)error.noRetry=true;throw error;}
    finally {
      // Escape a klikání na body mohou zavřít celý dialog nové návštěvy.
      // Nabídku zavíráme jen jejím vlastním ovládáním uvnitř formuláře.
      if(field.isConnected&&combo.getAttribute('aria-expanded')==='true'){
        check();
        const control=field.querySelector('.q-field__control');
        if(!control)throw Error('Nabídku nelze bezpečně zavřít. Zavřete ji ručně.');
        control.click();
        await waitFor(()=>{check();return combo.getAttribute('aria-expanded')!=='true';},'Nabídka zůstala otevřená. Zavřete ji ručně.',2000);
      }
    }
  }
  function newVisitButtonText(button) {
    const explicit=button.getAttribute('aria-label');
    if(explicit)return normalize(explicit).replace(/^\+\s*/, '').trim();
    const copy=button.cloneNode(true);
    copy.querySelectorAll('i,.q-icon,svg,.q-focus-helper').forEach(node=>node.remove());
    return normalize(copy.textContent).replace(/^\+\s*/, '').replace(/\s+/g,' ').trim();
  }
  function visitPatientId(form) {
    const field=visitField(form,'Klient');
    const ids=new Set([...field.querySelectorAll('[data-patient-id],a[href]')].map(node=>
      node.getAttribute('data-patient-id')||patientCardKey(new URL(node.href,location.href).pathname)).filter(Boolean));
    if(ids.size>1)throw Error('Totožnost klienta ve formuláři není jednoznačná.');
    return [...ids][0]||null;
  }
  async function openVisitFromCard(patientId, check=()=>{}, onOpening=()=>{}) {
    check();
    const currentId=patientCardKey(location.pathname);
    if(patientId&&currentId!==patientId)throw Error('Tento návrh pochází z jiné karty klienta. Otevřete Fyzion+ z aktuální karty a vyberte termín znovu.');
    let form=visitForm();
    const existing=!!form;
    if(existing&&(!patientId||visitPatientId(form)!==patientId))throw Error('Otevřený formulář nelze bezpečně přiřadit klientovi. Zavřete jej a spusťte přípravu z karty klienta.');
    if(!form){
      const buttons=[...document.querySelectorAll('button,a')].filter(button=>
        (visitVisible(button)||button.hasAttribute('data-fyzion-plus-hidden-new-visit'))&&!button.closest('form,[role="dialog"],.q-dialog')&&!button.disabled&&button.getAttribute('aria-disabled')!=='true'&&
        ['nova navsteva','navsteva'].includes(newVisitButtonText(button)));
      if(buttons.length!==1)throw Error('Tlačítko + Návštěva / Nová návštěva nebylo jednoznačně nalezeno na kartě. Otevřete formulář ručně a klikněte na Připravit návštěvu znovu.');
      check();onOpening();buttons[0].click();
      form=await waitFor(()=>{check();return visitForm();},'Formulář Nová návštěva se po kliknutí neotevřel.',TIMEOUTS.form);
    }
    await waitFor(()=>{
      check();
      const live=visitForm();if(!live)return false;
      try {
        const fields=['Klient','Terapeut','Délka (min.)'].map(name=>visitField(live,name));
        const inputs=[...live.querySelectorAll('.date-time__input-group input.q-field__native')];
        const controls=[fields[1].querySelector('[role="combobox"]'),fields[2].querySelector('input.q-field__native'),...inputs];
        if(inputs.length!==2||controls.some(input=>!input||input.disabled||input.getAttribute('aria-disabled')==='true'))return false;
        if(currentId&&!fields[0].querySelector('.q-field__native .ellipsis')?.textContent.trim())return false;
        // Před zahájením zápisu může Vue úvodní formulář nahradit po načtení dat.
        form=live;
        const id=visitPatientId(live);
        if(id&&id!==patientId)return false;
        return true;
      }catch(_){return false;}
    },'Formulář nebo předvyplnění klienta ještě není připravené. Údaje termínu nebyly změněny.',TIMEOUTS.form);
    return form;
  }
  async function waitForVisitSettled(check=()=>{}) {
    let last=null,lastInputs=[],signature='',stableSince=Date.now();
    return waitFor(()=>{
      check();
      const form=visitForm();if(!form)return false;
      try {
        const inputs=[...form.querySelectorAll('.date-time__input-group input.q-field__native'),visitField(form,'Délka (min.)').querySelector('input.q-field__native'),visitField(form,'Terapeut').querySelector('[role="combobox"]')];
        if(inputs.length!==4||inputs.some(input=>!input||!input.isConnected||input.disabled))return false;
        const next=inputs.map(input=>input.value||'').join('|')+'|'+['Klient','Služba','Terapeut','Místnost'].map(name=>visitField(form,name).querySelector('.q-field__native .ellipsis')?.textContent||'').join('|');
        if(form!==last||inputs.some((input,i)=>input!==lastInputs[i])||next!==signature){last=form;lastInputs=inputs;signature=next;stableSince=Date.now();return false;}
        return Date.now()-stableSince>=1000?form:false;
      }catch(_){return false;}
    },'Formulář se nedokončil načítat. Zkuste přípravu znovu.',TIMEOUTS.form);
  }
  async function retryVisitPreparation(attempt, canRetry) {
    for(let number=0;number<3;number++){
      try{return await attempt(number);}
      catch(error){if(number===2||!canRetry(error))throw error;}
    }
  }
  async function settleVisitValues(checkValues) {
    const deadline=Date.now()+TIMEOUTS.settle;let stableSince=Date.now();
    while(Date.now()<deadline){
      await new Promise(resolve=>setTimeout(resolve,100));
      if(!checkValues())stableSince=Date.now();
      else if(Date.now()-stableSince>=3000)return;
    }
    throw Error('Fyzion opakovaně přepisuje datum, čas nebo délku. Údaje nejsou potvrzené; zkontrolujte formulář ručně.');
  }
  function serviceNameMatches(actual, expected, duration=null) {
    const clean=text=>normalize(text).replace(/\s+/g,'').replace(/[().]/g,'');
    const candidate=clean(actual),target=clean(expected),minutes=/(15|30|45)min$/.exec(target)?.[1];
    return candidate===target||!!minutes&&candidate===target+minutes+'min'||target==='terapie'&&[15,30].includes(duration)&&candidate==='terapie'+duration+'min';
  }
  function serviceOptionMatches(option, expected, minutes) {
    const name=option.querySelector('.q-item__label:not(.q-item__label--caption)')?.textContent||'';
    if(!serviceNameMatches(name,expected,minutes))return false;
    const durations=[...String(option.textContent||'').matchAll(/(?:^|[^\d])(\d+)\s*min(?:ut(?:a|y)?|utes?)?\b/gi)].map(match=>Number(match[1]));
    // U shodných názvů je rozhodující délka v celé položce, včetně pravého sloupce.
    return durations.length>0&&durations.every(value=>value===minutes);
  }
  function serviceForDuration(minutes) {
    return ({15:'Terapie',30:'Terapie',45:'komplexní terapie 45min'})[minutes]||null;
  }
  async function verifyVisitSlot(slot, signal, check, includeOvertime=true, blocking) {
    check();
    if(!slot||!Number.isFinite(slot.start)||slot.start<=Date.now())throw Error('Termín již začal nebo není platný. Vyhledejte nový.');
    const holiday=holidayInInterval(slot.start,slot.end);
    if(holiday)throw Error(holiday+' – rezervace ve svátek je zablokována.');
    const meeting=meetingConflict(slot.resourceId,slot.start,slot.end);
    if(meeting)throw Error(meetingMessage(meeting));
    if(!state.transport)throw Error('Chybí přihlášení. Otevřete kalendář.');
    const auth={headers:new Headers(state.transport.headers),credentials:state.transport.credentials};
    const resources=arrayOf(await readApi('https://api.fyzion.cz/v1/calendar-users/resources/',auth,signal));check();
    const resource=resources.find(r=>r.id===slot.resourceId);
    if(!resource||normalize(resource.title)!==normalize(slot.title)||resources.filter(r=>normalize(r.title)===normalize(slot.title)).length!==1)
      throw Error('Terapeuta nelze jednoznačně ověřit podle jména a ID. Vyberte jej ručně.');
    const date=parts(slot.start).date,url=new URL('https://api.fyzion.cz/v1/calendar-users/events/');
    url.searchParams.set('start',new Date(localMs(date,'00:00:00')).toISOString());
    url.searchParams.set('end',new Date(localMs(nextDay(date),'00:00:00')).toISOString());url.searchParams.append('user_ids',slot.resourceId);
    const events=availabilityOnly(arrayOf(await readApi(url,auth,signal)));check();
    if(!previewModel(slot,resource,events,Date.now(),includeOvertime,blocking).free)throw Error('Termín již není volný. Spusťte nové hledání.');
  }
  async function prepareVisit(slot, patientId, progress=()=>{}, signal, includeOvertime=true, blocking) {
    const path=location.pathname,deadline=Date.now()+TIMEOUTS.preparation;
    if(!patientId||patientCardKey(path)!==patientId)throw Error('Spusťte přípravu z karty požadovaného klienta.');
    let boundForm=null,clientSignature=null,contextPath=path,openingFromCard=false;
    let form,cancelled=false,serviceAttempts=0,serviceSelected=false;
    const requestedService=serviceForDuration((slot.end-slot.start)/MIN);
    // focus()/blur() mohou vyvolat důvěryhodné change události i při našem zápisu.
    // Ruční zásah rozpoznáváme podle uživatelského záměru před samotnou změnou.
    const onEdit=event=>{
      if(!event.isTrusted)return;
      const target=event.target;
      if(event.type==='pointerdown'||event.type==='keydown'||
        event.type==='beforeinput'&&target?.closest?.('form.q-form,[role="listbox"],.q-menu'))cancelled=true;
    };
    const events=['beforeinput','pointerdown','keydown'];
    events.forEach(type=>document.addEventListener(type,onEdit,true));
    const check=()=>{
      if(cancelled||signal?.aborted)throw Error('Příprava přerušena uživatelem.');
      if(Date.now()>=deadline)throw Error('Vypršel celkový limit přípravy (120 sekund).');
      const currentPatient=patientCardKey(location.pathname);
      if(currentPatient&&currentPatient!==patientId)throw Error('Otevřela se karta jiného klienta. Příprava byla zastavena.');
      if(openingFromCard&&location.pathname!==contextPath&&
        (currentPatient!==patientId||!/\/new\/?$/.test(location.pathname)))throw Error('Otevřela se neočekávaná stránka místo nové návštěvy.');
      const queryPatient=new URLSearchParams(location.search||'').get('patientId');
      if(queryPatient&&queryPatient!==patientId)throw Error('Formulář v adrese odkazuje na jiného klienta.');
      // Vlastní otevření nové návštěvy může přejít z karty na jinou adresu.
      // Přechod povolujeme pouze mezi naším kliknutím a ustálením formuláře.
      if(!openingFromCard&&location.pathname!==contextPath)throw Error('Stránka se během přípravy změnila. Spusťte přípravu znovu.');
      if(boundForm){
        if(visitForm()!==boundForm||!boundForm.isConnected)throw Error('Formulář byl zavřen nebo nahrazen.');
        const id=visitPatientId(boundForm),name=visitField(boundForm,'Klient').querySelector('.q-field__native .ellipsis')?.textContent.trim();
        if(id&&id!==patientId||name!==clientSignature)throw Error('Klient ve formuláři se změnil.');
      }
    };
    try {
      progress('Ověřuji aktuální dostupnost termínu…');
      await verifyVisitSlot(slot,signal,check,includeOvertime,blocking);check();
      progress('Otevírám formulář návštěvy…');
      await openVisitFromCard(patientId,check,()=>{openingFromCard=true;});
      progress('Čekám na dokončení načítání formuláře…');
      // Totožnost DOM uzlu a klienta uzamkneme až po dokončení úvodního překreslení.
      boundForm=await waitForVisitSettled(check);
      clientSignature=visitField(boundForm,'Klient').querySelector('.q-field__native .ellipsis')?.textContent.trim();
      if(!clientSignature)throw Error('Fyzion dosud nepředvyplnil klienta. Zavřete formulář a zkuste přípravu znovu.');
      contextPath=location.pathname;openingFromCard=false;
      check();
      await retryVisitPreparation(async()=>{
        check();form=await waitForVisitSettled(check);
    if(requestedService&&!serviceSelected&&serviceAttempts<2){
      serviceAttempts++;progress('Vybírám službu '+requestedService+'…');
      try{serviceSelected=await visitSelect(visitField(form,'Služba'),requestedService,null,text=>serviceNameMatches(text,requestedService,(slot.end-slot.start)/MIN),option=>serviceOptionMatches(option,requestedService,(slot.end-slot.start)/MIN),check);}
      catch(error){check();progress('Službu se nepodařilo vybrat. Pokračuji v doplnění termínu…');}
      check();form=await waitForVisitSettled(check);
    }
    progress('Doplňuji terapeuta, délku, datum a čas…');
    const therapist=visitField(form,'Terapeut');
    if(!await visitSelect(therapist,slot.title,null,null,null,check))throw Error('Terapeut nebyl jednoznačně nalezen v nabídce. Vyberte jej ručně.');
    check();form=await waitForVisitSettled(check);
    const duration=String((slot.end-slot.start)/MIN);
    visitInput(visitField(form,'Délka (min.)').querySelector('input.q-field__native'),duration);
    // Služba a délka mohou ve Vue spustit přepočet času. Čas zapisujeme až po něm.
    form=await waitForVisitSettled(check);
    const {date,time}=parts(slot.start),[y,m,d]=date.split('-');
    function currentInputs(){
      const live=visitForm();if(!live)throw Error('Formulář byl během přípravy zavřen.');
      const inputs=[...live.querySelectorAll('.date-time__input-group input.q-field__native')];
      if(inputs.length!==2)throw Error('Datum a čas nemají očekávanou strukturu.');
      form=live;return inputs;
    }
    const old=currentInputs()[0].value;
    const dateValue=currentInputs()[0].type==='date'||/^\d{4}-\d{2}-\d{2}$/.test(old)?date:
      /^\d{2}\.\d{2}\.\d{4}$/.test(old)?`${d}.${m}.${y}`:`${Number(d)}. ${Number(m)}. ${y}`;
    visitInput(currentInputs()[0],dateValue);
    await new Promise(resolve=>setTimeout(resolve,250));check();
    visitInput(currentInputs()[1],time.slice(0,5));
    // Potvrzení vyžaduje 3 sekundy beze změny. Pozdní přepis služby opravíme automaticky.
    await settleVisitValues(()=>{
      check();const inputs=currentInputs();
      if(serviceSelected&&!serviceNameMatches(visitField(form,'Služba').querySelector('.q-field__native .ellipsis')?.textContent,requestedService,(slot.end-slot.start)/MIN))serviceSelected=false;
      if(normalize(visitField(form,'Terapeut').querySelector('.q-field__native .ellipsis')?.textContent)!==normalize(slot.title))throw Error('Formulář změnil terapeuta.');
      let changed=false;
      const length=visitField(form,'Délka (min.)').querySelector('input.q-field__native');
      if(Number(length.value)!==Number(duration)){visitInput(length,duration);changed=true;}
      if(parseVisitDate(inputs[0].value)!==date){visitInput(inputs[0],dateValue);changed=true;}
      if(timeMinute(inputs[1].value)!==timeMinute(time)){visitInput(inputs[1],time.slice(0,5));changed=true;}
      return !changed;
    });
      },error=>!error.noRetry&&!cancelled&&!!visitForm()&&!/více|nejednoznač|ruční úprav/.test(error.message));
    // Pomocné POST požadavky formuláře také mění state.changes. Dostupnost proto
    // potvrzujeme čerstvým čtením místo záměny každého POST za změnu kalendáře.
    const valueSignature=()=>JSON.stringify([
      ...[...form.querySelectorAll('.date-time__input-group input.q-field__native')].map(input=>input.value),
      visitField(form,'Délka (min.)').querySelector('input.q-field__native')?.value,
      ...['Klient','Služba','Terapeut','Místnost'].map(name=>visitField(form,name).querySelector('.q-field__native .ellipsis')?.textContent||'')
    ]);
    check();const confirmedValues=valueSignature();
    progress('Znovu ověřuji dostupnost připraveného termínu…');
    await verifyVisitSlot(slot,signal,check,includeOvertime,blocking);check();
    if(valueSignature()!==confirmedValues)throw Error('Údaje formuláře se během závěrečného ověření změnily. Zkontrolujte je a spusťte přípravu znovu.');
    const client=visitField(form,'Klient').querySelector('.q-field__native .ellipsis')?.textContent.trim();
    return 'Předvyplněno datum, čas, délka a terapeut. '+(client?'Klient předvyplněný Fyzionem zůstal zachovaný.':'Klient není vybraný — doplňte jej nebo otevřete návštěvu z karty klienta.')+(serviceSelected?' Služba: '+requestedService+'.':' POZOR: služba není automaticky ověřená — vyberte ji ručně a zkontrolujte potom čas i délku.')+' Zkontrolujte místnost a všechny údaje. Návštěva není uložená.';
    } finally {events.forEach(type=>document.removeEventListener(type,onEdit,true));}
  }
  function mount() {
    const host = document.createElement('div');
    document.documentElement.append(host);
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>
      :host{all:initial;font-family:Arial,sans-serif;color:#20232a;font-size:14px}
      #activity{position:sticky;bottom:0;height:3px;margin:12px 0 0;z-index:1;border-radius:3px;background:#ed437425;pointer-events:none;overflow:hidden}
      #activity span{display:block;width:35%;height:100%;background:#ed4374;opacity:0}
      #activity[data-active="true"] span{opacity:1;animation:fyzion-progress 1.3s ease-in-out infinite}
      @keyframes fyzion-progress{from{transform:translateX(-110%)}to{transform:translateX(395%)}}
      @media(prefers-reduced-motion:reduce){#activity[data-active="true"] span{animation:none;width:100%}}
      *{box-sizing:border-box}button,input,select{font:inherit}button{cursor:pointer}
      #widget{position:fixed;bottom:20px;left:20px;z-index:2147483646;display:flex;flex-direction:column-reverse;align-items:flex-start;gap:8px;width:max-content;max-width:calc(100vw - 16px)}
      #meeting-editor{border:1px solid #e8def1;border-radius:9px;padding:10px;margin-top:8px;background:#fcf9ff}
      #meeting-week{display:block;color:#6b3289;font-weight:700;background:#f0e5f7;padding:8px;border-radius:6px;margin:6px 0}
      #meeting-times,#meeting-actions{display:flex;gap:8px}
      #meeting-times>div{flex:1;min-width:0}
      #meeting-therapists{max-height:180px;overflow:auto;border:1px solid #ddd;border-radius:6px;padding:6px 10px;margin-top:8px;background:white}
      #meeting-therapists label{display:flex;align-items:center;gap:8px;margin:6px 0;cursor:pointer}
      #meeting-therapists input{width:auto;margin:0;padding:0}
      #meeting-list{margin-top:12px;padding:0;list-style:none}#meeting-list li{padding:10px 0;border-bottom:1px solid #e3d8e9;display:grid;gap:5px}
      #meeting-list button{width:auto;margin:0 5px 0 0;padding:5px 9px}
      #meeting-save{background:#6e3b87;color:white;border:0;border-radius:6px}
      #toggle{background:#ed4374;color:white;border:0;border-radius:9px;padding:12px 16px;box-shadow:0 2px 12px #0003}
      #panel{background:white;border:1px solid #ddd;border-radius:12px;width:min(420px,calc(100vw - 16px));max-height:min(80vh,calc(100vh - 80px));overflow:auto;padding:18px;box-shadow:0 8px 32px #0003}
      [hidden]{display:none!important}h2{font-size:18px;margin:0 0 12px}p{line-height:1.45;margin:10px 0}label{display:block;margin:12px 0 5px}
      select,input{width:100%;padding:9px;border:1px solid #ccc;border-radius:6px;background:white;color:#20232a}
      #search{width:100%;padding:11px;margin-top:14px;background:#ed4374;color:white;border:0;border-radius:6px}
      button:disabled{opacity:.5;cursor:default}.muted{color:#666;font-size:12px}#status{white-space:pre-line}#results{padding:0;list-style:none}li{padding:9px 0;border-bottom:1px solid #eee}
      #close{border:0;background:none;font-size:20px}strong{font-weight:bold}
      #heading{display:flex;align-items:center;justify-content:space-between;gap:8px;position:sticky;top:-18px;background:white;padding:10px 0;cursor:move;touch-action:none;user-select:none}
      #heading h2{margin:0}#toggle{touch-action:none;user-select:none}#snapshot{color:#945900;font-size:12px}
      .slot-link{display:block;width:100%;text-align:left;border:0;background:transparent;color:#b52854;padding:8px;border-radius:6px}
      .slot-link:hover,.slot-link:focus-visible{background:#fff0f5;outline:1px solid #ed4374}
      #therapist-list{max-height:180px;overflow:auto;border:1px solid #ddd;border-radius:6px;padding:6px 10px;margin-top:8px}
      #therapist-list label{display:flex;align-items:center;gap:8px;margin:6px 0;cursor:pointer}
      #therapist-list input{width:auto;margin:0;padding:0}#selection-actions{display:flex;gap:8px;margin:8px 0}
      #selection-actions button{background:white;border:1px solid #ccc;border-radius:5px;padding:5px 8px}
      details{border-bottom:1px solid #eee;padding:10px 0}summary{cursor:pointer;font-weight:bold}
      .plus-switches label:has(input){display:flex;align-items:center;gap:8px}.plus-switches input[type="checkbox"]{width:auto;margin:0}
      input[type="color"]{height:36px;padding:3px;width:80px}#settings button{margin:5px 4px 5px 0;padding:7px;border:1px solid #ccc;border-radius:6px;background:white}
      #settings a{color:#b52854}#settings summary:focus-visible{outline:2px solid #ed4374}
      #tile-row{display:flex;gap:8px;flex-wrap:wrap;max-width:calc(100vw - 16px)}
      #therapists-toggle{display:inline-flex;align-items:center;justify-content:center;gap:8px;background:#fafbfc;color:#4b5563;border:1px solid #d7dde2;border-radius:5px;padding:5px 9px;font-weight:500;box-shadow:none}
      #therapists-toggle:hover{background:#f0f3f5;border-color:#b7c1ca;color:#263d49}
      #therapists-toggle[aria-expanded="true"]{background:#edf2f4;border-color:#aebec6;color:#263d49}
      #therapists-toggle:focus-visible{outline:2px solid #657e8b;outline-offset:2px}
      #therapists-toggle::after{content:'';width:5px;height:5px;border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;transform:translateY(-2px) rotate(45deg);opacity:.7}
      #therapists-toggle[aria-expanded="true"]::after{transform:translateY(1px) rotate(225deg)}
      #therapists-panel{background:white;border:1px solid #ddd;border-radius:12px;padding:16px;width:min(420px,calc(100vw - 16px));max-height:60vh;overflow:auto;box-shadow:0 8px 32px #0003}
      #therapists-panel button{display:block;width:100%;text-align:left;margin-top:8px;background:#f4f6f5;border:1px solid #dbe0de;padding:10px;border-radius:7px}
      #therapists-panel button:hover{background:#fff0f5}#therapists-now{color:#b52854;font-weight:bold}
      #settings{border:1px solid #ddd;border-radius:8px;padding:10px;margin:12px 0}
      #settings-list{max-height:180px;overflow:auto}#settings-list label{display:flex;align-items:center;gap:8px;margin:8px 0}
      #settings-list input{width:auto;margin:0}#settings-toggle,#settings-reset{background:white;border:1px solid #ccc;border-radius:5px;padding:6px 9px;margin:6px 0}
      #series-fields{margin:12px 0;padding:12px;background:#fff5f8;border:1px solid #f0d0db;border-radius:8px}
      #series-fields label:has(input[type="checkbox"]){display:flex;align-items:center;gap:8px}#series-fields input[type="checkbox"]{width:auto;margin:0}
      .series-plan{margin:12px 0;padding:12px;border:1px solid #ead8df;border-radius:9px;background:#fffafb}.series-plan ol{list-style:none;padding:0;margin:5px 0}
      #results>li.day-group{padding:0;border:1px solid #e4e6e5;border-radius:9px;margin:7px 0;overflow:hidden}
      #results details.day-result{padding:0;border:0}#results .day-result>summary{padding:10px 12px;cursor:pointer;list-style:none;background:#f8f9f8}
      #results .day-result>summary::-webkit-details-marker{display:none}.day-title{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:14px}
      .day-count{font-size:11px;font-weight:normal;color:#666}.day-preview{display:block;margin-top:3px;font-size:12px;color:#666;font-weight:normal}
      .day-chevron{font-size:12px;color:#b52854;display:inline-block;margin-right:5px}.day-result[open] .day-chevron{transform:rotate(90deg)}
      .day-options{list-style:none;margin:0;padding:0 6px}.day-options .slot-link{font-size:13px;padding:9px 6px}
      .slot-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;padding:8px;background:#f8faf9;border:1px solid #e0e7e4;border-radius:9px}
      .slot-actions .slot-link{grid-column:1/-1;min-width:0;padding:10px!important;background:white;border:1px solid #e2e9e6;display:flex;flex-direction:column;gap:5px}
      .slot-date{font-size:14px;font-weight:400;color:#243e47;line-height:1.4}
      .slot-time{font-size:17px;font-weight:500;color:#a52352;line-height:1.25;font-variant-numeric:tabular-nums}
      .slot-therapist{font-size:13px;color:#52646b;line-height:1.4;overflow-wrap:anywhere}
      .slot-actions .alternative-btn{width:100%;min-width:0;min-height:34px;white-space:normal;line-height:1.35}
      :host(.booking-disabled) .prepare-visit,:host(.no-booking-context) .prepare-visit{display:none!important}
      .slot-actions .prepare-visit{grid-column:1/-1;background:#a52352;color:white;font-weight:700;border-color:#a52352;font-size:13px}
      .slot-actions .remove-slot{grid-column:2;justify-self:end;width:36px}
      @media(max-width:360px){.slot-actions{grid-template-columns:minmax(0,1fr)}.slot-actions .remove-slot{grid-column:1}.slot-time{font-size:16px}}
      .remove-slot{width:28px;min-width:28px;height:28px;padding:0!important;font-size:19px!important;line-height:1}
      .alternative-btn{flex:none;font-size:11px;padding:7px;border:1px solid #dab8c6;border-radius:6px;background:white;color:#a52352}
      .alternative-options{list-style:none;margin:8px 0;padding:8px;border:1px solid #e8d5dd;border-radius:7px;background:#fff6f9}
      .alternative-choice{width:100%;text-align:left;border:0;background:transparent;padding:7px;color:#a52352;font-size:12px}
      #patient-options{margin:10px 0;padding:10px;border:1px solid #e2e5e3;border-radius:8px;background:#f9faf9}
      #patient-weekdays{display:flex;gap:6px;flex-wrap:wrap;margin:10px 0}#patient-weekdays label{display:flex;align-items:center;gap:4px;margin:0;font-size:12px;padding:6px;background:white;border-radius:5px}
      #patient-weekdays input{width:auto;margin:0}.patient-times{display:flex;gap:10px}.patient-times>div{flex:1;min-width:0}
    </style><div id="widget"><div id="tile-row"><button id="toggle" title="Kliknutím otevřete nebo zavřete; tažením přesunete celý panel">Volné termíny</button><button id="therapists-toggle" type="button" aria-expanded="false" aria-controls="therapists-panel">Zobrazit terapeuty</button></div>
    <section id="therapists-panel" hidden aria-label="Zobrazení terapeutů"><strong>Zobrazit terapeuty</strong>
      <button id="therapists-now" type="button">Právě pracují</button><button id="therapists-today" type="button">Dnes pracují</button><button id="therapists-all" type="button">Zobrazit všechny terapeuty</button><button id="therapists-none" type="button">Skrýt všechny terapeuty</button>
      <p class="muted">Pracuje pouze s terapeuty povolenými v Nastavení Fyzion+. Dnes pracují: všechny události během dneška včetně minulých a budoucích, přesčasů i volna; přepne kalendář na dnešek. Právě pracují: skutečný dnešní čas v Praze. Zahrnuje terapeuty v pracovní době bez volna a terapeuty s právě probíhající návštěvou či jinou událostí i mimo rozvrh. Samotné volno nebo přestávka se za práci nepočítá. Volba nahradí aktuální výběr sloupců.</p><p id="therapists-message" class="muted" role="status"></p><details id="therapists-diagnostics" hidden><summary>Proč se terapeut zobrazuje nebo nezobrazuje?</summary><p id="therapists-check-time" class="muted"></p><ul id="therapists-reasons"></ul></details></section>
    <section id="panel" hidden><div id="heading" title="Přetažením přesunete okno"><h2>Volné termíny <small style="font-size:11px;color:#777">Fyzion+ ${PLUS_VERSION}</small></h2><button id="close" aria-label="Zavřít">×</button></div>
      <p id="work-scope-note" class="muted"></p>
      <button id="settings-toggle" type="button" aria-expanded="false">Nastavení Fyzion+</button>
      <div id="settings" hidden>
      <details id="meeting-module"><summary>Porady – hromadná blokace</summary>
        <p class="muted">Jednorázová blokace v Fyzion+ a po naučení také skutečná blokující událost <strong>Porada</strong> ve Fyzionu. Zápis ověřujeme pro každého terapeuta.</p>
        <details id="meeting-native"><summary>Nastavení nativního zápisu <span id="meeting-native-summary-state" role="status" aria-live="polite"></span></summary><p id="meeting-native-status" class="muted"></p><button id="meeting-native-learn" type="button">Naučit nativní zápis</button><button id="meeting-native-cancel" type="button" hidden>Zrušit naučení</button><button id="meeting-native-diagnostic" type="button">Zkopírovat diagnostiku</button><p class="muted">Pro naučení vyberte datum, čas a jednoho terapeuta jiného než přihlášený uživatel. Vytvořte úplně nové Volno (Dovolená) pro tohoto terapeuta, vypněte Celý den a do Popisu napište Porada. Neupravujte existující Volno.</p></details>
        <div id="meeting-editor">
          <label for="meeting-title">Název</label><input id="meeting-title" type="text" maxlength="80" value="Porada">
          <label for="meeting-date">Datum</label><input id="meeting-date" type="date">
          <span id="meeting-week" role="status" aria-live="polite"></span>
          <div id="meeting-times"><div><label for="meeting-start">Od</label><input type="time" id="meeting-start" value="12:00"></div><div><label for="meeting-end">Do</label><input type="time" id="meeting-end" value="13:00"></div></div>
          <label for="meeting-scope">Blokovat</label><select id="meeting-scope"><option value="all">Všechny terapeuty</option><option value="selected">Pouze vybrané terapeuty</option></select>
          <div id="meeting-therapists" hidden></div>
          <div id="meeting-actions"><button type="button" id="meeting-save">Přidat blokaci + zapsat Poradu</button><button type="button" id="meeting-cancel" hidden>Zrušit úpravu</button></div>
          <p id="meeting-message" class="muted" role="status" aria-live="polite"></p>
        </div>
        <h3 style="font-size:14px;margin:12px 0 4px">Naplánované blokace</h3><div id="meeting-list"></div>
        <div id="meeting-transfer"><button type="button" id="meeting-export">Export blokací</button><button type="button" id="meeting-import">Import blokací</button><input id="meeting-file" type="file" accept=".json,application/json" hidden></div><p class="muted">Pro další počítače exportujte pouze blokace; import nahradí seznam porad, ostatní nastavení ponechá. Existující návštěvy se nemažou ani nepřesouvají.</p>
      </details>
      <details open><summary>Moduly</summary><div class="plus-switches"><label><input id="plus-nearestVisit" type="checkbox">Automaticky zvýraznit nejbližší návštěvu klienta</label><label><input id="plus-voucherCounter" type="checkbox">Počítadlo dní od vystavení FT poukazu v nové návštěvě</label><label><input id="plus-therapistAutoHide" type="checkbox">Ztlumit tlačítko Zobrazit terapeuty mimo najetí myší</label><label><input id="plus-calendarWeekLabel" type="checkbox">Lichý / sudý týden u data v kalendáři</label><label><input id="plus-bookingModule" type="checkbox">Objednání z karty klienta</label><label><input id="plus-showPreparationMessages" type="checkbox">Zobrazovat hlášky přípravy návštěvy</label><label><input id="plus-therapistsModule" type="checkbox">Zobrazit terapeuty</label><label><input id="plus-seriesModule" type="checkbox">Naplánovat sérii termínů</label><label><input id="plus-includeOvertime" type="checkbox">Zahrnout nepravidelnou pracovní dobu (přesčas)</label></div><p class="muted">Série přidá do Volných termínů počet návštěv a volbu jednoho terapeuta. Vypnutí zobrazení terapeutů nezmění aktuální výběr sloupců.</p></details>


      <details open><summary>Vzhled Fyzionu</summary><div class="plus-switches">
        <label><input id="plus-hideNativeVisitButton" type="checkbox">Skrýt původní tlačítko + Návštěva</label>
        <label><input id="plus-contrast" type="checkbox">Výraznější volno</label>
        <label for="plus-offColor">Barva volna</label><input id="plus-offColor" type="color">
        <label><input id="plus-hidePopup" type="checkbox">Skrýt náhled při najetí myší</label>
        <label><input id="plus-timeLabels" type="checkbox">Časové popisky v kalendáři</label>
        <label><input id="plus-insuranceCodes" type="checkbox">Číselné kódy pojišťoven v seznamu klientů</label>
        <label><input id="plus-hideVisitStatus" type="checkbox">Skrýt nabídku Stav návštěvy</label>
        <label><input id="plus-hatch" type="checkbox">Odlišit šrafované události</label>
        <label for="plus-hatchColor">Barva šrafovaných událostí</label><input id="plus-hatchColor" type="color">
        <label><input id="plus-cashHighlight" type="checkbox">Barevně odlišit události se štítkem KEŠ</label>
        <label for="plus-cashColor">Barva událostí KEŠ</label><input id="plus-cashColor" type="color">
      </div></details>
      <details><summary>Výchozí hledání</summary>
        <label for="plus-duration">Délka návštěvy</label><select id="plus-duration"><option value="15">15 min</option><option value="30">30 min</option><option value="45">45 min</option><option value="60">1 h</option></select>
        <label for="days">Rozsah prohledávání (kalendářní dny)</label><input id="days" type="number" min="1" max="180" step="1" value="90">
        <p class="muted">Celé prohledávané období od data Hledat od. Určuje i to, jak daleko mohou pokračovat série. Maximum 180 dní.</p>
      </details>
      <details><summary>Přenos na jiný počítač</summary><p class="muted">Na novém počítači nainstalujte Fyzion+ a poté importujte nastavení. Import nahrazuje zdejší nastavení.</p>
        <button id="plus-export" type="button">Export nastavení</button><button id="plus-import" type="button">Import nastavení</button>
        <input id="plus-file" type="file" accept=".json,application/json" hidden>
        <button id="plus-reset-position" type="button">Vrátit polohu panelu</button>
        <p><a href="https://raw.githubusercontent.com/bruhaedwin/Fyzion_upravy/main/fyzion-helper.user.js" target="_blank" rel="noopener noreferrer">Instalační odkaz Fyzion+</a></p>
      </details><p id="plus-message" class="muted" aria-live="polite"></p><details id="search-therapists-settings"><summary>Terapeuti dostupní pro hledání</summary><p class="muted">Odškrtnuté terapeuty skryji z nabídky i z volby Všichni. Nastavení se ukládá v tomto prohlížeči.</p>
        <div id="settings-list"></div><button id="settings-reset" type="button">Obnovit všechny terapeuty</button><p id="settings-message" class="muted" aria-live="polite"></p></details>
      <p id="plus-guide"><a href="https://github.com/bruhaedwin/Fyzion_upravy/blob/main/README.md" target="_blank" rel="noopener noreferrer">Návod</a></p></div>
      <p id="status"></p><label for="therapist">Terapeut pro hledání</label><select id="therapist"></select><p class="muted">Pro výběr více terapeutů zvolte Všichni a zaškrtněte požadované terapeuty níže. Výběr funguje i na kartě klienta.</p>
      <div id="therapist-selection" hidden><p class="muted">Zrušte zaškrtnutí terapeutů, které chcete z hledání vynechat.</p>
        <div id="selection-actions"><button id="select-all" type="button">Vybrat všechny</button><button id="select-none" type="button">Zrušit výběr</button></div>
        <div id="therapist-list"></div><p id="selection-count" class="muted"></p></div>
      <label for="duration">Délka návštěvy</label><select id="duration"><option value="15">15 min</option><option value="30" selected>30 min</option><option value="45">45 min</option><option value="60">1 h</option></select>
      <label for="from">Hledat od</label><input id="from" type="date">
      <details id="patient-options"><summary>Možnosti pacienta</summary><div id="patient-weekdays"></div><div class="patient-times">
        <div><label for="patient-from">Nejdříve od</label><input id="patient-from" type="time"></div><div><label for="patient-to">Nejpozději do</label><input id="patient-to" type="time"></div></div>
        <p class="muted">Prázdný čas neomezuje daný okraj dne. Celá návštěva se musí vejít do zvolených hodin v Praze. Platí pro termíny, série i alternativy. Po obnovení stránky použijte Obnovit poslední nastavená data pro načtení předchozího zadání.</p></details>
      <div class="plus-switches"><label><input id="first-within40" type="checkbox">První návštěva do 40 dní</label></div>
      <label for="voucher-issued">Vystavení FT poukazu</label><input id="voucher-issued" type="date" aria-describedby="voucher-note">
      <p id="voucher-note" class="muted">Při zapnutém limitu vyberte datum vystavení FT poukazu. První návštěva nejpozději 40 kalendářních dní od tohoto data, včetně posledního dne. Další termíny série mohou být později, v nastaveném rozsahu hledání.</p><p id="search-range-note" class="muted"></p>
      <div id="series-fields" hidden><label for="series-count">Počet termínů</label><input id="series-count" type="number" min="1" max="30" step="1" value="5">
        <label><input id="series-single" type="checkbox" checked>Pouze u jednoho terapeuta</label>
        <p class="muted">Nejbližší dostupné termíny, mezi návštěvami alespoň jeden celý volný den.</p><p class="muted">Bez automatické rezervace. Pro kombinování terapeutů vyberte v poli Terapeut možnost Všichni. Hodina návštěv se může lišit.</p></div>
      <button id="restore-search" type="button">Obnovit poslední nastavená data</button>
      <button id="search">Načíst období a najít termíny</button><button id="cancel" hidden>Zrušit hledání</button>
      <p id="message" aria-live="polite"></p><p id="snapshot" aria-live="polite"></p><p id="navigation" aria-live="polite"></p><ul id="results"></ul><div id="activity" role="progressbar" aria-label="Fyzion+ pracuje" aria-hidden="true"><span></span></div>
      <p class="muted">Výsledky platí pro načtená data. Před rezervací obnovte kalendář a proveďte hledání znovu. Konečnou dostupnost ověřuje Fyzion při uložení.</p>
    </section></div>`;
    const dockHost=document.createElement('div');
    document.documentElement.append(dockHost);
    const dockRoot=dockHost.attachShadow({mode:'open'});
    const dockStyle=document.createElement('style');
    dockStyle.textContent=root.querySelector('style').textContent+`
      #therapists-dock{position:fixed;z-index:2147483645;display:flex;flex-direction:column;align-items:flex-start;gap:8px}
      #therapists-dock{opacity:1;transition:opacity .18s ease}
      @media(hover:hover) and (pointer:fine){
        #therapists-dock[data-auto-hide="true"]:not(:hover):not(:focus-within):not(:has(#therapists-toggle[aria-expanded="true"])){opacity:.55;transition-delay:.35s}
      }
      @media(prefers-reduced-motion:reduce){#therapists-dock{transition:none!important}}
      #therapists-toggle{width:auto;max-width:100%;min-height:28px;padding:5px 9px;font-size:12px;line-height:18px;border-radius:5px;box-shadow:none}
      #therapists-panel{max-height:min(55vh,calc(100vh - 100px));margin:0;padding:10px;border-radius:8px;font-size:12px}
      #therapists-panel button{padding:7px 8px;margin-top:5px;border-radius:5px}
      #therapists-panel>strong{display:none!important}
      #therapists-panel>p.muted:not(#therapists-message){display:none!important}
      #therapists-panel>details[hidden]{display:none!important}
      #therapists-panel>details:not([hidden]){display:block!important}
      #therapists-panel button:first-of-type{margin-top:0}
      #therapists-panel p{margin:7px 0}
      #therapists-panel li{padding:6px 0}
    `;
    const dock=document.createElement('div');dock.id='therapists-dock';dock.dataset.autoHide='true';dock.dataset.fyzionDockBuild='2.1.4-v10';dock.dataset.positionState='not-initialized';dock.hidden=true;
    dock.append(root.getElementById('therapists-toggle'));dock.append(root.getElementById('therapists-panel'));
    dockRoot.append(dockStyle);dockRoot.append(dock);
    const settingsHost=document.createElement('div');
    document.documentElement.append(settingsHost);
    const settingsRoot=settingsHost.attachShadow({mode:'open'}),settingsStyle=document.createElement('style');
    settingsStyle.textContent=root.querySelector('style').textContent+`
      #settings-dock{position:fixed;z-index:2147483647;display:flex;flex-direction:column;align-items:flex-start;gap:8px}
      #settings-toggle{margin:0;width:32px;height:32px;padding:0;border:0;border-radius:8px;background:#ed4374;color:white;font-size:27px;line-height:1;box-shadow:0 2px 8px #0002}
      #settings{margin:0;padding:16px;width:min(420px,calc(100vw - 16px));max-height:calc(100vh - 65px);overflow:auto;background:white;border-radius:12px;box-shadow:0 8px 32px #0003}
      #settings-header{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px}
      #settings-header h2{margin:0;font-size:18px}#settings-header button{border:0;background:none;font-size:22px;padding:0 5px}
      #meeting-module{padding:10px 0;border-bottom:1px solid #e3d8e9;min-width:0}
      #meeting-module>summary{color:#5d3274;padding:3px 0}
      #meeting-native{background:#f4f0f8;border:1px solid #e3d8e9;border-radius:8px;padding:9px;margin:6px 0;font-size:12px}
      #meeting-native>summary{font-weight:600;line-height:1.55;overflow-wrap:anywhere}
      #meeting-native-summary-state{display:inline-block;margin-left:4px;font-weight:500;color:#685d70}
      #meeting-native-summary-state[data-state="ready"]{color:#167048}
      #meeting-native-summary-state[data-state="active"]{color:#8a5a13}
      #meeting-native button,#meeting-transfer button,#meeting-list button,#meeting-actions button{padding:7px 9px;border:1px solid #d5c7e2;border-radius:6px;margin:3px 4px 3px 0;white-space:normal}
      #settings #meeting-save{background:#6e3b87;color:white;border-color:#6e3b87}
      #meeting-list .native-state{font-size:12px;color:#5d5069;overflow-wrap:anywhere}
      #meeting-actions{flex-wrap:wrap}
    `;
    const settingsDock=document.createElement('div');settingsDock.id='settings-dock';
    const settingsToggle=root.getElementById('settings-toggle');
    settingsToggle.replaceChildren();
    const plusSymbol=document.createElement('span');plusSymbol.textContent='+';
    const versionBadge=document.createElement('small');versionBadge.textContent=PLUS_VERSION;versionBadge.id='settings-version';versionBadge.style.cssText='display:inline-block;margin-left:8px;font:500 12px/1.4 Arial,sans-serif;color:#777;white-space:nowrap';
    settingsToggle.append(plusSymbol);settingsToggle.dataset.fyzionVersion=PLUS_VERSION;
    settingsToggle.style.cssText='display:flex;align-items:center;justify-content:center;width:32px;height:32px;font-size:27px;line-height:1';
    settingsToggle.title='Nastavení Fyzion+ · '+PLUS_VERSION;
    settingsToggle.setAttribute('aria-label','Otevřít nastavení Fyzion+ '+PLUS_VERSION);settingsToggle.setAttribute('aria-controls','settings');
    const settingsBody=root.getElementById('settings');
    const settingsHeader=document.createElement('div');settingsHeader.id='settings-header';
    const settingsTitle=document.createElement('h2');settingsTitle.textContent='Nastavení Fyzion+';settingsTitle.append(versionBadge);
    const settingsClose=document.createElement('button');settingsClose.id='settings-close';settingsClose.type='button';settingsClose.textContent='×';settingsClose.setAttribute('aria-label','Zavřít nastavení Fyzion+');
    settingsHeader.append(settingsTitle);settingsHeader.append(settingsClose);settingsBody.prepend(settingsHeader);
    settingsDock.append(settingsToggle);settingsDock.append(settingsBody);settingsRoot.append(settingsStyle);settingsRoot.append(settingsDock);
    const el = id => root.getElementById(id)||dockRoot.getElementById(id)||settingsRoot.getElementById(id);
    const patientDays=new Map();
    for(const [day,text]of [[1,'Po'],[2,'Út'],[3,'St'],[4,'Čt'],[5,'Pá']]){
      const label=document.createElement('label'),input=document.createElement('input'),caption=document.createElement('span');
      input.type='checkbox';input.checked=true;caption.textContent=text;input.setAttribute('aria-label',`Možnosti pacienta: ${text}`);
      label.append(input);label.append(caption);el('patient-weekdays').append(label);patientDays.set(day,input);
    }
    function readPatientPreferences(){return validatePatientPreferences({days:[...patientDays].filter(([,input])=>input.checked).map(([day])=>day),from:el('patient-from').value,to:el('patient-to').value});}
    function positionSettingsDock(){
      const logos=[...document.querySelectorAll('img')].filter(image=>{
        const box=image.getBoundingClientRect();
        return image.getClientRects().length&&box.left<300&&box.top>=0&&box.top<180&&box.width>=70&&box.height>=15&&/fyzion|logo/i.test(`${image.alt} ${image.getAttribute('src')||''}`);
      }).sort((a,b)=>a.getBoundingClientRect().top-b.getBoundingClientRect().top);
      const logo=logos[0]?.getBoundingClientRect();
      const left=Math.max(8,Math.min(logo?.left??8,innerWidth-60));
      const top=Math.max(4,Math.min(logo?logo.top-38:8,innerHeight-52));
      settingsDock.style.left=left+'px';settingsDock.style.top=top+'px';
      settingsBody.style.width=Math.max(150,Math.min(420,innerWidth-left-8))+'px';
      settingsBody.style.maxHeight=Math.max(100,innerHeight-top-50)+'px';
    }
    window.addEventListener('resize',positionSettingsDock);window.addEventListener('scroll',positionSettingsDock,true);
    positionSettingsDock();
    let therapistModuleEnabled=true;

    // FYZION_THERAPIST_DOCK_V2
    // FYZION_THERAPIST_DOCK_V3: set a safe visible position before inspecting native DOM.
    const therapistAnchorWarning = 'Původní filtr Terapeuti nebyl jednoznačně nalezen. Zkontrolujte kalendář terapeutů. Výběr nebyl změněn.';
    dockStyle.textContent += '\n#therapists-message:not(:empty){display:block!important;white-space:pre-wrap;overflow-wrap:anywhere}';
    function therapistDockFields(){return fyzionNativeTherapistFields();}
    function positionTherapistDock(){
      const toggle=dockRoot.getElementById('therapists-toggle');
      const menu=dockRoot.getElementById('therapists-panel');
      const message=dockRoot.getElementById('therapists-message');
      if(!therapistModuleEnabled || !/^\/calendar(?:\/|$)/.test(location.pathname)){
        dock.hidden=true;menu.hidden=true;toggle.setAttribute('aria-expanded','false');
        dock.dataset.positionState=therapistModuleEnabled?'outside-calendar':'disabled';return;
      }
      dock.hidden=false;
      const fallback=(reason,warning=false)=>{
        const width=Math.max(1,Math.min(300,innerWidth-16)),top=Math.max(8,Math.min(76,innerHeight-100));
        dock.style.left=Math.max(8,innerWidth-width-8)+'px';dock.style.top=top+'px';dock.style.width=width+'px';
        dock.style.opacity='1';dock.style.alignItems='flex-end';
        menu.style.width=width+'px';menu.style.maxHeight=Math.max(80,innerHeight-top-50)+'px';
        dock.dataset.positionState=reason;
        if(warning){toggle.title=therapistAnchorWarning;if(!message.textContent)message.textContent=therapistAnchorWarning;}
        else{toggle.removeAttribute('title');if(message.textContent===therapistAnchorWarning)message.textContent='';}
      };
      try {
        const fields=therapistDockFields(),missing=fields.length!==1;
        dock.dataset.anchorCount=String(fields.length);dock.dataset.anchorMissing=String(missing);
        if(missing){fallback('fallback-missing',true);return;}
        const field=fields[0],box=field.getBoundingClientRect(),combo=field.querySelector('[role="combobox"]');
        if(!box||box.bottom<0||box.bottom>innerHeight-35||box.right<=0||box.left>=innerWidth||combo?.getAttribute('aria-expanded')==='true'){
          fallback('fallback-offscreen-or-menu-open');return;
        }
        toggle.removeAttribute('title');if(message.textContent===therapistAnchorWarning)message.textContent='';
        const width=Math.max(1,Math.min(Math.max(180,box.width),innerWidth-16)),left=Math.max(8,Math.min(box.left,innerWidth-width-8));
        dock.style.left=left+'px';dock.style.top=(box.bottom+4)+'px';dock.style.width=width+'px';
        dock.style.alignItems='flex-start';menu.style.width=Math.max(1,Math.min(300,innerWidth-left-8))+'px';
        menu.style.maxHeight=Math.max(80,innerHeight-box.bottom-60)+'px';dock.style.opacity='';dock.dataset.positionState='anchored';
      } catch (_) {dock.dataset.anchorMissing='true';fallback('fallback-error',true);}
    }
    window.addEventListener('resize',positionTherapistDock);
    window.addEventListener('scroll',positionTherapistDock,true);
    const dockObserver=new ResizeObserver(positionTherapistDock);
    dockObserver.observe(document.documentElement);
    let anchorQueued=false;new MutationObserver(()=>{if(!anchorQueued){anchorQueued=true;requestAnimationFrame(()=>{anchorQueued=false;positionTherapistDock();});}}).observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['aria-expanded','aria-hidden','hidden']});
    positionTherapistDock();
    el('from').value = parts(Date.now()).date;
    let previewSequence = 0;
    async function openSlotPreview(slot, returnFocus) {
      const sequence = ++previewSequence, previousFocus = returnFocus || root.activeElement;
      const old = root.getElementById('slot-preview'); if(old)old.remove();
      const overlay = document.createElement('div'); overlay.id='slot-preview';
      overlay.style.cssText='position:fixed;inset:0;background:#0006;z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:12px';
      const dialog=document.createElement('section');dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-label','Kontrolní náhled termínu');
      dialog.style.cssText='background:white;color:#203743;border-radius:12px;width:min(650px,95vw);max-height:92vh;overflow:auto;padding:20px;box-shadow:0 12px 50px #0005';
      const title=document.createElement('h2');title.textContent='Kontrolní náhled · '+slot.title;
      const close=document.createElement('button');close.type='button';close.textContent='Zavřít náhled';
      const note=document.createElement('p');note.setAttribute('role','status');note.textContent='Načítám aktuální rozvrh a obsazenost dne…';
      const content=document.createElement('div');
      const go=document.createElement('button');go.type='button';go.textContent='Otevřít v kalendáři';go.disabled=true;
      const info=document.createElement('p');info.style.fontSize='12px';info.textContent='Pouze obsazenost vybraného terapeuta. Bez jmen pacientů. Kolize klienta u jiných terapeutů nejsou ověřeny. Náhled nic nerezervuje ani nepředvyplňuje klienta.';
      dialog.append(title,close,note,content,info,go);overlay.append(dialog);root.append(overlay);
      const controller=new AbortController();let timer=null;
      const dismiss=()=>{controller.abort();clearInterval(timer);overlay.remove();if(sequence===previewSequence)previewSequence++;previousFocus?.focus();};
      close.onclick=dismiss;overlay.onclick=e=>{if(e.target===overlay)dismiss();};
      overlay.onkeydown=e=>{if(e.key==='Escape'){e.stopPropagation();dismiss();}if(e.key==='Tab'){const buttons=[close,...(!go.disabled?[go]:[])];if(e.shiftKey&&root.activeElement===buttons[0]){e.preventDefault();buttons.at(-1).focus();}else if(!e.shiftKey&&root.activeElement===buttons.at(-1)){e.preventDefault();buttons[0].focus();}}};close.focus();
      const timeout=setTimeout(()=>controller.abort(),TIMEOUTS.preview);
      try {
        if(!state.transport)throw Error('Nejprve otevřete kalendář Fyzionu pro načtení přihlášení.');
        const changes=state.changes,loaded=Date.now(),auth=state.transport,date=parts(slot.start).date;
        const resources=arrayOf(await readApi('https://api.fyzion.cz/v1/calendar-users/resources/',auth,controller.signal));
        const resource=resources.find(r=>r.id===slot.resourceId);if(!resource)throw Error('Terapeut již není dostupný.');
        const url=new URL('https://api.fyzion.cz/v1/calendar-users/events/');
        url.searchParams.set('start',new Date(localMs(date,'00:00:00')).toISOString());url.searchParams.set('end',new Date(localMs(nextDay(date),'00:00:00')).toISOString());url.searchParams.append('user_ids',slot.resourceId);
        const events=availabilityOnly(arrayOf(await readApi(url.href,auth,controller.signal)));
        if(sequence!==previewSequence||!overlay.isConnected)return;
        if(changes!==state.changes||Date.now()-loaded>=MAX_AGE)throw Error('Data se během načítání změnila. Otevřete náhled znovu.');
        const model=previewModel(slot,resource,events,Date.now(),preferences.includeOvertime,preferences);
        note.textContent=date+' · '+parts(slot.start).time.slice(0,5)+'–'+parts(slot.end).time.slice(0,5)+' · '+(model.free?'Termín je podle aktuálních dat volný.':'Termín již není dostupný nebo je mimo pracovní rozvrh.');
        note.style.color=model.free?'#14734f':'#ae3030';
        const hours=document.createElement('p');hours.style.cssText='padding:10px 12px;border:2px solid #176b50;border-radius:6px;background:#edf8f1;color:#124d3a;font-weight:700';
        const hourText=ms=>ms===model.to?'24:00':parts(ms).time.slice(0,5);
        hours.textContent='Pracovní doba · '+slot.title+': '+(model.working.length?model.working.map(period=>hourText(period.start)+'–'+hourText(period.end)).join(' a '):'V tento den nemá pracovní dobu.');content.append(hours);
        const legend=document.createElement('p');legend.style.cssText='font-size:12px;color:#475569';legend.textContent='Zelené pozadí: pracovní doba podle nastavení přesčasů. Šedé pozadí: mimo pracovní dobu. Modře: obsazeno. Oranžově: oběd, který blokuje hledání.';content.append(legend);
        const scroller=document.createElement('div');scroller.style.cssText='height:360px;overflow:auto;border:1px solid #cbdadc;border-radius:8px;margin:12px 0';
        const timeline=document.createElement('div');const total=(model.to-model.from)/MIN;timeline.style.cssText='position:relative;background:#e5e7eb;margin-left:52px;height:'+total+'px';scroller.append(timeline);content.append(scroller);
        for(const period of model.working){const shade=document.createElement('div');shade.style.cssText='position:absolute;left:0;right:0;background:#edf8f1;top:'+((period.start-model.from)/MIN)+'px;height:'+((period.end-period.start)/MIN)+'px';timeline.append(shade);}
        for(let t=model.from;t<model.to;t+=30*MIN){const line=document.createElement('div');line.style.cssText='position:absolute;left:0;right:0;border-top:1px solid #e4e9eb;top:'+((t-model.from)/MIN)+'px';const label=document.createElement('span');label.style.cssText='position:absolute;left:-48px;top:0;font-size:11px';label.textContent=parts(t).time.slice(0,5);line.append(label);timeline.append(line);}
        function block(start,end,label,color,left,right){const b=document.createElement('div');b.style.cssText='position:absolute;overflow:hidden;border:1px solid #577b86;border-radius:4px;padding:3px;font-size:12px;top:'+((start-model.from)/MIN)+'px;height:'+((end-start)/MIN)+'px;background:'+color+';left:'+left+';right:'+right;b.textContent=label+' '+parts(start).time.slice(0,5)+'–'+parts(end).time.slice(0,5);timeline.append(b);}
        for(const event of model.busy)block(event.start,event.end,event.meetingTitle|| (event.isLunch?'Oběd':'Obsazeno'),event.meetingTitle?'#f1d8ff':event.isLunch?'#ffe0b2':'#dce9f1','4px','48%');
        block(slot.start,slot.end,'Návrh',model.free?'#c8f4db':'#ffd2d2','54%','4px');scroller.scrollTop=Math.max(0,(slot.start-model.from)/MIN-100);
        for(const period of model.working){
          for(const [time,label,isStart] of [[period.start,'Začátek pracovní doby',true],[period.end,'Konec pracovní doby',false]]){
            const boundary=document.createElement('div');boundary.style.cssText='position:absolute;left:0;right:0;border-top:3px solid #176b50;z-index:3;pointer-events:none;top:'+((time-model.from)/MIN)+'px';
            const caption=document.createElement('span');caption.style.cssText='position:absolute;right:2px;padding:2px 6px;background:#176b50;color:white;font-size:12px;font-weight:700;border-radius:3px;'+(isStart&&time>model.from||time===model.to?'bottom:3px':'top:1px');
            caption.textContent=label+' '+hourText(time);boundary.append(caption);timeline.append(boundary);
          }
        }
        go.disabled=!model.free;
        timer=setInterval(()=>{if(changes!==state.changes||Date.now()-loaded>=MAX_AGE){go.disabled=true;note.style.color='#ae3030';note.textContent='Náhled již není aktuální. Zavřete jej a otevřete znovu.';clearInterval(timer);}},500);
        go.onclick=async()=>{if(changes!==state.changes||Date.now()-loaded>=MAX_AGE){go.disabled=true;note.textContent='Data zastarala. Otevřete náhled znovu.';return;}dismiss();navigating=true;render();try{el('navigation').textContent=await navigateToSlot(slot,slot.resourceId);}catch(e){el('navigation').textContent=e.message;}finally{navigating=false;render();}};
      } catch(e){if(sequence===previewSequence&&overlay.isConnected)note.textContent='Náhled nelze ověřit: '+(controller.signal.aborted?'Načítání bylo zrušeno nebo vypršel čas.':e.message);}
      finally{clearTimeout(timeout);}
    }
    const clear = () => { el('results').replaceChildren(); el('message').textContent = ''; el('snapshot').textContent = ''; el('navigation').textContent = ''; };
    let navigating = false, preparationController=null;
    const SETTINGS_KEY = 'fyzion-free-slots-hidden-therapists-v1';
    let settingsError = '';
    const permanentlyHidden = new Set();
    try {
      const stored = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '[]');
      if (!Array.isArray(stored) || stored.some(id => typeof id !== 'string')) throw Error('Neplatné uložené nastavení.');
      for (const id of stored) permanentlyHidden.add(id);
    } catch (_) { settingsError = 'Uložené nastavení nelze přečíst. Zkontrolujte výběr terapeutů.'; }
    const settingsInputs = new Map();
    let settingsKey = null;
    function saveSettings() {
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify([...permanentlyHidden]));
        settingsError = 'Nastavení uloženo.';
      } catch (_) { settingsError = 'Prohlížeč nepovolil uložení. Výběr platí jen do obnovení stránky.'; }
      clear(); resultLoaded = null; selectionKey = null; render();
    }
    const SELECTION_KEY='fyzion-plus-therapist-selection-v1';
    const excluded = new Set();
    let rememberedTherapist='__all__';
    try{
      const saved=JSON.parse(localStorage.getItem(SELECTION_KEY)||'null');
      if(saved&&Array.isArray(saved.excluded)&&saved.excluded.every(id=>typeof id==='string')&&typeof saved.selected==='string'){
        saved.excluded.forEach(id=>excluded.add(id));rememberedTherapist=saved.selected;
      }
    }catch(_){}
    function saveTherapistSelection(){
      rememberedTherapist=el('therapist').value||rememberedTherapist;
      try{localStorage.setItem(SELECTION_KEY,JSON.stringify({selected:rememberedTherapist,excluded:[...excluded]}));}
      catch(_){el('navigation').textContent='Výběr terapeutů nelze uložit. Prohlížeč nepovolil zápis.';}
    }
    const checkboxes = new Map();
    let selectionKey = null;
    let searching = false, controller = null, resultLoaded = null, progressText = '';
    let resultChanges = 0;
    let plusMessage='';
    let preferences={...PLUS_DEFAULTS};
    try {
      const recovered=recoverStoredPreferences(localStorage.getItem(PLUS_KEY)||'{}');
      preferences=recovered.settings;plusMessage=recovered.warning;
    }
    catch(_){plusMessage='Nastavení Fyzion+ nelze přečíst; používám výchozí hodnoty.';}
    updateActiveMeetings(preferences.meetingBlocks);
    if(plusMessage)el('plus-message').textContent=plusMessage;
    // Jednorázový návrat na původní místo při aktualizaci; další ruční přesuny zůstávají možné.
    try{
      if(localStorage.getItem('fyzion-plus-position-reset-1.8.3')!=='1'){
        preferences.position=null;
        if(!plusMessage)localStorage.setItem(PLUS_KEY,JSON.stringify(preferences));
        localStorage.setItem('fyzion-plus-position-reset-1.8.3','1');
      }
    }catch(_){preferences.position=null;}
    const appearance=document.createElement('style');
    appearance.id='fyzion-plus-appearance';
    document.documentElement.append(appearance);
    installNearestVisit(()=>preferences);
    let cashQueued=false;
    function scheduleCashEvents(){
      if(cashQueued)return;
      cashQueued=true;
      requestAnimationFrame(()=>{cashQueued=false;syncCashEvents(preferences);syncInsuranceCodes(preferences);});
    }
    // Observe content and tag text; ignore our own class changes to avoid feedback loops.
    new MutationObserver(scheduleCashEvents).observe(document.body,{childList:true,subtree:true,characterData:true});
    let lastAppearance='';
    function applyAppearance(){
      scheduleCashEvents();
      dock.dataset.autoHide=String(preferences.therapistAutoHide);
      const css=makeAppearance(preferences,location.href);
      if(css!==lastAppearance){appearance.textContent=css;lastAppearance=css;}
    }
    function syncPreferenceControls(){
      for(const key of ['nearestVisit','voucherCounter','therapistAutoHide','calendarWeekLabel','includeOvertime','seriesModule','therapistsModule','bookingModule','hideNativeVisitButton','showPreparationMessages','contrast','hidePopup','timeLabels','hideVisitStatus','insuranceCodes','hatch','cashHighlight']) el('plus-'+key).checked=preferences[key];
      for(const key of ['offColor','hatchColor','cashColor','duration','days']) el(key==='days'?'days':'plus-'+key).value=String(preferences[key]);
      el('first-within40').checked=preferences.firstWithin40;
      el('series-count').value=String(preferences.seriesCount);el('series-single').checked=preferences.seriesSingle;
      therapistModuleEnabled=preferences.therapistsModule;positionTherapistDock();
    }
    function persistPreferences(){
      try{localStorage.setItem(PLUS_KEY,JSON.stringify(preferences));plusMessage='Nastavení Fyzion+ uloženo.';}
      catch(_){plusMessage='Nastavení nelze uložit. Změny platí pouze do obnovení stránky.';}
      updateActiveMeetings(preferences.meetingBlocks);
      el('plus-message').textContent=plusMessage;
      therapistModuleEnabled=preferences.therapistsModule;positionTherapistDock();
      applyAppearance();
    }
    syncPreferenceControls();
    el('duration').value=String(preferences.duration);el('days').value=String(preferences.days);
    applyAppearance();
    for(const key of ['nearestVisit','voucherCounter','therapistAutoHide','calendarWeekLabel','includeOvertime','seriesModule','therapistsModule','bookingModule','hideNativeVisitButton','showPreparationMessages','contrast','hidePopup','timeLabels','hideVisitStatus','insuranceCodes','hatch','cashHighlight','offColor','hatchColor','cashColor','duration','days']){
      el(key==='days'?'days':'plus-'+key).onchange=()=>{
        try{
          let value=el(key==='days'?'days':'plus-'+key).value;
          if(typeof PLUS_DEFAULTS[key]==='boolean')value=el('plus-'+key).checked;
          if(key==='duration'||key==='days')value=Number(value);
          preferences=validatePreferences({...preferences,[key]:value});
          if(key==='seriesModule'||key==='includeOvertime'){clear();resultLoaded=null;render();}
          if(key==='bookingModule'||key==='hideNativeVisitButton'){syncPatientTile();render();}
          if(key==='showPreparationMessages')render();
          if(key==='voucherCounter')syncVisitVoucherCounter();
          if(key==='calendarWeekLabel')syncCalendarWeekLabel();
          if(key==='duration'||key==='days'){el(key).value=String(value);clear();resultLoaded=null;}
          persistPreferences();
        }catch(e){el('plus-message').textContent=e.message;syncPreferenceControls();}
      };
    }
    el('plus-export').onclick=()=>{
      const body={app:'Fyzion+',schema:1,version:PLUS_VERSION,settings:preferences,hiddenTherapistIds:[...permanentlyHidden],moduleSettings:readModuleSettings(localStorage)};
      const url=URL.createObjectURL(new Blob([JSON.stringify(body,null,2)],{type:'application/json'}));
      const link=document.createElement('a');link.href=url;link.download='fyzion-plus-nastaveni.json';
      root.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
      el('plus-message').textContent='Export obsahuje nastavení, blokace porad a ID terapeutů, nikoliv údaje pacientů.';
    };
    async function importPreferences(body){
      if(searching||navigating)throw Error('Nejprve dokončete hledání nebo přechod na termín.');
      const bundle=validateBundle(body);
      // Old exports cannot accidentally clear newly created meeting blocks or new module settings.
      if(!Object.hasOwn(body.settings,'meetingBlocks'))bundle.settings.meetingBlocks=preferences.meetingBlocks;
      const entries=[[PLUS_KEY,JSON.stringify(bundle.settings)],[SETTINGS_KEY,JSON.stringify(bundle.hiddenTherapistIds)]];
      if(bundle.moduleSettings)entries.push(...moduleSettingEntries(bundle.moduleSettings));
      writeSettingsAtomically(localStorage,entries);
      preferences=bundle.settings;updateActiveMeetings(preferences.meetingBlocks);state.changes++;state.revision++;permanentlyHidden.clear();excluded.clear();saveTherapistSelection();
      for(const id of bundle.hiddenTherapistIds)permanentlyHidden.add(id);
      settingsKey=null;selectionKey=null;clear();resultLoaded=null;
      syncPreferenceControls();el('duration').value=String(preferences.duration);el('days').value=String(preferences.days);
      if(bundle.moduleSettings)window.dispatchEvent(new Event('fyzion-plus-module-settings-imported'));
      restorePosition();applyAppearance();render();
      el('plus-message').textContent='Nastavení bylo importováno. Obnovte stránku (Ctrl+F5), aby se načetlo i nastavení rychlého hledání, FT poukazů a tisku.';
    }
    el('plus-import').onclick=()=>el('plus-file').click();
    el('plus-file').onchange=async()=>{
      try{
        const file=el('plus-file').files[0];if(!file)return;
        if(file.size>1048576)throw Error('Soubor nastavení je příliš velký (maximum 1 MB).');
        await importPreferences(JSON.parse(await file.text()));
      }catch(e){el('plus-message').textContent=`Import se nezdařil: ${e.message}`;}
      finally{el('plus-file').value='';}
    };
    function restorePosition(){
      if(!preferences.position){
        el('widget').style.left='20px';el('widget').style.top='auto';el('widget').style.bottom='20px';
        keepInside(el('widget'));return;
      }
      el('widget').style.left=preferences.position.x+'px';el('widget').style.top=preferences.position.y+'px';el('widget').style.bottom='auto';
      keepInside(el('widget'));
    }
    restorePosition();
    el('plus-reset-position').onclick=()=>{
      preferences.position=null;el('widget').style.left='20px';el('widget').style.top='auto';el('widget').style.bottom='20px';
      keepInside(el('widget'));persistPreferences();
    };

    // Meetings editor: save only explicitly confirmed one-off blocks, retain name/date/time while editing.
    let meetingEditing=null,meetingSelected=new Set(),meetingResourcesSignature='',meetingListSignature='';
    const meetingInputs=['meeting-title','meeting-date','meeting-start','meeting-end','meeting-scope'];
    const meetingMsg=message=>{el('meeting-message').textContent=message;};
    let meetingServerBusy=false;const meetingServerStates=new Map();
    function nativeProfileReady(){return !!currentNativeMeetingProfile()&&!!state.transport;}
    function syncNativeMeetingControls(){
      if(nativeMeetingTraining&&!nativeMeetingTrainingActive()){nativeMeetingTraining=null;nativeMeetingTrainingMessage='Čas na naučení vypršel. Zkontrolujte nativní kalendář a zkuste znovu.';}
      const active=!!nativeMeetingTrainingActive();
      const ready=nativeProfileReady(),summary=el('meeting-native-summary-state');
      summary.textContent=active?'· naučení aktivní':ready?'· připraven':'· nenaučen';
      summary.dataset.state=active?'active':ready?'ready':'missing';
      el('meeting-native-status').textContent=(active?'Naučení aktivní. ':ready?'Nativní zápis připraven. ':'Nativní zápis zatím není připraven. ')+nativeMeetingTrainingMessage;
      el('meeting-native-learn').disabled=meetingServerBusy||searching||navigating||!state.transport||active;
      el('meeting-native-cancel').hidden=!active;
      el('meeting-native-cancel').disabled=meetingServerBusy;
    }
    redrawNativeMeetingState=()=>{meetingListSignature='';syncMeetingEditor();};
    el('meeting-native-diagnostic').onclick=async()=>{
      const text=JSON.stringify(nativeMeetingDiagnostic||{version:PLUS_VERSION,status:'Zatím nebyl zachycen žádný požadavek na založení nebo úpravu Volna.',nauceni:!!nativeMeetingTrainingActive()},null,2);
      try{await navigator.clipboard.writeText(text);meetingMsg('Diagnostika zkopírována. Můžete ji vložit do chatu. Neobsahuje token, údaje klientů ani hodnoty polí.');}
      catch(_){window.prompt('Zkopírujte tuto anonymizovanou diagnostiku:',text);}
    };
    el('meeting-native-learn').onclick=async()=>{
      try{
        if(meetingServerBusy||searching||navigating)throw Error('Nejdřív dokončete probíhající akci.');
        if(!state.transport)throw Error('Nejdřív otevřete kalendář.');
        if(el('meeting-scope').value!=='selected'||meetingSelected.size!==1)throw Error('Pro naučení zvolte pouze jednoho terapeuta.');
        const id=[...meetingSelected][0];
        const block=validateMeetingBlocks([{id:'native-training',title:'Porada',date:el('meeting-date').value,start:el('meeting-start').value,end:el('meeting-end').value,therapistIds:[id]}])[0];
        const resources=arrayOf(await readApi('https://api.fyzion.cz/v1/calendar-users/resources/',state.transport,AbortSignal.timeout(20000))).map(r=>({id:r.id,title:r.title}));
        if(!resources.some(r=>r.id===id)||nativeProfileScope(resources)!==nativeProfileScope(state.resources))throw Error('Seznam terapeutů se změnil. Načtěte kalendář znovu.');
        const before=await nativeMeetingRead(block,[id]);if(before.some(e=>nativeMeetingEventMatches(e,block,id)))throw Error('Na tento přesný termín již existuje Porada. Vyberte jinou skutečnou poradu pro naučení.');
        nativeMeetingDiagnostic=null;nativeMeetingTraining={block,id,resources,expires:Date.now()+10*60000,processing:false};
        setNativeMeetingMessage('V nativním kalendáři vytvořte úplně NOVÉ Volno (Dovolená), nikoliv upravit existující. Vypněte Celý den; Popis = Porada. Zadejte '+block.date+' '+block.start+'–'+block.end+', '+resources.find(r=>r.id===id).title+'. Bez klienta a opakování. Uložte. Čas na naučení: 10 minut.');
        el('meeting-native-cancel').hidden=false;
      }catch(e){setNativeMeetingMessage(e.message);}
    };
    el('meeting-native-cancel').onclick=()=>{nativeMeetingTraining=null;setNativeMeetingMessage('Naučení zrušeno. Již uložené nativní události se nemění.');};
    async function syncMeetingToServer(block){
      if(meetingServerBusy||searching||navigating||preparationController)return;
      if(!nativeProfileReady()){
        meetingServerStates.set(block.id,'Pouze místní blokace – naučte nativní zápis a potom použijte Ověřit / vytvořit.');
        meetingListSignature='';syncMeetingEditor();meetingMsg('Místně uloženo: '+block.date+' '+block.start+'–'+block.end+' · '+calendarWeekLabel([block.date])+'. Nativní zápis nebyl proveden; nejprve naučte zápis.');return;
      }
      const targetIds=block.therapistIds===null?state.resources.map(r=>r.id):block.therapistIds;
      const names=targetIds.map(id=>state.resources.find(r=>r.id===id)?.title||'Nedostupný terapeut');
      if(!confirm('Vytvořit nebo ověřit blokující nativní událost „Porada“ dne '+block.date+' '+block.start+'–'+block.end+' pro '+names.length+' terapeutů?\n'+names.join(', ')+'\nExistující návštěvy se nezruší. Stejná ověřená Porada se znovu nevytvoří.'))return;
      meetingServerBusy=true;navigating=true;meetingListSignature='';syncMeetingEditor();render();
      const path=location.pathname;
      try{
        const profile=currentNativeMeetingProfile();
        const resources=arrayOf(await readApi('https://api.fyzion.cz/v1/calendar-users/resources/',state.transport,AbortSignal.timeout(20000))).map(r=>({id:r.id,title:r.title}));
        const guard=()=>{if(location.pathname!==path||nativeProfileScope(state.resources)!==profile.scope||nativeProfileScope(resources)!==profile.scope)throw Error('Kalendář nebo pobočka se změnily. Zápis zastaven.');};
        guard();
        const run=()=>synchronizeNativeMeeting(block,resources,profile,
          async(b,ids)=>{guard();const result=await nativeMeetingRead(b,ids);guard();return result;},
          async req=>{guard();return nativeMeetingWrite(req);},
          (n,total)=>meetingMsg('Ověřeno na serveru: '+n+'/'+total+' terapeutů…'),
          ()=>new Promise(resolve=>setTimeout(resolve,500)));
        const result=navigator.locks?.request?await navigator.locks.request('fyzion-plus-meeting-write',{mode:'exclusive',ifAvailable:true},lock=>{if(!lock)throw Error('Jiná karta právě zapisuje poradu. Zkuste znovu později.');return run();}):await run();
        const status='Server Fyzion: ověřeno '+result.verified.length+'/'+result.total+' · nově '+result.verified.filter(x=>x.status==='created').length+' · existující '+result.verified.filter(x=>x.status==='existing').length;
        const failure=result.failed.length?' · Zastaveno u '+(resources.find(r=>r.id===result.failed[0].id)?.title||'terapeuta')+': '+result.failed[0].message+' Neověřeno '+(result.total-result.verified.length)+'. Po kontrole použijte Ověřit / vytvořit.':' · obnovte nativní kalendář, aby se události zobrazily.';
        meetingServerStates.set(block.id,status+failure);meetingMsg(status+failure);
      }catch(e){meetingServerStates.set(block.id,'Nativní zápis neověřen: '+e.message);meetingMsg('Místní blokace zůstává. '+e.message);}
      finally{meetingServerBusy=false;navigating=false;meetingListSignature='';render();}
    }

    function syncMeetingWeek(){
      const date=el('meeting-date').value;
      const label=calendarWeekLabel([date]);
      el('meeting-week').textContent=label||'Vyberte datum porady';
    }
    function syncMeetingEditor(){
      const locked=searching||navigating||!!preparationController||meetingServerBusy;
      syncNativeMeetingControls();
      const list=state.resources||[];
      const resourceSignature=JSON.stringify(list.map(r=>[r.id,r.title]));
      if(resourceSignature!==meetingResourcesSignature){
        meetingResourcesSignature=resourceSignature;
        const container=el('meeting-therapists');container.replaceChildren();
        const all=[...new Set([...list.map(r=>r.id),...meetingSelected])];
        if(!all.length){const p=document.createElement('p');p.className='muted';p.textContent='Nejprve otevřete kalendář a načtěte terapeuty.';container.append(p);}
        for(const id of all){
          const resource=list.find(r=>r.id===id);
          const label=document.createElement('label'),input=document.createElement('input'),caption=document.createElement('span');
          input.type='checkbox';input.dataset.meetingResource=id;input.checked=meetingSelected.has(id);
          caption.textContent=resource?.title||'Nyní nedostupný terapeut ('+id+')';
          input.onchange=()=>{if(input.checked)meetingSelected.add(id);else meetingSelected.delete(id);};
          label.append(input,caption);container.append(label);
        }
      }
      el('meeting-therapists').hidden=el('meeting-scope').value!=='selected';
      for(const id of [...meetingInputs,'meeting-save','meeting-cancel','meeting-export','meeting-import'])el(id).disabled=locked;
      for(const input of el('meeting-therapists').querySelectorAll('input')){input.disabled=locked;input.checked=meetingSelected.has(input.dataset.meetingResource);}
      const signature=JSON.stringify([preferences.meetingBlocks,resourceSignature,[...meetingServerStates]]);
      if(signature!==meetingListSignature){
        meetingListSignature=signature;
        const container=el('meeting-list');container.replaceChildren();
        const blocks=[...preferences.meetingBlocks].sort((a,b)=>(a.date+a.start).localeCompare(b.date+b.start));
        if(!blocks.length){const p=document.createElement('p');p.className='muted';p.textContent='Zatím žádná blokace.';container.append(p);}
        for(const block of blocks){
          const row=document.createElement('div'),title=document.createElement('strong'),meta=document.createElement('div'),names=document.createElement('div'),actions=document.createElement('div');
          row.style.cssText='padding:10px 0;border-bottom:1px solid #e3d8e9;display:grid;gap:5px';
          title.textContent=block.title;
          meta.textContent=new Intl.DateTimeFormat('cs-CZ',{timeZone:'UTC',dateStyle:'medium'}).format(new Date(block.date+'T12:00:00Z'))+' · '+block.start+'–'+block.end+' · '+calendarWeekLabel([block.date]);
          names.className='muted';names.textContent=block.therapistIds===null?'Všichni terapeuti':block.therapistIds.map(id=>list.find(r=>r.id===id)?.title||('Nedostupný terapeut ('+id+')')).join(', ');
          const edit=document.createElement('button'),remove=document.createElement('button'),sync=document.createElement('button'),nativeStatus=document.createElement('div');
          edit.type=remove.type=sync.type='button';edit.textContent='Upravit';remove.textContent='Odstranit';sync.textContent='Ověřit / vytvořit ve Fyzionu';sync.onclick=()=>syncMeetingToServer(block);nativeStatus.className='native-state';nativeStatus.textContent=meetingServerStates.get(block.id)||'Nativní stav zatím neověřen.';
          edit.onclick=()=>loadMeetingEditor(block);remove.onclick=()=>{if(searching||navigating)return;if(!confirm('Odstranit místní blokaci „'+block.title+'“ dne '+block.date+'? Nativní záznamy Porada zůstanou ve Fyzionu; případně je odstraňte přímo v kalendáři.'))return;
            try{commitMeetings(preferences.meetingBlocks.filter(b=>b.id!==block.id));if(meetingEditing===block.id)resetMeetingEditor();meetingMsg('Blokace odstraněna.');}catch(e){meetingMsg(e.message);}};
          actions.append(edit,remove,sync);row.append(title,meta,names,nativeStatus,actions);container.append(row);
        }
      }
      for(const button of el('meeting-list').querySelectorAll('button'))button.disabled=locked;
    }
    function resetMeetingEditor(){
      meetingEditing=null;meetingSelected.clear();el('meeting-title').value='Porada';el('meeting-date').value=parts(Date.now()).date;
      el('meeting-start').value='12:00';el('meeting-end').value='13:00';el('meeting-scope').value='all';
      el('meeting-save').textContent='Přidat blokaci + zapsat Poradu';el('meeting-cancel').hidden=true;meetingResourcesSignature='';syncMeetingWeek();syncMeetingEditor();
    }
    function loadMeetingEditor(block){
      if(searching||navigating||preparationController)return;
      meetingEditing=block.id;meetingSelected=new Set(block.therapistIds||[]);
      el('meeting-title').value=block.title;el('meeting-date').value=block.date;el('meeting-start').value=block.start;el('meeting-end').value=block.end;
      el('meeting-scope').value=block.therapistIds===null?'all':'selected';el('meeting-save').textContent='Uložit změny';el('meeting-cancel').hidden=false;
      meetingResourcesSignature='';meetingMsg('Upravujete místní blokaci. Původní nativní událost zůstává; případnou změnu či odstranění ověřte v kalendáři.');syncMeetingWeek();syncMeetingEditor();el('meeting-title').focus();
    }
    function commitMeetings(blocks){
      if(searching||navigating||preparationController)throw Error('Nejprve dokončete probíhající operaci.');
      const next=validatePreferences({...preferences,meetingBlocks:blocks});
      // If storage is unavailable, do not claim a permanent calendar block was created.
      localStorage.setItem(PLUS_KEY,JSON.stringify(next));preferences=next;updateActiveMeetings(next.meetingBlocks);
      state.changes++;state.revision++;clear();resultLoaded=null;meetingListSignature='';render();
    }
    el('meeting-date').oninput=syncMeetingWeek;
    el('meeting-scope').onchange=syncMeetingEditor;
    el('meeting-cancel').onclick=()=>{resetMeetingEditor();meetingMsg('Úprava zrušena.');};
    el('meeting-save').onclick=async()=>{
      try{
        const id=meetingEditing||(globalThis.crypto?.randomUUID?.()||('meeting-'+Date.now()+'-'+Math.random().toString(36).slice(2)));
        if(meetingEditing&&!preferences.meetingBlocks.some(b=>b.id===meetingEditing))throw Error('Tato blokace byla mezitím odstraněna. Zrušte úpravu.');
        const block={id,title:el('meeting-title').value,date:el('meeting-date').value,start:el('meeting-start').value,end:el('meeting-end').value,
          therapistIds:el('meeting-scope').value==='all'?null:[...meetingSelected]};
        const checked=validateMeetingBlocks([block])[0];
        if(czPublicHoliday(checked.date)&&!confirm('Tento den je již zablokován jako český svátek. Přidat i blokaci porady?'))return;
        if(!meetingEditing&&preferences.meetingBlocks.some(b=>b.date===checked.date&&b.start===checked.start&&b.end===checked.end&&JSON.stringify(b.therapistIds?.slice().sort()??null)===JSON.stringify(checked.therapistIds?.slice().sort()??null)))throw Error('Stejný čas a výběr terapeutů je již zablokován.');
        if(meetingEditing&&!confirm('Uložit místní změnu? Původní nativní událost nebude automaticky odstraněna ani upravena. Pokud se datum, čas či terapeut změnil, upravte starou Poradu v nativním kalendáři.'))return;
        const next=preferences.meetingBlocks.filter(b=>b.id!==id);next.push(checked);
        commitMeetings(next);
        resetMeetingEditor();meetingMsg('Místně uloženo: '+checked.title+' · '+checked.date+' · '+checked.start+'–'+checked.end+' · '+calendarWeekLabel([checked.date])+'.');
        await syncMeetingToServer(checked);
      }catch(e){meetingMsg('Blokaci nelze uložit: '+e.message);}
    };
    el('meeting-export').onclick=()=>{
      const payload={app:'Fyzion+',type:'meeting-blocks',schema:1,meetingBlocks:preferences.meetingBlocks};
      const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));
      const link=document.createElement('a');link.href=url;link.download='fyzion-plus-blokace-porad.json';
      settingsRoot.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
      meetingMsg('Exportováno '+preferences.meetingBlocks.length+' blokací porad. Ostatní nastavení se nepřenáší.');
    };
    el('meeting-import').onclick=()=>el('meeting-file').click();
    el('meeting-file').onchange=async()=>{
      try{
        const file=el('meeting-file').files?.[0];if(!file)return;
        if(file.size>1048576)throw Error('Soubor je příliš velký (maximum 1 MB).');
        const bundle=JSON.parse(await file.text());
        if(bundle?.app!=='Fyzion+'||bundle.type!=='meeting-blocks'||bundle.schema!==1)throw Error('Vyberte soubor exportu blokací porad.');
        const blocks=validateMeetingBlocks(bundle.meetingBlocks);
        if(!confirm('Nahradit zdejší seznam porad ('+preferences.meetingBlocks.length+') importovanými blokacemi ('+blocks.length+')? Ostatní nastavení zůstanou beze změny.'))return;
        commitMeetings(blocks);resetMeetingEditor();meetingMsg('Importováno '+blocks.length+' blokací porad.');
      }catch(e){meetingMsg('Import blokací se nezdařil: '+e.message);}
      finally{el('meeting-file').value='';}
    };
    // Opening/closing the settings section is purely visual; never change blocks, profile
    // or training state. Native details remain collapsed until explicitly opened.
    el('meeting-module').ontoggle=()=>{if(el('meeting-module').open)syncMeetingEditor();};
    window.addEventListener('storage',event=>{
      if(event.key!==PLUS_KEY)return;
      try{
        const blocks=validateMeetingBlocks(JSON.parse(event.newValue||'{}').meetingBlocks||[]);
        if(JSON.stringify(blocks)===JSON.stringify(preferences.meetingBlocks))return;
        preferences={...preferences,meetingBlocks:blocks};updateActiveMeetings(blocks);state.changes++;state.revision++;
        meetingListSignature='';clear();resultLoaded=null;controller?.abort();preparationController?.abort();render();
        meetingMsg('Blokace porad aktualizovány z jiné karty prohlížeče.');
      }catch(e){meetingMsg('Změnu blokací z jiné karty se nepodařilo načíst.');}
    });
    resetMeetingEditor();

    render = () => {
      syncCalendarWeekLabel();
      syncMeetingEditor();
      const busy=searching||navigating||state.pending.size>0;
      el('activity').dataset.active=String(busy);
      el('activity').setAttribute('aria-hidden',String(!busy));
      el('activity').setAttribute('aria-valuetext',searching?progressText:navigating?'Fyzion+ pracuje…':state.pending.size?'Kalendář načítá data…':'Připraveno');
      for(const input of patientDays.values())input.disabled=searching||navigating;
      el('patient-from').disabled=searching||navigating;el('patient-to').disabled=searching||navigating;
      positionSettingsDock();
      positionTherapistDock();
      applyAppearance();
      for(const id of ['therapists-now','therapists-today','therapists-all','therapists-none'])el(id).disabled=searching||navigating;
      el('plus-import').disabled=searching||navigating;
      for(const k of ['nearestVisit','voucherCounter','therapistAutoHide','calendarWeekLabel','includeOvertime','seriesModule','therapistsModule','bookingModule','hideNativeVisitButton','showPreparationMessages','contrast','hidePopup','timeLabels','hideVisitStatus','insuranceCodes','hatch','cashHighlight','offColor','hatchColor','cashColor','duration','days'])el(k==='days'?'days':'plus-'+k).disabled=searching||navigating;
      el('first-within40').disabled=searching||navigating;
      el('restore-search').disabled=searching||navigating;
      el('voucher-issued').disabled=searching||navigating;
      el('search-range-note').textContent=`Rozsah hledání: ${preferences.days} kalendářních dní. Změníte přes + → Výchozí hledání.`;
      el('work-scope-note').textContent=(preferences.includeOvertime?'Týdenní rozvrh včetně nepravidelné pracovní doby (přesčasů).':'Pouze pravidelný týdenní rozvrh; přesčasy jsou vypnuté.')+' Praha. Začátky po 15 minutách. České svátky a naplánované blokace porad jsou vyloučeny. Nic se automaticky nerezervuje.';
      host.classList.toggle('booking-disabled',!preferences.bookingModule);
      host.classList.toggle('no-booking-context',!patientCardKey(location.pathname));
      el('toggle').hidden=!/^\/calendar(?:\/|$)/.test(location.pathname);
      el('tile-row').hidden=el('toggle').hidden;el('meeting-module').hidden=el('toggle').hidden;if(el('meeting-module').hidden)el('meeting-module').open=false;
      const preparationStatus=document.getElementById('fyzion-plus-preparation-status');
      if(preparationStatus&&!preferences.showPreparationMessages&&preparationStatus.dataset.outcome!=='true')preparationStatus.remove();
      if(!preferences.showPreparationMessages&&el('navigation').dataset.preparation==='true'&&el('navigation').dataset.outcome!=='true')el('navigation').textContent='';
      el('series-fields').hidden=!preferences.seriesModule;
      el('series-count').disabled=searching||navigating;el('series-single').disabled=searching||navigating;
      el('search').textContent='Najít termíny';
      if (searching && resultChanges !== state.changes) controller?.abort();
      const selected = el('therapist').value||rememberedTherapist;
      const allResources = state.resources || [];
      const options = allResources.filter(r => !permanentlyHidden.has(r.id));
      const newSettingsKey = allResources.map(r => `${r.id}:${r.title}`).join('|');
      if (state.resources && newSettingsKey !== settingsKey) {
        settingsInputs.clear(); el('settings-list').replaceChildren();
        for (const r of allResources) {
          const label = document.createElement('label'), input = document.createElement('input'), name = document.createElement('span');
          input.type = 'checkbox'; input.checked = !permanentlyHidden.has(r.id); name.textContent = r.title;
          input.onchange = () => { if (input.checked) permanentlyHidden.delete(r.id); else permanentlyHidden.add(r.id); saveSettings(); };
          label.append(input); label.append(name); el('settings-list').append(label); settingsInputs.set(r.id, input);
        }
        settingsKey = newSettingsKey;
      }
      for (const input of settingsInputs.values()) input.disabled = searching || navigating;
      el('settings-reset').disabled = searching || navigating;
      el('settings-message').textContent = settingsError || (allResources.length ? 'Změny se ukládají automaticky.' : 'Nejprve otevřete kalendář pro načtení terapeutů.');
      const newSelectionKey = options.map(r => `${r.id}:${r.title}`).join('|');
      if (!searching && !navigating && state.resources && newSelectionKey !== selectionKey) {
        checkboxes.clear(); el('therapist-list').replaceChildren();
        for (const r of options) {
          const label = document.createElement('label'), input = document.createElement('input'), name = document.createElement('span');
          input.type = 'checkbox'; input.checked = !excluded.has(r.id); name.textContent = r.title;
          input.onchange = () => {
            if (input.checked) excluded.delete(r.id); else excluded.add(r.id);
            saveTherapistSelection();
            clear(); resultLoaded = null; render();
          };
          label.append(input); label.append(name); el('therapist-list').append(label); checkboxes.set(r.id, input);
        }
        selectionKey = newSelectionKey;
      }
      if (!searching && state.resources && el('therapist').dataset.ids !== options.map(r => r.id).join(',')) {
        const all = document.createElement('option'); all.value = '__all__'; all.textContent = 'Všichni';
        el('therapist').replaceChildren(...options.map(r => { const o = document.createElement('option'); o.value = r.id; o.textContent = r.title; return o; }), all);
        el('therapist').dataset.ids = options.map(r => r.id).join(',');
        if (selected === '__all__' || options.some(r => r.id === selected)) el('therapist').value = selected;
      }
      const ready = !!state.resources && !!state.transport && !state.pending.size;
      const allMode = el('therapist').value === '__all__';
      const includedCount = options.filter(r => !excluded.has(r.id)).length;
      el('therapist-selection').hidden = !allMode;
      el('selection-count').textContent = `Vybráno ${includedCount} z ${options.length} terapeutů.`;
      for (const input of checkboxes.values()) input.disabled = searching || navigating;
      el('select-all').disabled = searching || navigating;
      el('select-none').disabled = searching || navigating;
      el('search').disabled = searching || navigating || !ready || !options.length || allMode && !includedCount;
      for (const id of ['therapist', 'duration', 'from', 'days']) el(id).disabled = searching || navigating;
      el('cancel').hidden = !searching&&!preparationController;
      el('status').textContent = searching ? progressText : state.pending.size ? 'Kalendář načítá data…' : state.error ||
        (!ready ? 'Čekám na přihlášený kalendář. Obnovte Fyzion a zobrazte vybrané terapeuty.' :
          'Připraveno. Hledání načte zvolené období přímo z Fyzionu, nezávisle na zobrazeném týdnu.');
      if (resultLoaded !== null && Date.now() - resultLoaded >= MAX_AGE) {
        el('snapshot').textContent = 'Výsledky zůstávají zobrazené, ale jsou starší než 2 minuty. Před rezervací spusťte nové hledání.';
      } else if (resultLoaded !== null) el('snapshot').textContent = resultChanges !== state.changes ?
        'Ve Fyzionu proběhla změna. Zobrazené výsledky ponechávám; před rezervací je znovu ověřte hledáním.' :
        'Výsledky jsou z posledního hledání. Procházení kalendáře je nesmaže.';
    };
    function keepInside(element) {
      if (element.hidden) return;
      if(element===el('widget')&&!preferences.position&&element.style.bottom!=='auto'){
        element.style.left=Math.min(20,Math.max(0,innerWidth-element.getBoundingClientRect().width))+'px';
        element.style.top='auto';element.style.bottom='20px';return;
      }
      const box = element.getBoundingClientRect();
      element.style.left = `${Math.max(0, Math.min(box.left, innerWidth - box.width))}px`;
      element.style.top = `${Math.max(0, Math.min(box.top, innerHeight - Math.min(box.height, innerHeight)))}px`;
      element.style.bottom = 'auto';
    }
    function syncCalendarWeekLabel(){
      const existing=[...document.querySelectorAll('[data-fyzion-week-label],#fyzion-plus-calendar-week')];
      if(!preferences.calendarWeekLabel){existing.forEach(label=>label.remove());return;}
      if(!/^\/calendar(?:\/|$)/.test(location.pathname)){existing.forEach(label=>label.remove());return;}
      const visible=e=>e.getClientRects().length>0;
      let headers=[...document.querySelectorAll('.day-header__date')].filter(visible);
      if(!headers.length)headers=[...document.querySelectorAll('.fc-col-header-cell[data-date] .fc-col-header-cell-cushion')].filter(visible);
      const dates=[...document.querySelectorAll('.fc-timegrid-col[data-date],.fc-col-header-cell[data-date],.fc-daygrid-day[data-date]')].filter(visible).map(e=>e.dataset.date);
      const used=new Set();
      for(const header of headers){
        const old=existing.find(label=>label.parentElement===header);
        const ownDate=header.closest('[data-date]')?.dataset.date;
        const copy=header.cloneNode(true);copy.querySelectorAll('[data-fyzion-week-label],#fyzion-plus-calendar-week').forEach(label=>label.remove());
        const match=/(\d{1,2})\.\s*(\d{1,2})\./.exec(copy.textContent);
        const matched=match?dates.filter(date=>Number(date.slice(8,10))===Number(match[1])&&Number(date.slice(5,7))===Number(match[2])):[];
        const text=calendarWeekLabel(ownDate?[ownDate]:matched.length?matched:headers.length===1?dates:[]);
        if(!text)continue;
        const label=old||document.createElement('span');
        label.dataset.fyzionWeekLabel='true';
        label.style.cssText='display:inline-block;margin-left:12px;font-size:13px;font-weight:600;white-space:nowrap;vertical-align:middle;color:#842344';
        label.title='Lichost a sudost podle ISO čísla týdne. Týden začíná pondělím.';
        if(label.textContent!==text)label.textContent=text;
        if(label.parentElement!==header)header.append(label);
        used.add(label);
      }
      existing.filter(label=>!used.has(label)).forEach(label=>label.remove());
    }
    const toggle = () => { el('panel').hidden = !el('panel').hidden; keepInside(el('widget')); render(); };
    el('toggle').onclick = toggle; el('close').onclick = toggle;
    // Dlaždice používá pouze rozpoznanou cestu detailu, nečte jména ani zdravotní údaje.
    const cardTileHost=document.createElement('div');cardTileHost.id='fyzion-plus-patient-tile';
    const tileRoot=cardTileHost.attachShadow({mode:'open'});
    tileRoot.innerHTML=`<style>
      :host{display:block;font-family:Arial,sans-serif;max-width:100%}
      button{box-sizing:border-box;width:100%;min-height:44px;display:flex;align-items:center;justify-content:center;gap:10px;padding:8px 13px;border:1px solid #e8b5c5;border-radius:10px;background:linear-gradient(120deg,#fff7fa,#fceaf0);color:#842344;font:700 13px/20px Arial,sans-serif;cursor:pointer;box-shadow:0 2px 5px #8423440c,inset 0 1px 0 #ffffff;transition:background .16s ease,border-color .16s ease,box-shadow .16s ease,transform .16s ease}
      button:hover{background:linear-gradient(120deg,#fff0f5,#f9dce7);border-color:#d77c9b;box-shadow:0 4px 10px #8423441a;transform:translateY(-1px)}
      button:active{transform:translateY(0);box-shadow:0 1px 3px #84234416}
      button:focus-visible{outline:3px solid #a52352;outline-offset:3px}
      .icon{display:flex;align-items:center;justify-content:center;flex:0 0 28px;width:28px;height:28px;border-radius:8px;background:#a52352;color:white;box-shadow:0 2px 4px #84234420}
      .icon svg{width:17px;height:17px;display:block}
      .arrow{font-size:17px;font-weight:400;color:#a52352;line-height:1;transition:transform .16s ease}
      button:hover .arrow{transform:translateX(2px)}
      @media(prefers-reduced-motion:reduce){button,.arrow{transition:none}button:hover,button:active,button:hover .arrow{transform:none}}
      @media(forced-colors:active){button{border-color:ButtonText;background:ButtonFace;color:ButtonText}.icon,.arrow{background:ButtonFace;color:ButtonText}}
    </style><button type="button" title="Volné termíny, série a kontrolní náhled kalendáře"><span class="icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-13 5 3 3 5-5"/></svg></span><span>Najít termín</span><span class="arrow" aria-hidden="true">→</span></button>`;
    let cardButtonStack=null;
    function detachCardTile(){
      cardTileHost.remove();
      if(cardButtonStack){
        const parent=cardButtonStack.parentNode;
        if(parent){while(cardButtonStack.firstChild)parent.insertBefore(cardButtonStack.firstChild,cardButtonStack);cardButtonStack.remove();}
        cardButtonStack=null;
      }
    }

    const cardContext=document.createElement('p');cardContext.style.cssText='padding:10px;background:#edf8f6;border-radius:7px;font-size:12px';cardContext.hidden=true;
    el('heading').after(cardContext);
    let activeCardPath=null, bookingPatientId=null, voucherPatientId=null;
    const voucherCounters=new WeakMap();let voucherCounterSequence=0;
    function syncVisitVoucherCounter(){
      if(!preferences.voucherCounter){document.querySelectorAll('[data-fyzion-voucher-counter]').forEach(box=>box.remove());return;}
      let form;try{form=visitForm();}catch(_){return;}
      if(!form)return;
      const group=form.querySelector('.date-time__input-group'),dateInput=group?.querySelector('input.q-field__native');
      if(!dateInput)return;
      let fieldId=null;try{fieldId=visitPatientId(form);}catch(_){return;}
      const routeId=patientCardKey(location.pathname),queryId=new URLSearchParams(location.search).get('patientId');
      const ids=[fieldId,routeId,queryId].filter(Boolean);let key=ids.length&&new Set(ids).size===1?ids[0]:null;
      let clientName='';try{clientName=visitField(form,'Klient').querySelector('.q-field__native .ellipsis')?.textContent.trim()||'';}catch(_){}
      let counter=voucherCounters.get(form);
      if(counter?.clientName&&clientName&&counter.clientName!==clientName&&!fieldId)counter.unverifiedKey=key;
      if(counter?.unverifiedKey&&counter.unverifiedKey===key&&!fieldId)key=null;
      const signature=(key||'unknown')+'|'+clientName;
      if(!counter){
        const box=document.createElement('section');box.dataset.fyzionVoucherCounter='true';box.style.cssText='display:block;position:static;box-sizing:border-box;flex:0 0 auto;align-self:stretch;grid-column:1 / -1;width:100%;min-width:0;max-width:100%;margin:8px 0 14px;padding:12px;border:1px solid #b5d4c7;border-radius:8px;background:#f1faf6;clear:both;overflow-wrap:anywhere';
        const label=document.createElement('label');label.textContent='Vystavení FT poukazu';label.htmlFor='fyzion-visit-voucher-issued-'+(++voucherCounterSequence);label.style.cssText='display:block;font-size:13px;margin-bottom:5px';
        const input=document.createElement('input');input.type='date';input.id=label.htmlFor;input.style.cssText='padding:7px;border:1px solid #b5c5ce;border-radius:5px;background:white;color:#203743';
        const output=document.createElement('p');output.setAttribute('role','status');output.setAttribute('aria-live','polite');output.style.cssText='margin:8px 0 0;font-size:14px;font-weight:600';
        const hint=document.createElement('p');hint.textContent='Limit 40 dní se vztahuje na první návštěvu. U dalších návštěv série může být počet dní vyšší.';hint.style.cssText='font-size:12px;margin:6px 0 0;color:#475569';
        box.append(label,input,output,hint);counter={box,input,output,signature:null,key:null};voucherCounters.set(form,counter);
        input.addEventListener('input',()=>{
          if(counter.key){el('voucher-issued').value=input.value;voucherPatientId=counter.key;rememberSearchDraft();}
          syncVisitVoucherCounter();
        });
        form.addEventListener('input',syncVisitVoucherCounter);form.addEventListener('change',syncVisitVoucherCounter);
      }
      if(clientName)counter.clientName=clientName;
      const dateRow=group.closest('.date-time'),anchor=dateRow&&form.contains(dateRow)?dateRow:group;
      if(counter.box.previousElementSibling!==anchor)anchor.after(counter.box);
      if(counter.signature!==signature){
        counter.signature=signature;counter.key=key;counter.input.value='';
        if(key&&key===voucherPatientId)counter.input.value=el('voucher-issued').value;
        else if(key)try{const saved=JSON.parse(sessionStorage.getItem('fyzion-plus-search-draft-v1:'+key)||'null');if(saved?.schema===1&&voucherVisitStatus(saved.voucher,saved.voucher).kind==='ok')counter.input.value=saved.voucher;}catch(_){}
      }
      if(key&&key===voucherPatientId){
        if(counter.lastPanelValue!==el('voucher-issued').value)counter.input.value=el('voucher-issued').value;
        counter.lastPanelValue=el('voucher-issued').value;
      }else counter.lastPanelValue=null;
      const result=voucherVisitStatus(counter.input.value,dateInput.value),warning=['late','before','invalid'].includes(result.kind);
      counter.box.dataset.status=result.kind;counter.box.style.background=warning?'#fff0ee':'#f1faf6';counter.box.style.borderColor=warning?'#c34632':'#b5d4c7';
      counter.output.style.color=warning?'#a42318':'#176b50';if(counter.output.textContent!==result.text)counter.output.textContent=result.text;
    }
    tileRoot.querySelector('button').onclick=()=>{
      const key=patientCardKey(location.pathname);if(!key)return;
      if(voucherPatientId!==key){el('voucher-issued').value='';clear();resultLoaded=null;}
      voucherPatientId=key;
      activeCardPath=location.pathname;bookingPatientId=key;
      cardContext.textContent='Otevřeno z karty klienta č. '+key+'. Vyberte termín a klikněte na Připravit návštěvu. Fyzion+ otevře + Návštěva, počká na klienta a doplní údaje termínu.';
      cardContext.hidden=false;el('panel').hidden=false;keepInside(el('widget'));render();
      if(!state.transport)el('navigation').textContent='Pro načtení dostupnosti nejprve otevřete běžný kalendář Fyzionu. Poté se vraťte na kartu klienta.';
      el('close').focus();
    };
    const nativeVisitSearchButtons=new Map();
    function syncNativeVisitSearch(){
      let form;
      try{form=visitForm();}catch(_){return;}
      const targets=new Set(form?[...form.querySelectorAll('button,a[role="button"],a.q-btn')]
        .filter(button=>newVisitButtonText(button)==='najit termin'):[]);
      for(const [button,previous] of nativeVisitSearchButtons){
        if(targets.has(button))continue;
        if(previous.value)button.style.setProperty('display',previous.value,previous.priority);
        else button.style.removeProperty('display');
        nativeVisitSearchButtons.delete(button);
      }
      for(const button of targets){
        if(!nativeVisitSearchButtons.has(button))nativeVisitSearchButtons.set(button,{
          value:button.style.getPropertyValue('display'),priority:button.style.getPropertyPriority('display')
        });
        button.style.setProperty('display','none','important');
      }
    }
    const hiddenNativeVisitButtons=new Map();
    function syncNativeVisitButton(){
      const onCard=!!patientCardKey(location.pathname)&&!/\/new\/?$/.test(location.pathname);
      const targets=new Set(preferences.hideNativeVisitButton&&onCard?[...document.querySelectorAll('button,a')].filter(button=>
        (visitVisible(button)||hiddenNativeVisitButtons.has(button))&&!button.closest('form,[role="dialog"],.q-dialog')&&
        ['nova navsteva','navsteva'].includes(newVisitButtonText(button))):[]);
      for(const [button,previous] of hiddenNativeVisitButtons){
        if(targets.has(button))continue;
        if(previous.value)button.style.setProperty('display',previous.value,previous.priority);
        else button.style.removeProperty('display');
        button.removeAttribute('data-fyzion-plus-hidden-new-visit');hiddenNativeVisitButtons.delete(button);
      }
      for(const button of targets){
        if(!hiddenNativeVisitButtons.has(button))hiddenNativeVisitButtons.set(button,{value:button.style.getPropertyValue('display'),priority:button.style.getPropertyPriority('display')});
        button.setAttribute('data-fyzion-plus-hidden-new-visit','');button.style.setProperty('display','none','important');
      }
    }
    function syncPatientTile(){
      syncVisitVoucherCounter();
      syncNativeVisitSearch();syncNativeVisitButton();
      if(!preferences.bookingModule){detachCardTile();bookingPatientId=null;activeCardPath=null;cardContext.hidden=true;cardContext.textContent='';return;}
      const key=patientCardKey(location.pathname);
      if(key&&voucherPatientId&&key!==voucherPatientId){el('voucher-issued').value='';voucherPatientId=null;clear();resultLoaded=null;}
      if(key&&bookingPatientId&&key!==bookingPatientId){bookingPatientId=null;activeCardPath=null;cardContext.hidden=true;cardContext.textContent='';}
      if(!key){detachCardTile();return;}
      const buttons=[...document.querySelectorAll('button,a')].filter(button=>(visitVisible(button)||button.hasAttribute('data-fyzion-plus-hidden-new-visit'))&&
        !button.closest('form,[role="dialog"],.q-dialog')&&['nova navsteva','navsteva'].includes(newVisitButtonText(button)));
      if(buttons.length!==1){detachCardTile();return;}
      const anchor=buttons[0];
      if(cardButtonStack&&anchor.parentElement===cardButtonStack){
        if(cardTileHost.parentElement!==cardButtonStack)cardButtonStack.prepend(cardTileHost);return;
      }
      detachCardTile();
      cardButtonStack=document.createElement('div');cardButtonStack.className='fyzion-plus-visit-stack';
      cardButtonStack.style.cssText='display:inline-flex;flex-direction:column;align-items:stretch;gap:6px;max-width:100%;vertical-align:top';
      anchor.before(cardButtonStack);cardButtonStack.append(cardTileHost,anchor);

    }
    syncPatientTile();setInterval(syncPatientTile,800);

    function draggable(handle, target) {
      let drag = null, suppress = false;
      handle.addEventListener('pointerdown', e => {
        if (e.button !== 0 || e.target.closest('button') && e.target !== handle) return;
        const box = target.getBoundingClientRect();
        drag = { id: e.pointerId, x: e.clientX, y: e.clientY, left: box.left, top: box.top, moved: false };
        suppress = false; handle.setPointerCapture(e.pointerId);
      });
      handle.addEventListener('pointermove', e => {
        if (!drag || drag.id !== e.pointerId) return;
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (Math.hypot(dx, dy) < 4 && !drag.moved) return;
        drag.moved = true;
        target.style.left = `${drag.left + dx}px`; target.style.top = `${drag.top + dy}px`; target.style.bottom = 'auto';
        keepInside(target);
      });
      const end = e => {
        if (!drag || drag.id !== e.pointerId) return;
        suppress = drag.moved;
        if(drag.moved){const box=target.getBoundingClientRect();preferences.position={x:Math.max(0,box.left),y:Math.max(0,box.top)};persistPreferences();}
        drag = null;
        if (handle.hasPointerCapture(e.pointerId)) handle.releasePointerCapture(e.pointerId);
        setTimeout(() => { suppress = false; }, 0);
      };
      handle.addEventListener('pointerup', end); handle.addEventListener('pointercancel', end);
      handle.addEventListener('click', e => { if (suppress) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
    }
    draggable(el('toggle'), el('widget')); draggable(el('heading'), el('widget'));
    window.addEventListener('resize', () => keepInside(el('widget')));
    for (const id of ['therapist', 'duration', 'from', 'days']) el(id).oninput = () => { clear(); resultLoaded = null; render(); };
    el('therapist').onchange = () => {el('therapist').oninput();saveTherapistSelection();};
    for(const input of [...patientDays.values(),el('patient-from'),el('patient-to')])input.onchange=()=>{clear();resultLoaded=null;};
    el('first-within40').onchange=()=>{
      preferences=validatePreferences({...preferences,firstWithin40:el('first-within40').checked});
      clear();resultLoaded=null;persistPreferences();
    };
    el('voucher-issued').oninput=()=>{clear();resultLoaded=null;};
    el('series-count').oninput=()=>{clear();resultLoaded=null;};
    el('series-count').onchange=()=>{
      try{preferences=validatePreferences({...preferences,seriesCount:Number(el('series-count').value)});persistPreferences();}
      catch(e){el('message').textContent=e.message;}
    };
    el('series-single').onchange=()=>{
      preferences=validatePreferences({...preferences,seriesSingle:el('series-single').checked});
      clear();resultLoaded=null;persistPreferences();
    };
    function setAllSelection(include) {
      for (const [id, input] of checkboxes) { input.checked = include; if (include) excluded.delete(id); else excluded.add(id); }
      clear(); resultLoaded = null; saveTherapistSelection();render();
    }
    el('select-all').onclick = () => setAllSelection(true);
    el('select-none').onclick = () => setAllSelection(false);
    el('settings-toggle').onclick = () => {
      el('settings').hidden = !el('settings').hidden;
      el('settings-toggle').setAttribute('aria-expanded', String(!el('settings').hidden));
      el('settings-toggle').setAttribute('aria-label',el('settings').hidden?'Otevřít nastavení Fyzion+':'Zavřít nastavení Fyzion+');
      positionSettingsDock();
    };
    el('settings-close').onclick=()=>{
      el('settings').hidden=true;el('settings-toggle').setAttribute('aria-expanded','false');el('settings-toggle').setAttribute('aria-label','Otevřít nastavení Fyzion+');
    };
    el('settings-reset').onclick = () => {
      permanentlyHidden.clear();
      for (const input of settingsInputs.values()) input.checked = true;
      saveSettings();
    };
    el('therapists-toggle').onclick=()=>{
      el('therapists-panel').hidden=!el('therapists-panel').hidden;
      el('therapists-toggle').setAttribute('aria-expanded',String(!el('therapists-panel').hidden));
      positionTherapistDock();
    };
    async function changeTherapists(mode){
      if(searching||navigating)return;
      if(!/^\/calendar(?:\/|$)/.test(location.pathname))return;
      if(!state.transport){el('therapists-message').textContent='Nejprve otevřete kalendář a počkejte na přihlášené načtení dat.';return;}
      navigating=true;render();
      const snapshot=state.changes,abort=new AbortController(),timeout=setTimeout(()=>abort.abort(),TIMEOUTS.search);
      const originalPath=location.pathname;let changingNativeFilter=false;
      const check=()=>{if(abort.signal.aborted||location.pathname!==originalPath||(!changingNativeFilter&&snapshot!==state.changes))throw Error('Operace byla přerušena. Zkontrolujte aktuální výběr terapeutů.');};
      const transport={headers:new Headers(state.transport.headers),credentials:state.transport.credentials};
      el('therapists-diagnostics').hidden=true;el('therapists-reasons').replaceChildren();
      el('therapists-message').textContent='Načítám aktuální terapeuty…';
      try{
        const resources=arrayOf(await readApi('https://api.fyzion.cz/v1/calendar-users/resources/',transport,abort.signal));
        check();
        const allowedResources=resources.filter(r=>!permanentlyHidden.has(r.id));
        let desired=mode==='all'?allowedResources.map(r=>r.id):[];
        let todayDate=null;
        if(mode==='now'||mode==='today'){
          const now=Date.now(),date=parts(now).date;
          todayDate=date;
          const url=new URL('https://api.fyzion.cz/v1/calendar-users/events/');
          url.searchParams.set('start',new Date(localMs(date,'00:00:00')).toISOString());
          url.searchParams.set('end',new Date(localMs(nextDay(date),'00:00:00')).toISOString());
          for(const r of allowedResources)url.searchParams.append('user_ids',r.id);
          el('therapists-message').textContent=mode==='today'?'Ověřuji všechny dnešní události…':'Ověřuji pracovní dobu, volno a právě probíhající události…';
          const events=allowedResources.length?availabilityOnly(arrayOf(await readApi(url,transport,abort.signal))):[];
          check();
          const currentNow=Date.now();
          if(parts(currentNow).date!==date)throw Error('Během načítání se změnil den. Zopakujte výběr.');
          const statuses=resources.map(r=>({resource:r,...(permanentlyHidden.has(r.id)?{working:false,reason:'Vypnuto v nastavení Fyzion+.'}:mode==='today'?todayEventStatus(r,events,currentNow):workingResourceStatus(r,events,currentNow,preferences))}));
          desired=statuses.filter(item=>item.working).map(item=>item.resource.id);
          el('therapists-check-time').textContent='Posouzeno podle skutečného času: '+new Intl.DateTimeFormat('cs-CZ',{timeZone:ZONE,dateStyle:'short',timeStyle:'medium'}).format(currentNow)+' (Praha).';
          for(const item of statuses){const li=document.createElement('li');li.textContent=item.resource.title+' — '+item.reason;el('therapists-reasons').append(li);}
          el('therapists-diagnostics').hidden=false;
        }
        check();
        if(mode==='today'){
          changingNativeFilter=true;
          el('therapists-message').textContent='Přepínám kalendář na dnešek…';
          await navigateCalendarDate(todayDate,check);
          if(parts(Date.now()).date!==todayDate)throw Error('Během výběru se změnil den. Zopakujte výběr.');
        }
        changingNativeFilter=true;
        const count=await setTherapistSelection(resources,desired,check,n=>{el('therapists-message').textContent=`Upravuji výběr terapeutů: ${n} změn…`;});
        el('therapists-message').textContent=mode==='now'?`Právě pracují: vybráno ${count} terapeutů podle skutečného dnešního času.`:
          mode==='today'?`Dnes pracují: vybráno ${count} terapeutů s dnešními událostmi. Kalendář přesunut na dnešek.`:
          mode==='all'?`Vybráni všichni povolení terapeuti (${count}).`:'Všichni terapeuti jsou skrytí.';
      }catch(e){el('therapists-message').textContent=`Výběr se nepodařilo dokončit: ${e.message}`;}
      finally{clearTimeout(timeout);navigating=false;render();}
    }
    for(const mode of ['now','today','all','none'])el('therapists-'+mode).onclick=()=>{
      el('therapists-panel').hidden=false;
      el('therapists-toggle').setAttribute('aria-expanded','true');
      return changeTherapists(mode);
    };
    el('cancel').onclick = () => {controller?.abort();preparationController?.abort();};
    // FYZION_NEAREST_FREE_TILE_V1: independent quick search.
    // FYZION_NEAREST_FREE_TILE_V2: compact panel, next day, exclusive calendar filter.
    // FYZION_NEAREST_FREE_TILE_V3: all therapists, multiple options, independent availability filters.
    (() => {
      const row=el('tile-row');
      if(!row||!row.parentElement||root.getElementById('quick-nearest-free'))return;
      const ALL='__all__', key='fyzion-plus-quick-nearest-therapist-v1', collapseKey='fyzion-plus-quick-nearest-collapsed-v2', enabledKey='fyzion-plus-quick-nearest-enabled-v2', filterKey='fyzion-plus-quick-nearest-filter-v3';
      const tile=document.createElement('section');tile.id='quick-nearest-free';tile.hidden=true;
      tile.style.cssText='width:204px;max-width:calc(100vw - 24px);background:#fff;color:#34454c;border:1px solid #e8c5d1;border-radius:8px;padding:5px 6px;box-shadow:0 2px 8px #0002;display:grid;gap:4px;';
      const makeButton=(text,primary=false)=>{const b=document.createElement('button');b.type='button';b.textContent=text;b.style.cssText='margin:0;padding:5px 6px;min-height:26px;border:1px solid '+(primary?'#a52352':'#e3c9d2')+';border-radius:5px;background:'+(primary?'#a52352':'#fff')+';color:'+(primary?'white':'#842344')+';font:500 11px/1.3 Arial,sans-serif;white-space:normal;';return b;};
      const head=document.createElement('div');head.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:5px;';
      const title=document.createElement('span');title.textContent='Nejbližší volný termín';title.style.cssText='font:600 11px/1.3 Arial,sans-serif;';
      const collapse=makeButton('−');collapse.style.cssText+='min-height:19px;padding:1px 6px;';
      const body=document.createElement('div');body.id='quick-nearest-free-body';body.style.cssText='display:grid;gap:4px;';collapse.setAttribute('aria-controls',body.id);
      const select=document.createElement('select');select.setAttribute('aria-label','Terapeut pro nejbližší volný termín');select.style.cssText='width:100%;margin:0;padding:3px 4px;min-height:24px;border:1px solid #ddd;border-radius:5px;background:white;color:#34454c;font-size:11px;';
      const filters=document.createElement('details');filters.style.cssText='margin:0;padding:3px 4px;border:1px solid #eee;border-radius:5px;font:11px/1.3 Arial,sans-serif;';
      const summary=document.createElement('summary');summary.style.cssText='cursor:pointer;color:#842344;';summary.textContent='Dny a časy';
      const daysBox=document.createElement('div');daysBox.style.cssText='display:grid;grid-template-columns:repeat(4,1fr);gap:3px;margin:5px 0;';
      const daysInputs=new Map();const dayLabels=[[1,'Po'],[2,'Út'],[3,'St'],[4,'Čt'],[5,'Pá'],[6,'So'],[0,'Ne']];
      for(const [d,name] of dayLabels){const l=document.createElement('label'),i=document.createElement('input');i.type='checkbox';i.checked=true;i.style.cssText='width:auto;margin:0;';l.style.cssText='display:flex;align-items:center;gap:2px;margin:0;font:11px Arial,sans-serif;';l.append(i,document.createTextNode(name));daysBox.append(l);daysInputs.set(d,i);}
      const timeBox=document.createElement('div');timeBox.style.cssText='display:grid;grid-template-columns:1fr 1fr;gap:4px;';
      function timeInput(name){const l=document.createElement('label');l.style.cssText='margin:0;font:10px Arial,sans-serif;min-width:0;';l.textContent=name;const i=document.createElement('input');i.type='time';i.step='900';i.setAttribute('aria-label',name);i.style.cssText='display:block;width:100%;min-width:0;margin:2px 0;padding:2px;font:11px Arial,sans-serif;';l.append(i);timeBox.append(l);return i;}
      const timeFrom=timeInput('Od'),timeTo=timeInput('Do');
      const filterActions=document.createElement('div');filterActions.style.cssText='display:grid;grid-template-columns:1fr 1fr;gap:4px;margin-top:4px;';
      const apply=makeButton('Použít',true),reset=makeButton('Bez omezení');filterActions.append(apply,reset);filters.append(summary,daysBox,timeBox,filterActions);
      const button=makeButton('Najít nejbližší termín',true);button.style.width='100%';
      const resultHead=document.createElement('small');resultHead.style.cssText='font:600 10px/1.3 Arial,sans-serif;color:#842344;';resultHead.hidden=true;
      const results=document.createElement('div');results.style.cssText='display:grid;gap:3px;max-height:112px;overflow-y:auto;overscroll-behavior:contain;';results.hidden=true;
      const actions=document.createElement('div');actions.style.cssText='display:grid;grid-template-columns:1fr 30px;gap:4px;';
      const next=makeButton('Další den ›');next.title='Najít první následující volný den a otevřít nejbližší termín';
      const refresh=makeButton('↻');refresh.title='Hledat znovu od aktuálního času';refresh.setAttribute('aria-label',refresh.title);
      const note=document.createElement('small');note.setAttribute('role','status');note.setAttribute('aria-live','polite');note.style.cssText='font:10px/1.3 Arial,sans-serif;color:#606a70;overflow-wrap:anywhere;';
      const cancel=makeButton('Zrušit');cancel.hidden=true;
      actions.append(next,refresh);head.append(title,collapse);body.append(select,filters,button,resultHead,results,actions,note,cancel);tile.append(head,body);
      if(getComputedStyle(row.parentElement).flexDirection==='column-reverse')row.before(tile);else row.after(tile);
      const defaultFilter=()=>({days:[0,1,2,3,4,5,6],from:'',to:''});
      let chosen=ALL,collapsed=false,enabled=true,signature='',filter=defaultFilter(),dirty=false,slots=[],foundDay=null,foundAt=0,foundChanges=null,foundOvertime=null,running=false,abort=null,phase='',errorText='',resultButtons=[];
      try{chosen=localStorage.getItem(key)||ALL;collapsed=localStorage.getItem(collapseKey)==='1';enabled=localStorage.getItem(enabledKey)!=='0';const saved=localStorage.getItem(filterKey);if(saved)filter=validatePatientPreferences(JSON.parse(saved));}catch(_){}
      const persist=(k,v)=>{try{localStorage.setItem(k,v);}catch(_){}};
      const dayFmt=new Intl.DateTimeFormat('cs-CZ',{timeZone:'Europe/Prague',weekday:'short',day:'numeric',month:'numeric'});
      const timeFmt=new Intl.DateTimeFormat('cs-CZ',{timeZone:'Europe/Prague',hour:'2-digit',minute:'2-digit'});
      const onCalendar=()=>/^\/calendar(?:\/|$)/.test(location.pathname);
      const format=s=>timeFmt.format(s.start)+'–'+timeFmt.format(s.end);
      const currentFilter=()=>validatePatientPreferences({days:[...daysInputs].filter(([,i])=>i.checked).map(([d])=>d),from:timeFrom.value,to:timeTo.value});
      function filterSummary(){summary.textContent='Dny a časy'+(dirty?' · nepotvrzeno':filter.days.length===7&&!filter.from&&!filter.to?'':` · ${filter.days.length===7?'Všechny dny':dayLabels.filter(([d])=>filter.days.includes(d)).map(([,s])=>s).join(', ')}${filter.from||filter.to?' '+(filter.from||'00:00')+'–'+(filter.to||'24:00'):''}`);}
      function fillFilter(){for(const [d,i] of daysInputs)i.checked=filter.days.includes(d);timeFrom.value=filter.from;timeTo.value=filter.to;filterSummary();}
      fillFilter();
      const settings=el('settings');let show=null;
      if(settings){const label=document.createElement('label');label.style.cssText='display:flex;align-items:center;gap:6px;margin:6px 0;font-size:12px;';show=document.createElement('input');show.type='checkbox';show.checked=enabled;show.style.cssText='width:auto;margin:0;';label.append(show,document.createTextNode('Zobrazovat Nejbližší volný termín'));(settings.querySelector('details')||settings).append(label);show.onchange=()=>{enabled=show.checked;persist(enabledKey,enabled?'1':'0');if(!enabled&&phase==='search')abort?.abort();sync();};}
      function paint(){
        results.replaceChildren();resultButtons=[];resultHead.hidden=results.hidden=!slots.length;
        if(!slots.length)return;
        resultHead.textContent=dayFmt.format(slots[0].start)+' · '+slots.length+' možností';
        slots.forEach((s,index)=>{const b=makeButton(format(s)+(select.value===ALL?' · '+s.title:''),index===0);b.title=dayFmt.format(s.start)+' · '+format(s)+' · '+s.title+' · Otevřít v kalendáři';b.style.cssText+='text-align:left;width:100%;overflow-wrap:anywhere;';b.onclick=()=>void run('open',s);results.append(b);resultButtons.push(b);});
      }
      function invalidate(message=''){slots=[];foundDay=null;errorText=message;button.textContent='Najít nejbližší termín';note.textContent=message||'30 min · od teď';paint();}
      function stale(){return slots.length&&(Date.now()-foundAt>=120000||foundChanges!==state.changes||foundOvertime!==preferences.includeOvertime||slots.some(s=>s.start<=Date.now()));}
      function sync(){
        const visible=enabled&&!row.hidden&&!el('toggle').hidden&&onCalendar();tile.hidden=!visible;
        if(!visible){if(phase==='search')abort?.abort();return;}
        tile.style.width=collapsed?'max-content':'204px';body.hidden=collapsed;collapse.textContent=collapsed?'+':'−';collapse.title=collapsed?'Rozbalit dlaždici':'Sbalit dlaždici';collapse.setAttribute('aria-label',collapse.title);collapse.setAttribute('aria-expanded',String(!collapsed));
        const list=(state.resources||[]).filter(r=>r.id&&!permanentlyHidden.has(r.id));const sig=JSON.stringify(list.map(r=>[r.id,r.title]));
        if(sig!==signature&&!running&&state.transport&&Array.isArray(state.resources)){signature=sig;const old=chosen;select.replaceChildren(new Option('Všichni',ALL),...list.map(r=>new Option(r.title||'Terapeut',r.id)));chosen=chosen===ALL||list.some(r=>r.id===chosen)?chosen:ALL;select.value=chosen;if(old!==chosen){persist(key,chosen);invalidate('Původní terapeut není dostupný.');}else if(slots.some(s=>permanentlyHidden.has(s.resourceId)))invalidate('Výběr terapeutů se změnil.');}
        const busy=running||searching||navigating,ready=!!state.transport&&!!state.resources&&!state.pending.size&&!!list.length;
        select.disabled=busy||!list.length;button.disabled=busy||!ready||dirty;refresh.disabled=button.disabled;next.disabled=button.disabled||!foundDay;
        for(const b of resultButtons)b.disabled=button.disabled;
        for(const i of [...daysInputs.values(),timeFrom,timeTo,apply,reset])i.disabled=busy;
        if(show)show.disabled=running&&phase==='navigate';
        if(!running&&stale()&&!errorText&&!dirty)note.textContent='Před otevřením znovu ověřím dostupnost.';
      }
      function setFound(values,message){slots=values;foundDay=parts(values[0].start).date;foundAt=Date.now();foundChanges=state.changes;foundOvertime=preferences.includeOvertime;errorText='';button.textContent='Najít nejbližší termín';note.textContent=message;paint();}
      async function run(mode,target=null){
        if(running||searching||navigating||!select.value||!state.transport||state.pending.size||!enabled||dirty)return;
        if(mode==='next'&&!foundDay||mode==='open'&&!target)return;
        const previousDay=foundDay,id=select.value,changes=state.changes,includeOvertime=preferences.includeOvertime,patientPreferences={...filter,days:[...filter.days]};
        running=true;navigating=true;phase='search';abort=new AbortController();const signal=abort.signal;
        const timer=setTimeout(()=>abort?.abort(),Math.max(30000,Number(TIMEOUTS.search)||30000));
        const check=()=>{if(signal.aborted||changes!==state.changes||!onCalendar()||id!==ALL&&permanentlyHidden.has(id))throw Error('Kalendář se změnil nebo hledání bylo zrušeno. Zkuste znovu.');};
        const guard=()=>{if(signal.aborted||!onCalendar())throw Error('Přechod byl přerušen. Zkontrolujte filtr terapeutů.');};
        errorText='';button.textContent='Ověřuji…';note.textContent='Načítám rozvrh…';cancel.hidden=false;
        try{
          render();sync();
          const auth={headers:new Headers(state.transport.headers),credentials:state.transport.credentials};
          const resources=arrayOf(await readApi('https://api.fyzion.cz/v1/calendar-users/resources/',auth,signal));check();
          const matches=resources.filter(r=>!permanentlyHidden.has(r.id)&&(id===ALL||r.id===id));
          if(!matches.length||id!==ALL&&matches.length!==1)throw Error('Terapeuty nelze jednoznačně ověřit.');
          if(matches.some(r=>typeof r.id!=='string'||!r.id)||new Set(matches.map(r=>r.id)).size!==matches.length)throw Error('Neplatný seznam terapeutů.');
          async function getSlots(from,to,selected,checkNow=check){
            checkNow();const url=new URL('https://api.fyzion.cz/v1/calendar-users/events/');url.searchParams.set('start',new Date(from).toISOString());url.searchParams.set('end',new Date(to).toISOString());for(const r of selected)url.searchParams.append('user_ids',r.id);
            const events=availabilityOnly(arrayOf(await readApi(url,auth,signal)));checkNow();
            const result=findAllSlots({resources:selected,events,from,to,duration:30,now:Date.now()+1,limit:Math.ceil((to-from)/900000+8)*selected.length+1,patientPreferences,includeOvertime,blocking:preferences});
            if(result.more)throw Error('Výsledky nejsou úplné. Zkuste konkrétního terapeuta.');return result.slots;
          }
          async function exact(s,checkNow){
            const selected=matches.filter(r=>r.id===s.resourceId&&!permanentlyHidden.has(r.id));if(selected.length!==1)return null;
            const date=parts(s.start).date,from=localMs(date,'00:00:00'),to=localMs(nextDay(date),'00:00:00');
            return (await getSlots(from,to,selected,checkNow)).find(x=>x.resourceId===s.resourceId&&x.start===s.start&&x.end===s.end)||null;
          }
          let candidate=null;
          if(mode==='open'){
            candidate=await exact(target,check);
            if(!candidate){invalidate('Tento termín již není dostupný. Hledejte znovu.');return;}
          }else{
            const today=parts(Date.now()).date,lower=localMs(mode==='next'?nextDay(previousDay):today,'00:00:00');
            for(const chunk of rangeChunks(today,180)){
              check();if(chunk.to<=lower)continue;note.textContent='Hledám do '+dayFmt.format(chunk.to-1)+'…';
              const found=await getSlots(Math.max(chunk.from,lower),chunk.to,matches);
              if(!found.length)continue;
              const firstDate=parts(found[0].start).date;
              setFound(found.filter(s=>parts(s.start).date===firstDate),'30 min · vyberte čas');candidate=slots[0];break;
            }
            if(!candidate){if(mode==='next'&&slots.length){errorText='Další volný den v horizontu 180 dní nenalezen.';note.textContent=errorText;}else invalidate('V horizontu 180 dní není vhodný termín.');return;}
          }
          check();
          if(mode==='open'||mode==='next'){
            phase='navigate';cancel.hidden=true;note.textContent='Zobrazuji pouze terapeuta…';
            const count=await setTherapistSelection(resources,[candidate.resourceId],guard,()=>{});guard();if(count!==1)throw Error('Filtr nepotvrdil jediného terapeuta.');
            const verified=await exact(candidate,guard);if(!verified){invalidate('Termín již není volný. Hledejte znovu.');return;}
            note.textContent='Otevírám kalendář…';await navigateToSlot(verified,verified.resourceId);note.textContent='Otevřeno: '+verified.title+' · '+format(verified);
          }
        }catch(e){errorText=(phase==='navigate'?'Přechod/filtr: ':'Hledání: ')+(signal.aborted?'zrušeno nebo vypršel čas':e.message);note.textContent=errorText;}
        finally{clearTimeout(timer);abort=null;running=false;phase='';navigating=false;button.textContent='Najít nejbližší termín';cancel.hidden=true;render();sync();}
      }
      function markDirty(){dirty=true;invalidate('Potvrďte změnu filtru.');filterSummary();sync();}
      for(const i of [...daysInputs.values(),timeFrom,timeTo])i.onchange=markDirty;
      apply.onclick=()=>{try{filter=currentFilter();dirty=false;persist(filterKey,JSON.stringify(filter));filterSummary();filters.open=false;invalidate();sync();void run('find');}catch(e){note.textContent=e.message;}};
      reset.onclick=()=>{filter=defaultFilter();dirty=false;fillFilter();persist(filterKey,JSON.stringify(filter));filters.open=false;invalidate();sync();void run('find');};
      collapse.onclick=()=>{collapsed=!collapsed;persist(collapseKey,collapsed?'1':'0');sync();};
      select.onchange=()=>{chosen=select.value;persist(key,chosen);invalidate(dirty?'Potvrďte změnu filtru.':'');sync();if(!dirty)void run('find');};
      button.onclick=refresh.onclick=()=>void run('find');next.onclick=()=>void run('next');cancel.onclick=()=>{if(phase==='search')abort?.abort();};
      window.addEventListener('fyzion-plus-module-settings-imported',()=>{
        const cfg=readModuleSettings(localStorage).quick;chosen=cfg.therapist;collapsed=cfg.collapsed;enabled=cfg.enabled;filter=cfg.filter;
        dirty=false;signature='';if(show)show.checked=enabled;fillFilter();invalidate();sync();
      });
      invalidate();sync();setInterval(sync,500);
      // FYZION_NEAREST_FREE_TILE_HOVER_32
      // Zachová geometrii widgetu, aby se při přiblížení nepohyboval pod kurzorem.
      const hoverMedia=window.matchMedia('(hover: hover) and (pointer: fine)');
      const hoverRadius=48, hoverDelay=450;
      let hoverTimer=null, hoverPoint=null, hoverKeyboard=false, hoverShown=null;
      tile.style.transition='opacity 140ms ease';
      function hoverPaint(show){
        if(hoverShown===show)return;
        hoverShown=show;tile.style.opacity=show?'1':'0';tile.style.pointerEvents=show?'auto':'none';
      }
      function hoverNear(node){
        if(!hoverPoint||node.hidden)return false;
        const r=node.getBoundingClientRect();
        return r.width>0&&r.height>0&&hoverPoint.x>=r.left-hoverRadius&&hoverPoint.x<=r.right+hoverRadius&&hoverPoint.y>=r.top-hoverRadius&&hoverPoint.y<=r.bottom+hoverRadius;
      }
      function hoverWanted(){return !hoverMedia.matches||(hoverKeyboard&&tile.contains(root.activeElement))||hoverNear(tile)||hoverNear(row);}
      function hoverSync(immediate=false){
        if(tile.hidden){clearTimeout(hoverTimer);hoverTimer=null;hoverPaint(false);return;}
        if(hoverWanted()){clearTimeout(hoverTimer);hoverTimer=null;hoverPaint(true);return;}
        if(immediate){clearTimeout(hoverTimer);hoverTimer=null;hoverPaint(false);return;}
        if(hoverTimer===null&&hoverShown!==false)hoverTimer=setTimeout(()=>{hoverTimer=null;if(!hoverWanted())hoverPaint(false);},hoverDelay);
      }
      window.addEventListener('pointermove',e=>{if(e.pointerType==='touch')return;hoverPoint={x:e.clientX,y:e.clientY};hoverSync();},{passive:true,capture:true});
      document.documentElement.addEventListener('pointerleave',()=>{hoverPoint=null;hoverSync();},{passive:true});
      window.addEventListener('blur',()=>{hoverPoint=null;hoverSync();});
      window.addEventListener('keydown',()=>{hoverKeyboard=true;hoverSync();},true);
      window.addEventListener('pointerdown',e=>{if(e.pointerType!=='touch'){hoverKeyboard=false;hoverPoint={x:e.clientX,y:e.clientY};hoverSync();}},true);
      tile.addEventListener('focusin',()=>{if(hoverKeyboard)hoverSync();});
      tile.addEventListener('focusout',()=>queueMicrotask(()=>hoverSync()));
      hoverMedia.addEventListener('change',()=>hoverSync(true));
      window.addEventListener('resize',()=>hoverSync());
      new MutationObserver(()=>hoverSync()).observe(tile,{attributes:true,attributeFilter:['hidden']});
      hoverSync(true);setInterval(hoverSync,250);
    })();

    // FYZION_EMBEDDED_UPDATER_V1
    // FYZION_EMBEDDED_UPDATER_V2
    // FYZION_EMBEDDED_UPDATER_V21
    // FYZION_EMBEDDED_UPDATER_V22
    (()=>{
    const fzUpdaterSnapshot = [
      "Ly8gPT1Vc2VyU2NyaXB0PT0KLy8gQG5hbWUgICAgICAgICBGeXppb24rCi8vIEBuYW1lc3BhY2UgICAgbG9jYWwuZnl6aW9uLmhlbHBlcnMKLy8gQHZlcnNpb24gICAgICAyLjEuNAovLyBAaG9tZXBhZ2VVUkwgIGh0dHBzOi8vZ2l0aHViLmNvbS9icnVoYWVkd2luL0Z5emlvbl91cHJhdnkKLy8gQHVwZGF0ZVVSTCAgICBodHRwczovL3Jhdy5naXRodWJ1c2VyY29udGVudC5jb20vYnJ1aGFlZHdpbi9GeXppb25fdXByYXZ5L21haW4vZnl6aW9uLWhlbHBlci51c2VyLmpzCi8vIEBkb3dubG9hZFVSTCAgaHR0cHM6Ly9yYXcuZ2l0aHVidXNlcmNvbnRlbnQuY29tL2JydWhhZWR3aW4vRnl6aW9uX3VwcmF2eS9tYWluL2Z5emlvbi1oZWxwZXIudXNlci5qcwovLyBAZGVzY3JpcHRpb24gIEZ5emlvbisg4oCTIHZvbG7DqSB0ZXJtw61ueSwgb2JqZWRuw6F2w6Fuw60sIHRlcmFwZXV0aSwgcG9yYWR5LCBzdsOhdGt5LCBGVCBwb3VrYXp5IGEgdnpobGVkLgovLyBAbWF0Y2ggICAgICAgIGh0dHBzOi8vYXBwLmZ5emlvbi5jei8qCi8vIEBydW4tYXQgICAgICAgZG9jdW1lbnQtc3RhcnQKLy8gQGdyYW50ICAgICAgICBub25lCi8vIEBzYW5kYm94ICAgICAgcmF3Ci8vID09L1VzZXJTY3JpcHQ9PQoKKCgpID0+IHsKICAndXNlIHN0cmljdCc7CiAgLy8gRllaSU9OX1JFTEVBU0VfMl8xXzQKICBjb25zdCBaT05FID0gJ0V1cm9wZS9QcmFndWUnOwogIGNvbnN0IE1JTiA9IDYwMDAwOwogIGNvbnN0IE1BWF9BR0UgPSAxMjAwMDA7CiAgY29uc3QgVElNRU9VVFM9T2Jq",
      "ZWN0LmZyZWV6ZSh7c2VhcmNoOjE4MDAwMCxwcmV2aWV3OjYwMDAwLHByZXBhcmF0aW9uOjEyMDAwMCxjb250cm9sOjEwMDAwLGZvcm06MzAwMDAsc2V0dGxlOjI0MDAwfSk7CiAgY29uc3QgcGFydHNDYWNoZT1uZXcgTWFwKCksbG9jYWxUaW1lQ2FjaGU9bmV3IE1hcCgpOwogIGNvbnN0IGZtdCA9IG5ldyBJbnRsLkRhdGVUaW1lRm9ybWF0KCdlbi1DQScsIHsKICAgIHRpbWVab25lOiBaT05FLCB5ZWFyOiAnbnVtZXJpYycsIG1vbnRoOiAnMi1kaWdpdCcsIGRheTogJzItZGlnaXQnLAogICAgaG91cjogJzItZGlnaXQnLCBtaW51dGU6ICcyLWRpZ2l0Jywgc2Vjb25kOiAnMi1kaWdpdCcsIGhvdXJDeWNsZTogJ2gyMycKICB9KTsKICBmdW5jdGlvbiBwYXJ0cyhtcykgewogICAgaWYocGFydHNDYWNoZS5oYXMobXMpKXJldHVybiBwYXJ0c0NhY2hlLmdldChtcyk7CiAgICBjb25zdCBwID0gT2JqZWN0LmZyb21FbnRyaWVzKGZtdC5mb3JtYXRUb1BhcnRzKG5ldyBEYXRlKG1zKSkubWFwKHggPT4gW3gudHlwZSwgeC52YWx1ZV0pKTsKICAgIGNvbnN0IHJlc3VsdD1PYmplY3QuZnJlZXplKHsgZGF0ZTogYCR7cC55ZWFyfS0ke3AubW9udGh9LSR7cC5kYXl9YCwgdGltZTogYCR7cC5ob3VyfToke3AubWludXRlfToke3Auc2Vjb25kfWAgfSk7CiAgICBpZihwYXJ0c0NhY2hlLnNpemU+PTI0MDAwKXBhcnRzQ2FjaGUuY2xlYXIoKTsKICAgIHBhcnRzQ2FjaGUuc2V0KG1zLHJlc3VsdCk7cmV0dXJuIHJlc3VsdDsKICB9CiAgZnVuY3Rpb24gY2FsZW5kYXJXZWVr",
      "TGFiZWwoZGF0ZXMpewogICAgY29uc3Qgd2Vla3M9bmV3IE1hcCgpOwogICAgZm9yKGNvbnN0IGRhdGUgb2YgWy4uLm5ldyBTZXQoZGF0ZXMpXS5zb3J0KCkpewogICAgICBpZighL15cZHs0fS1cZHsyfS1cZHsyfSQvLnRlc3QoZGF0ZSkpY29udGludWU7CiAgICAgIGNvbnN0IGRheT1uZXcgRGF0ZShkYXRlKydUMTI6MDA6MDBaJyk7CiAgICAgIGlmKCFOdW1iZXIuaXNGaW5pdGUoZGF5LmdldFRpbWUoKSl8fGRheS50b0lTT1N0cmluZygpLnNsaWNlKDAsMTApIT09ZGF0ZSljb250aW51ZTsKICAgICAgZGF5LnNldFVUQ0RhdGUoZGF5LmdldFVUQ0RhdGUoKSs0LShkYXkuZ2V0VVRDRGF5KCl8fDcpKTsKICAgICAgY29uc3QgeWVhcj1kYXkuZ2V0VVRDRnVsbFllYXIoKTsKICAgICAgY29uc3Qgd2Vlaz1NYXRoLmNlaWwoKChkYXktRGF0ZS5VVEMoeWVhciwwLDEsMTIpKS84NjQwMDAwMCsxKS83KTsKICAgICAgd2Vla3Muc2V0KHllYXIrJy0nK3dlZWssd2Vlayk7CiAgICB9CiAgICBjb25zdCB2YWx1ZXM9Wy4uLndlZWtzLnZhbHVlcygpXTsKICAgIGlmKCF2YWx1ZXMubGVuZ3RoKXJldHVybicnOwogICAgaWYodmFsdWVzLmxlbmd0aD4yKXJldHVybidMaWNow6kgaSBzdWTDqSB0w71kbnknOwogICAgcmV0dXJuIHZhbHVlcy5tYXAod2Vlaz0+YCR7d2VlayUyPydMaWNow70nOidTdWTDvSd9IHTDvWRlbiAoJHt3ZWVrfS4pYCkuam9pbignIC8gJyk7CiAgfQogIGZ1bmN0aW9uIGxvY2FsTXMoZGF0ZSwgdGltZSkgewogICAgY29uc3Qga2V5PWRhdGUrJ1Qn",
      "K3RpbWU7CiAgICBpZihsb2NhbFRpbWVDYWNoZS5oYXMoa2V5KSlyZXR1cm4gbG9jYWxUaW1lQ2FjaGUuZ2V0KGtleSk7CiAgICBjb25zdCB0YXJnZXQgPSBEYXRlLnBhcnNlKGAke2RhdGV9VCR7dGltZX1aYCk7CiAgICBpZiAoIU51bWJlci5pc0Zpbml0ZSh0YXJnZXQpKSB0aHJvdyBFcnJvcignTmVwbGF0bsOpIGRhdHVtIG5lYm8gxI1hcy4nKTsKICAgIGNvbnN0IG9mZnNldHMgPSBuZXcgU2V0KCk7CiAgICBmb3IgKGNvbnN0IGRlbHRhIG9mIFstMzYsIDAsIDM2XSkgewogICAgICBjb25zdCBzYW1wbGUgPSB0YXJnZXQgKyBkZWx0YSAqIDM2MDAwMDA7CiAgICAgIGNvbnN0IHAgPSBwYXJ0cyhzYW1wbGUpOwogICAgICBvZmZzZXRzLmFkZChEYXRlLnBhcnNlKGAke3AuZGF0ZX1UJHtwLnRpbWV9WmApIC0gc2FtcGxlKTsKICAgIH0KICAgIGNvbnN0IG1hdGNoZXMgPSBbLi4ub2Zmc2V0c10ubWFwKG8gPT4gdGFyZ2V0IC0gbykuZmlsdGVyKG1zID0+IHsKICAgICAgY29uc3QgcCA9IHBhcnRzKG1zKTsgcmV0dXJuIHAuZGF0ZSA9PT0gZGF0ZSAmJiBwLnRpbWUgPT09IHRpbWU7CiAgICB9KTsKICAgIGlmIChtYXRjaGVzLmxlbmd0aCAhPT0gMSkgdGhyb3cgRXJyb3IoJ05lamVkbm96bmHEjW7DvSBuZWJvIG5lZXhpc3R1asOtY8OtIMSNYXMgcMWZaSB6bcSbbsSbIGxldG7DrWhvIMSNYXN1LicpOwogICAgaWYobG9jYWxUaW1lQ2FjaGUuc2l6ZT49NTAwMClsb2NhbFRpbWVDYWNoZS5jbGVhcigpOwogICAgbG9jYWxUaW1lQ2FjaGUuc2V0KGtleSxtYXRj",
      "aGVzWzBdKTsKICAgIHJldHVybiBtYXRjaGVzWzBdOwogIH0KICBmdW5jdGlvbiBuZXh0RGF5KGRhdGUpIHsgcmV0dXJuIG5ldyBEYXRlKERhdGUucGFyc2UoYCR7ZGF0ZX1UMTI6MDA6MDBaYCkgKyA4NjQwMDAwMCkudG9JU09TdHJpbmcoKS5zbGljZSgwLCAxMCk7IH0KICBmdW5jdGlvbiBhZGREYXlzKGRhdGUsIGNvdW50KSB7IHJldHVybiBuZXcgRGF0ZShEYXRlLnBhcnNlKGAke2RhdGV9VDEyOjAwOjAwWmApICsgY291bnQgKiA4NjQwMDAwMCkudG9JU09TdHJpbmcoKS5zbGljZSgwLCAxMCk7IH0KICAvLyBGWVpJT05fQ1pfSE9MSURBWVNfVEhFUkFQSVNUU19WMQogIC8vIEZZWklPTl9FQVNURVJfR1VBUkRfVjEgKGluY2x1ZGVkIGluIHRoZSBzaW5nbGUgaW50ZWdyYXRlZCBob2xpZGF5IHJ1bGUpCiAgZnVuY3Rpb24gY3pFYXN0ZXJIb2xpZGF5KGRhdGUpIHsKICAgIGlmICghL15cZHs0fS1cZHsyfS1cZHsyfSQvLnRlc3QoZGF0ZSkpIHJldHVybiAnJzsKICAgIGNvbnN0IHkgPSBOdW1iZXIoZGF0ZS5zbGljZSgwLDQpKTsKICAgIGlmICh5IDwgMTU4MyB8fCB5ID4gOTk5OCkgcmV0dXJuICcnOwogICAgY29uc3QgYT15JTE5LGI9TWF0aC5mbG9vcih5LzEwMCksYz15JTEwMCxkPU1hdGguZmxvb3IoYi80KSxlPWIlNDsKICAgIGNvbnN0IGY9TWF0aC5mbG9vcigoYis4KS8yNSksZz1NYXRoLmZsb29yKChiLWYrMSkvMyk7CiAgICBjb25zdCBoPSgxOSphK2ItZC1nKzE1KSUzMCxpPU1hdGguZmxvb3IoYy80KSxrPWMlNDsKICAgIGNvbnN0IGw9KDMy",
      "KzIqZSsyKmktaC1rKSU3LG09TWF0aC5mbG9vcigoYSsxMSpoKzIyKmwpLzQ1MSk7CiAgICBjb25zdCBuPWgrbC03Km0rMTE0OwogICAgY29uc3Qgc3VuZGF5PXkrJy0nK1N0cmluZyhNYXRoLmZsb29yKG4vMzEpKS5wYWRTdGFydCgyLCcwJykrJy0nK1N0cmluZyhuJTMxKzEpLnBhZFN0YXJ0KDIsJzAnKTsKICAgIHJldHVybiBkYXRlPT09YWRkRGF5cyhzdW5kYXksLTIpPydWZWxrw70gcMOhdGVrJzpkYXRlPT09YWRkRGF5cyhzdW5kYXksMSk/J1ZlbGlrb25vxI1uw60gcG9uZMSbbMOtJzonJzsKICB9CiAgZnVuY3Rpb24gY3pIb2xpZGF5QnVzeShmcm9tLHRvKSB7CiAgICBjb25zdCBibG9ja3M9W107CiAgICBmb3IobGV0IGRhdGU9cGFydHMoZnJvbSkuZGF0ZTtsb2NhbE1zKGRhdGUsJzAwOjAwOjAwJyk8dG87ZGF0ZT1uZXh0RGF5KGRhdGUpKSB7CiAgICAgIGlmKGN6UHVibGljSG9saWRheShkYXRlKSkgYmxvY2tzLnB1c2goW2xvY2FsTXMoZGF0ZSwnMDA6MDA6MDAnKSxsb2NhbE1zKG5leHREYXkoZGF0ZSksJzAwOjAwOjAwJyldKTsKICAgIH0KICAgIHJldHVybiBibG9ja3M7CiAgfQogIGNvbnN0IENaX0ZJWEVEX0hPTElEQVlTID0gT2JqZWN0LmZyZWV6ZSh7CiAgICAnMDEtMDEnOidOb3bDvSByb2sgLyBEZW4gb2Jub3Z5IHNhbW9zdGF0bsOpaG8gxI1lc2vDqWhvIHN0w6F0dScsCiAgICAnMDUtMDEnOidTdsOhdGVrIHByw6FjZScsICcwNS0wOCc6J0RlbiB2w610xJt6c3R2w60nLAogICAgJzA3LTA1JzonQ3lyaWwgYSBNZXRvZMSbaicsICcw",
      "Ny0wNic6J0RlbiB1cMOhbGVuw60gbWlzdHJhIEphbmEgSHVzYScsCiAgICAnMDktMjgnOidEZW4gxI1lc2vDqSBzdMOhdG5vc3RpJywgJzEwLTI4JzonRGVuIHZ6bmlrdSBzYW1vc3RhdG7DqWhvIMSNZXNrb3Nsb3ZlbnNrw6lobyBzdMOhdHUnLAogICAgJzExLTE3JzonRGVuIGJvamUgemEgc3ZvYm9kdSBhIGRlbW9rcmFjaWknLCAnMTItMjQnOifFoHTEm2Ryw70gZGVuJywKICAgICcxMi0yNSc6JzEuIHN2w6F0ZWsgdsOhbm/EjW7DrScsICcxMi0yNic6JzIuIHN2w6F0ZWsgdsOhbm/EjW7DrScKICB9KTsKICBmdW5jdGlvbiBjelB1YmxpY0hvbGlkYXkoZGF0ZSkgewogICAgaWYgKHR5cGVvZiBkYXRlIT09J3N0cmluZyd8fCEvXlxkezR9LVxkezJ9LVxkezJ9JC8udGVzdChkYXRlKSkgcmV0dXJuICcnOwogICAgY29uc3QgbXM9RGF0ZS5wYXJzZShkYXRlKydUMTI6MDA6MDBaJyk7CiAgICBpZighTnVtYmVyLmlzRmluaXRlKG1zKXx8bmV3IERhdGUobXMpLnRvSVNPU3RyaW5nKCkuc2xpY2UoMCwxMCkhPT1kYXRlKXJldHVybiAnJzsKICAgIHJldHVybiBDWl9GSVhFRF9IT0xJREFZU1tkYXRlLnNsaWNlKDUpXSB8fCBjekVhc3RlckhvbGlkYXkoZGF0ZSk7CiAgfQogIGZ1bmN0aW9uIGhvbGlkYXlJbkludGVydmFsKGZyb20sdG8pIHsKICAgIGlmKCFOdW1iZXIuaXNGaW5pdGUoZnJvbSl8fCFOdW1iZXIuaXNGaW5pdGUodG8pfHxmcm9tPj10bylyZXR1cm4gJyc7CiAgICBmb3IobGV0IGRhdGU9cGFydHMoZnJvbSkuZGF0ZTtsb2NhbE1zKGRhdGUsJzAw",
      "OjAwOjAwJyk8dG87ZGF0ZT1uZXh0RGF5KGRhdGUpKSB7CiAgICAgIGNvbnN0IGhvbGlkYXk9Y3pQdWJsaWNIb2xpZGF5KGRhdGUpO2lmKGhvbGlkYXkpcmV0dXJuIGhvbGlkYXk7CiAgICB9CiAgICByZXR1cm4gJyc7CiAgfQogIGZ1bmN0aW9uIHBhcnNlVmlzaXREYXRlKHJhdykgewogICAgY29uc3QgdmFsdWU9U3RyaW5nKHJhd3x8JycpLnRyaW0oKTsKICAgIGNvbnN0IG1hdGNoPS9eKFxkezEsMn0pXC5ccyooXGR7MSwyfSlcLlxzKihcZHs0fSkkLy5leGVjKHZhbHVlKTsKICAgIHJldHVybiBtYXRjaD9tYXRjaFszXSsnLScrbWF0Y2hbMl0ucGFkU3RhcnQoMiwnMCcpKyctJyttYXRjaFsxXS5wYWRTdGFydCgyLCcwJyk6dmFsdWU7CiAgfQogIC8vIEZZWklPTl9NRUVUSU5HX0JMT0NLU19WMSDigJMgbG9jYWwsIG9uZS1vZmYgY2FsZW5kYXIgYmxvY2tzLCBubyBldmVudCBjcmVhdGlvbi4KICBjb25zdCBtZWV0aW5nVGltZVBhdHRlcm49L14oPzpbMDFdXGR8MlswLTNdKTpbMC01XVxkJC87CiAgZnVuY3Rpb24gdmFsaWRhdGVNZWV0aW5nQmxvY2tzKHZhbHVlKSB7CiAgICBpZighQXJyYXkuaXNBcnJheSh2YWx1ZSl8fHZhbHVlLmxlbmd0aD4xMDApdGhyb3cgRXJyb3IoJ1Bvdm9sZW5vIG5lanbDvcWhZSAxMDAgYmxva2Fjw60gcG9yYWQuJyk7CiAgICBjb25zdCBzZWVuPW5ldyBTZXQoKTsKICAgIHJldHVybiB2YWx1ZS5tYXAoYj0+ewogICAgICBpZighYnx8dHlwZW9mIGIhPT0nb2JqZWN0J3x8QXJyYXkuaXNBcnJheShiKXx8dHlwZW9mIGIuaWQh",
      "PT0nc3RyaW5nJ3x8IWIuaWR8fGIuaWQubGVuZ3RoPjEwMHx8c2Vlbi5oYXMoYi5pZCkpdGhyb3cgRXJyb3IoJ05lcGxhdG7DvSBpZGVudGlmaWvDoXRvciBibG9rYWNlLicpOwogICAgICBzZWVuLmFkZChiLmlkKTsKICAgICAgaWYodHlwZW9mIGIudGl0bGUhPT0nc3RyaW5nJ3x8IWIudGl0bGUudHJpbSgpfHxiLnRpdGxlLnRyaW0oKS5sZW5ndGg+ODApdGhyb3cgRXJyb3IoJ07DoXpldiBwb3JhZHkgbXVzw60gbcOtdCAx4oCTODAgem5ha8WvLicpOwogICAgICBpZih0eXBlb2YgYi5kYXRlIT09J3N0cmluZyd8fCEvXlxkezR9LVxkezJ9LVxkezJ9JC8udGVzdChiLmRhdGUpfHxiLmRhdGU8JzE5MDAtMDEtMDEnfHxiLmRhdGU+Jzk5OTgtMTItMzEnfHwhY2FsZW5kYXJXZWVrTGFiZWwoW2IuZGF0ZV0pKXRocm93IEVycm9yKCdWeWJlcnRlIHBsYXRuw6kgZGF0dW0gcG9yYWR5LicpOwogICAgICBpZih0eXBlb2YgYi5zdGFydCE9PSdzdHJpbmcnfHx0eXBlb2YgYi5lbmQhPT0nc3RyaW5nJ3x8IW1lZXRpbmdUaW1lUGF0dGVybi50ZXN0KGIuc3RhcnQpfHwhbWVldGluZ1RpbWVQYXR0ZXJuLnRlc3QoYi5lbmQpfHxiLnN0YXJ0Pj1iLmVuZCl0aHJvdyBFcnJvcignxIxhcyBrb25jZSBtdXPDrSBiw710IHBvemTEm2ppIG5lxb4gxI1hcyB6YcSNw6F0a3UgdiB0w6ltxb5lIGRuaS4nKTsKICAgICAgY29uc3Qgc3RhcnQ9bG9jYWxNcyhiLmRhdGUsYi5zdGFydCsnOjAwJyksZW5kPWxvY2FsTXMoYi5kYXRlLGIuZW5kKyc6MDAnKTsKICAgICAgaWYoc3RhcnQ+",
      "PWVuZCl0aHJvdyBFcnJvcignTmVwbGF0bsO9IGludGVydmFsIHBvcmFkeS4nKTsKICAgICAgaWYoYi50aGVyYXBpc3RJZHMhPT1udWxsJiYoIUFycmF5LmlzQXJyYXkoYi50aGVyYXBpc3RJZHMpfHwhYi50aGVyYXBpc3RJZHMubGVuZ3RofHxiLnRoZXJhcGlzdElkcy5sZW5ndGg+NTAwfHxiLnRoZXJhcGlzdElkcy5zb21lKGlkPT50eXBlb2YgaWQhPT0nc3RyaW5nJ3x8IWlkfHxpZC5sZW5ndGg+MjAwKSkpdGhyb3cgRXJyb3IoJ1Z5YmVydGUgYWxlc3BvxYggamVkbm9obyB0ZXJhcGV1dGEsIG5lYm8gdsWhZWNobnkuJyk7CiAgICAgIHJldHVybntpZDpiLmlkLHRpdGxlOmIudGl0bGUudHJpbSgpLGRhdGU6Yi5kYXRlLHN0YXJ0OmIuc3RhcnQsZW5kOmIuZW5kLHRoZXJhcGlzdElkczpiLnRoZXJhcGlzdElkcz09PW51bGw/bnVsbDpbLi4ubmV3IFNldChiLnRoZXJhcGlzdElkcyldfTsKICAgIH0pOwogIH0KICBsZXQgYWN0aXZlTWVldGluZ0Jsb2Nrcz1bXTsKICBmdW5jdGlvbiBtZWV0aW5nUnVsZXMoYmxvY2tpbmcpe3JldHVybiBBcnJheS5pc0FycmF5KGJsb2NraW5nPy5tZWV0aW5nQmxvY2tzKT9ibG9ja2luZy5tZWV0aW5nQmxvY2tzOmFjdGl2ZU1lZXRpbmdCbG9ja3M7fQogIGZ1bmN0aW9uIG1lZXRpbmdCdXN5KHJlc291cmNlSWQsZnJvbSx0byxibG9ja3M9YWN0aXZlTWVldGluZ0Jsb2Nrcyx1bmtub3duTWF0Y2hlcz1mYWxzZSkgewogICAgaWYoIU51bWJlci5pc0Zpbml0ZShmcm9tKXx8IU51bWJlci5pc0Zpbml0ZSh0byl8fGZyb20+PXRv",
      "KXJldHVybiBbXTsKICAgIGNvbnN0IGZpcnN0PXBhcnRzKGZyb20pLmRhdGUsbGFzdD1wYXJ0cyh0by0xKS5kYXRlOwogICAgcmV0dXJuIGJsb2Nrcy5maWx0ZXIoYj0+Yi5kYXRlPj1maXJzdCYmYi5kYXRlPD1sYXN0JiYoYi50aGVyYXBpc3RJZHM9PT1udWxsfHxiLnRoZXJhcGlzdElkcy5pbmNsdWRlcyhyZXNvdXJjZUlkKXx8dW5rbm93bk1hdGNoZXMmJiFyZXNvdXJjZUlkKSkKICAgICAgLm1hcChiPT4oey4uLmIsZnJvbTpsb2NhbE1zKGIuZGF0ZSxiLnN0YXJ0Kyc6MDAnKSx0bzpsb2NhbE1zKGIuZGF0ZSxiLmVuZCsnOjAwJyl9KSkKICAgICAgLmZpbHRlcihiPT5iLmZyb208dG8mJmIudG8+ZnJvbSkuc29ydCgoYSxiKT0+YS5mcm9tLWIuZnJvbXx8YS50by1iLnRvfHxhLmlkLmxvY2FsZUNvbXBhcmUoYi5pZCkpOwogIH0KICBmdW5jdGlvbiBtZWV0aW5nQ29uZmxpY3QocmVzb3VyY2VJZCxmcm9tLHRvLGJsb2Nrcz1hY3RpdmVNZWV0aW5nQmxvY2tzLHVua25vd25NYXRjaGVzPWZhbHNlKXsKICAgIHJldHVybiBtZWV0aW5nQnVzeShyZXNvdXJjZUlkLGZyb20sdG8sYmxvY2tzLHVua25vd25NYXRjaGVzKVswXXx8bnVsbDsKICB9CiAgZnVuY3Rpb24gbWVldGluZ01lc3NhZ2UoYmxvY2spe3JldHVybiBibG9jay50aXRsZSsnIMK3ICcrYmxvY2suZGF0ZSsnICcrYmxvY2suc3RhcnQrJ+KAkycrYmxvY2suZW5kKycgwrcgJytjYWxlbmRhcldlZWtMYWJlbChbYmxvY2suZGF0ZV0pKycg4oCTIHJlemVydmFjZSBixJtoZW0gcG9yYWR5IGplIHphYmxv",
      "a292w6FuYS4nO30KICAvLyBGWVpJT05fTkFUSVZFX01FRVRJTkdTX1YxOiBsZWFybiBhbiBleHBsaWNpdGx5IHBlcmZvcm1lZCBuYXRpdmUgYmxvY2tpbmctZXZlbnQgY3JlYXRpb24uCiAgY29uc3QgTkFUSVZFX01FRVRJTkdfS0VZPSdmeXppb24tcGx1cy1uYXRpdmUtbWVldGluZy1wcm9maWxlLXYxJzsKICBjb25zdCBuYXRpdmVNZWV0aW5nVGl0bGU9J1BvcmFkYSc7CiAgY29uc3QgbmF0aXZlTWVldGluZ1JvdXRlPXBhdGg9Pi9eXC92MVwvW2EtekEtWjAtOV8vLV17MSwyNTB9XC8/JC8udGVzdChwYXRoKSYmIXBhdGguaW5jbHVkZXMoJy8vJykmJi8oY2FsZW5kYXJ8ZXZlbnRzP3x0aW1lWy1fXT9vZmZ8YWJzZW5jfGF2YWlsYWJ8YmxvY2t8c2NoZWR1bGV8b2ZmaWNlWy1fXT9ob3Vyc3xob2xpZGF5fHZhY2F0aW9ufGxlYXZlKS9pLnRlc3QocGF0aCkmJiEvKHBhdGllbnRzP3xjbGllbnRzP3x2aXNpdHM/fHBheW1lbnRzP3xiaWxsaW5nfGludm9pY2VzP3x1c2Vyc1wvcHJlZmVyZW5jZXMpL2kudGVzdChwYXRoKTsKICBjb25zdCBuYXRpdmVQcm9maWxlU2NvcGU9cmVzb3VyY2VzPT5KU09OLnN0cmluZ2lmeShbLi4ubmV3IFNldCgocmVzb3VyY2VzfHxbXSkubWFwKHI9PnIuaWQpKV0uc29ydCgpKTsKICBjb25zdCBuYXRpdmVLZXlzPXsKICAgIHRpdGxlOm5ldyBTZXQoWyd0aXRsZScsJ25hbWUnLCdzdWJqZWN0Jywnc3VtbWFyeScsJ2V2ZW50X25hbWUnLCdldmVudF90aXRsZScsJ2xhYmVsJywnZGVzY3JpcHRpb24nLCd0ZXh0Jywnbm90ZScsJ25v",
      "dGVzJywnY29tbWVudCcsJ3JlYXNvbicsJ2F2YWlsYWJpbGl0eV9kZXNjcmlwdGlvbiddKSwKICAgIHVzZXI6bmV3IFNldChbJ3VzZXInLCd1c2VyX2lkJywndXNlcl9pZHMnLCd1c2VySWQnLCd1c2VySWRzJywndGhlcmFwaXN0JywndGhlcmFwaXN0X2lkJywndGhlcmFwaXN0X2lkcycsJ3Jlc291cmNlJywncmVzb3VyY2VfaWQnLCdyZXNvdXJjZV9pZHMnLCdyZXNvdXJjZUlkJywncmVzb3VyY2VJZHMnLCdjYWxlbmRhcl91c2VyJywnY2FsZW5kYXJfdXNlcl9pZCcsJ2NhbGVuZGFyX3VzZXJfaWRzJywncGh5c2lvdGhlcmFwaXN0JywncGh5c2lvdGhlcmFwaXN0X2lkJywncGh5c2lvdGhlcmFwaXN0X2lkcycsJ2VtcGxveWVlX2lkJywnZW1wbG95ZWVfaWRzJywnYXNzaWduZWRfdXNlcl9pZCddKSwKICAgIHN0YXJ0Om5ldyBTZXQoWydzdGFydCcsJ3N0YXJ0X2F0Jywnc3RhcnRzX2F0Jywnc3RhcnRfZGF0ZXRpbWUnLCdkYXRldGltZV9zdGFydCcsJ3N0YXJ0X2RhdGVfdGltZScsJ2RhdGVfZnJvbScsJ2Zyb20nLCdmcm9tX2RhdGV0aW1lJywnZGF0ZXRpbWVfZnJvbScsJ3N0YXJ0RGF0ZScsJ3N0YXJ0RGF0ZVRpbWUnLCdkYXRlVGltZVN0YXJ0JywnZnJvbV9kYXRlJywnc3RhcnRfdGltZScsJ3N0YXJ0VGltZScsJ3RpbWVfZnJvbScsJ2Zyb21fdGltZScsJ3N0YXJ0cycsJ3N0YXJ0X2RhdGUnLCdkYXRlX3N0YXJ0J10pLAogICAgZW5kOm5ldyBTZXQoWydlbmQnLCdlbmRfYXQnLCdlbmRzX2F0JywnZW5kX2RhdGV0aW1lJywnZGF0ZXRpbWVfZW5kJywnZW5k",
      "X2RhdGVfdGltZScsJ2RhdGVfdG8nLCd0bycsJ3RvX2RhdGV0aW1lJywnZGF0ZXRpbWVfdG8nLCdlbmREYXRlJywnZW5kRGF0ZVRpbWUnLCdkYXRlVGltZUVuZCcsJ3RvX2RhdGUnLCdlbmRfdGltZScsJ2VuZFRpbWUnLCd0aW1lX3RvJywndG9fdGltZScsJ2VuZHMnLCdlbmRfZGF0ZScsJ2RhdGVfZW5kJ10pLAogICAgZGF0ZTpuZXcgU2V0KFsnZGF0ZScsJ2RheScsJ2V2ZW50X2RhdGUnXSksCiAgICBjb25zdGFudDpuZXcgU2V0KFsndGltZU9mZlR5cGUnLCdleHRyYU9mZmljZUhvdXJzUm9vbUlkJywndHlwZScsJ3R5cGVfaWQnLCdldmVudF90eXBlJywnZXZlbnRfdHlwZV9pZCcsJ3R5cGVJZCcsJ2V2ZW50VHlwZScsJ2V2ZW50VHlwZUlkJywnY2FsZW5kYXJfZXZlbnRfdHlwZScsJ2NhbGVuZGFyX2V2ZW50X3R5cGVfaWQnLCdraW5kJywnY2F0ZWdvcnknLCdjYXRlZ29yeV9pZCcsJ2NvbG9yJywnY29sb3VyJywnYmFja2dyb3VuZF9jb2xvcicsJ3RleHRfY29sb3InLCdkaXNwbGF5JywnYmxvY2tpbmcnLCdpc19ibG9ja2luZycsJ2lzX2F2YWlsYWJsZScsJ2lzX2Z1bGxfZGF5JywnYWxsX2RheScsJ2FsbERheScsJ2Z1bGxfZGF5JywnaXNfYWxsX2RheScsJ3dob2xlX2RheScsJ2lzX3dob2xlX2RheScsJ2lzV2hvbGVEYXknLCd3aG9sZURheScsJ2lzQWxsRGF5JywnZnVsbERheScsJ2lzX3JlY3VycmluZycsJ3JlcGVhdCcsJ3JlY3VycmluZycsJ3JlY3VycmVuY2UnLCdyZWN1cnJlbmNlX3NldHRpbmdzJywnbm90ZScsJ25vdGVzJywnZGVzY3JpcHRp",
      "b24nLCdjb21tZW50JywncGF0aWVudCcsJ3BhdGllbnRfaWQnLCdjbGllbnQnLCdjbGllbnRfaWQnLCd2aXNpdCcsJ3Zpc2l0X2lkJywnc2VydmljZScsJ3NlcnZpY2VfaWQnLCdyb29tJywncm9vbV9pZCcsJ2xvY2F0aW9uJywnbG9jYXRpb25faWQnLCdicmFuY2gnLCdicmFuY2hfaWQnLCdvcmdhbml6YXRpb24nLCdvcmdhbml6YXRpb25faWQnLCdjbGluaWMnLCdjbGluaWNfaWQnLCd3b3JrcGxhY2UnLCd3b3JrcGxhY2VfaWQnLCd0aW1lem9uZScsJ3RpbWVfem9uZScsJ2R1cmF0aW9uJywnZHVyYXRpb25fbWludXRlcycsJ2xlbmd0aCddKSwKICB9OwogIGZ1bmN0aW9uIG5hdGl2ZU1lZXRpbmdNb21lbnQoYmxvY2ssa2V5KXtyZXR1cm4gbG9jYWxNcyhibG9jay5kYXRlLGJsb2NrW2tleV0rJzowMCcpO30KICBmdW5jdGlvbiBuYXRpdmVNZWV0aW5nTm9uYmxvY2tpbmdUeXBlKHR5cGUpe3JldHVybiAvKHZpc2l0fGFwcG9pbnRtZW50fHBhdGllbnR8ZXh0cmFvZmZpY2Vob3Vyc3x3b3JraW5naG91cnN8b3ZlcnRpbWV8cHJlc2Nhc3xpcnJlZ3VsYXJ3b3JraW5nKS9pLnRlc3QoU3RyaW5nKHR5cGV8fCcnKS5yZXBsYWNlKC9bXmEtekEtWjAtOV0vZywnJykpO30KICAvLyBUaGUgdGltZS1vZmYgZm9ybSBjYW4gY2FycnkgYW4gZXh0cmEtaG91cnMgcm9vbSB2YWx1ZSBldmVuIHdoZW4gc2F2aW5nIG9yZGluYXJ5IGxlYXZlLgogIC8vIE5ldmVyIHJldXNlIGEgcmVhbCByb29tIGlkZW50aWZpZXI7IHJldGFpbiBvbmx5IGV4cGxpY2l0IG5vLXJvb20gc2Vu",
      "dGluZWxzLgogIGZ1bmN0aW9uIG5hdGl2ZU1lZXRpbmdSb29tS2luZCh2YWx1ZSl7CiAgICBpZih2YWx1ZT09PW51bGx8fHZhbHVlPT09JycpcmV0dXJuICdlbXB0eSc7CiAgICBpZih0eXBlb2YgdmFsdWU9PT0nc3RyaW5nJyYmL14oPzowfC0xfG51bGx8dW5kZWZpbmVkfG5vbmV8bmlsfGVtcHR5fG5vW18tXT9yb29tfG5vW18tXT9yb29tW18tXT9zZWxlY3RlZHxub3RbXy1dP3NlbGVjdGVkfDAwMDAwMDAwLTAwMDAtMDAwMC0wMDAwLTAwMDAwMDAwMDAwMCkkL2kudGVzdCh2YWx1ZSkpcmV0dXJuICdzZW50aW5lbCc7CiAgICBpZih0eXBlb2YgdmFsdWU9PT0nc3RyaW5nJyYmdmFsdWUubGVuZ3RoPD0yMDAmJi9eW2EtekEtWjAtOV97fS1dKyQvLnRlc3QodmFsdWUpKXJldHVybiAnbm9uZW1wdHktaWQnOwogICAgcmV0dXJuICd1bnN1cHBvcnRlZCc7CiAgfQogIGZ1bmN0aW9uIG5hdGl2ZU1lZXRpbmdWZXJpZmllZExlYXZlVHlwZSh0eXBlKXsKICAgIGNvbnN0IHQ9U3RyaW5nKHR5cGV8fCcnKS5yZXBsYWNlKC9bXmEtekEtWjAtOV0vZywnJykudG9Mb3dlckNhc2UoKTsKICAgIHJldHVybiAhbmF0aXZlTWVldGluZ05vbmJsb2NraW5nVHlwZSh0KSYmL14oPzp0aW1lb2ZmKD86ZXZlbnQpP3x1c2VydGltZW9mZnx2YWNhdGlvbig/OmV2ZW50KT98YWJzZW5jZSg/OmV2ZW50KT98bGVhdmUoPzpldmVudCk/fGhvbGlkYXkoPzpldmVudCk/fHVuYXZhaWxhYmlsaXR5fHVuYXZhaWxhYmxlfG91dG9mb2ZmaWNlfGRheW9mZnx2b2xub3xkb3ZvbGVuYSkkLy50",
      "ZXN0KHQpOwogIH0KICBmdW5jdGlvbiBuYXRpdmVNZWV0aW5nRGF0ZVNpZGUoa2V5LHZhbHVlLGJsb2NrKXsKICAgIGlmKG5hdGl2ZUtleXMuc3RhcnQuaGFzKGtleSkpcmV0dXJuICdzdGFydCc7CiAgICBpZihuYXRpdmVLZXlzLmVuZC5oYXMoa2V5KSlyZXR1cm4gJ2VuZCc7CiAgICAvLyBGeXppb24gdGltZS1vZmYgdXNlcyBkYXRlIGFzIHRoZSBjb21wbGV0ZSBzdGFydCB0aW1lc3RhbXAsIG5vdCBqdXN0IGEgZGF5LgogICAgcmV0dXJuIGtleT09PSdkYXRlJyYmdmFsdWUhPT1ibG9jay5kYXRlPydzdGFydCc6bnVsbDsKICB9CiAgZnVuY3Rpb24gbmF0aXZlTWVldGluZ1RpbWVUYWcodmFsdWUsYmxvY2ssc2lkZSl7CiAgICBjb25zdCBtcz1uYXRpdmVNZWV0aW5nTW9tZW50KGJsb2NrLHNpZGUpLGRheT1ibG9jay5kYXRlLGhtPWJsb2NrW3NpZGVdLGhtcz1obSsnOjAwJzsKICAgIGlmKHR5cGVvZiB2YWx1ZT09PSdzdHJpbmcnKXsKICAgICAgY29uc3QgbG9jYWw9L14oXGR7NH0tXGR7Mn0tXGR7Mn0pKFtUIF0pKFxkezJ9OlxkezJ9KSg/OjooXGR7Mn0pKFwuKDB7MSw2fSkpPyk/JC8uZXhlYyh2YWx1ZSk7CiAgICAgIGlmKGxvY2FsJiYoIWxvY2FsWzRdfHxsb2NhbFs0XT09PScwMCcpKXsKICAgICAgICBjb25zdCB1dGM9bmV3IERhdGUobXMpLnRvSVNPU3RyaW5nKCk7CiAgICAgICAgY29uc3QgaXNMb2NhbD1sb2NhbFsxXT09PWRheSYmbG9jYWxbM109PT1obTsKICAgICAgICBjb25zdCBpc1VUQz1sb2NhbFsxXT09PXV0Yy5zbGljZSgwLDEwKSYm",
      "bG9jYWxbM109PT11dGMuc2xpY2UoMTEsMTYpOwogICAgICAgIGlmKGlzTG9jYWx8fGlzVVRDKXsKICAgICAgICAgIGNvbnN0IHN0eWxlPShpc0xvY2FsPydsb2NhbCc6J3V0YycpKyhsb2NhbFsyXT09PSdUJz8nVCc6J1NwYWNlJyk7CiAgICAgICAgICByZXR1cm4gc2lkZSsnLScrc3R5bGUrKCFsb2NhbFs0XT8nSG0nOmxvY2FsWzZdPydNcycrbG9jYWxbNl0ubGVuZ3RoOicnKTsKICAgICAgICB9CiAgICAgIH0KICAgICAgLy8gQW4gZXhwbGljaXQgem9uZSBpcyB2ZXJpZmllZCBhZ2FpbnN0IHRoZSBhY3R1YWwgY2FsZW5kYXIgaW5zdGFudC4KICAgICAgY29uc3Qgem9uZWQ9L15cZHs0fS1cZHsyfS1cZHsyfVtUIF1cZHsyfTpcZHsyfSg/OjpcZHsyfSg/OlwuXGQrKT8pPyg/Olp8WystXVxkezJ9OlxkezJ9KSQvLnRlc3QodmFsdWUpOwogICAgICBpZih6b25lZCl7dHJ5e2lmKGluc3RhbnQodmFsdWUucmVwbGFjZSgnICcsJ1QnKSk9PT1tcylyZXR1cm4gc2lkZSsnLWlzbyc7fWNhdGNoKF8pe319CiAgICAgIGlmKHZhbHVlPT09aG18fHZhbHVlPT09aG1zKXJldHVybiBzaWRlKyh2YWx1ZS5sZW5ndGg9PT01PyctaG0nOictaG1zJyk7CiAgICAgIGlmKHZhbHVlPT09ZGF5KXJldHVybiBzaWRlKyctZGF0ZSc7CiAgICB9CiAgICBpZih2YWx1ZT09PW1zKXJldHVybiBzaWRlKyctbWlsbGlzZWNvbmRzJzsKICAgIGlmKHZhbHVlPT09bXMvMTAwMClyZXR1cm4gc2lkZSsnLXNlY29uZHMnOwogICAgcmV0dXJuIG51bGw7CiAgfQogIGZ1bmN0aW9uIG5hdGl2",
      "ZU1lZXRpbmdFdmVudE1hdGNoZXMoZXZlbnQsYmxvY2ssaWQsZXZlbnRUeXBlPW51bGwpewogICAgaWYoIWV2ZW50KXJldHVybiBmYWxzZTsKICAgIGNvbnN0IGV4dD1ldmVudC5leHRlbmRlZFByb3BzfHx7fTsKICAgIGNvbnN0IGRlc2NyaXB0aW9uPVtldmVudC50aXRsZSxldmVudC5kZXNjcmlwdGlvbixldmVudC5ub3RlLGV2ZW50LmNvbW1lbnQsZXZlbnQucmVhc29uLGV4dC50aXRsZSxleHQubmFtZSxleHQuZGVzY3JpcHRpb24sZXh0Lm5vdGUsZXh0Lm5vdGVzLGV4dC5jb21tZW50LGV4dC5yZWFzb24sZXh0LnRleHQsZXh0LmF2YWlsYWJpbGl0eV9kZXNjcmlwdGlvbl07CiAgICBpZighZGVzY3JpcHRpb24uc29tZSh2PT50eXBlb2Ygdj09PSdzdHJpbmcnJiZub3JtYWxpemUodik9PT0ncG9yYWRhJykpcmV0dXJuIGZhbHNlOwogICAgY29uc3QgdHlwZT1leHQuZXZlbnRfdHlwZTsKICAgIGlmKHR5cGVvZiB0eXBlIT09J3N0cmluZyd8fCF0eXBlfHxuYXRpdmVNZWV0aW5nTm9uYmxvY2tpbmdUeXBlKHR5cGUpfHxldmVudFR5cGUmJnR5cGUhPT1ldmVudFR5cGUpcmV0dXJuIGZhbHNlOwogICAgY29uc3QgaWRzPUFycmF5LmlzQXJyYXkoZXZlbnQucmVzb3VyY2VJZHMpP2V2ZW50LnJlc291cmNlSWRzOltldmVudC5yZXNvdXJjZUlkfHxleHQudXNlcl9pZF07CiAgICBpZighaWRzLnNvbWUodmFsdWU9PnZhbHVlIT1udWxsJiZTdHJpbmcodmFsdWUpPT09U3RyaW5nKGlkKSkpcmV0dXJuIGZhbHNlOwogICAgdHJ5e3JldHVybiBpbnN0YW50KGV2ZW50",
      "LnN0YXJ0KT09PW5hdGl2ZU1lZXRpbmdNb21lbnQoYmxvY2ssJ3N0YXJ0JykmJmluc3RhbnQoZXZlbnQuZW5kKT09PW5hdGl2ZU1lZXRpbmdNb21lbnQoYmxvY2ssJ2VuZCcpO31jYXRjaChfKXtyZXR1cm4gZmFsc2U7fQogIH0KICBmdW5jdGlvbiBsZWFybk5hdGl2ZU1lZXRpbmdQcm9maWxlKHVybCxwYXlsb2FkLGJsb2NrLGlkLHJlc291cmNlcyxldmVudFR5cGUpewogICAgY29uc3QgdT1uZXcgVVJMKHVybCk7aWYodS5vcmlnaW4hPT0naHR0cHM6Ly9hcGkuZnl6aW9uLmN6J3x8dS5zZWFyY2h8fHUuaGFzaHx8IW5hdGl2ZU1lZXRpbmdSb3V0ZSh1LnBhdGhuYW1lKSl0aHJvdyBFcnJvcignTmVwb2Rwb3JvdmFuw70gdHlwIHBvxb5hZGF2a3UgdWTDoWxvc3RpLicpOwogICAgaWYoIXJlc291cmNlcy5zb21lKHI9PnIuaWQ9PT1pZCl8fHR5cGVvZiBldmVudFR5cGUhPT0nc3RyaW5nJ3x8IWV2ZW50VHlwZXx8bmF0aXZlTWVldGluZ05vbmJsb2NraW5nVHlwZShldmVudFR5cGUpKXRocm93IEVycm9yKCdOYXRpdm7DrSBibG9rdWrDrWPDrSB1ZMOhbG9zdCBuZWJ5bGEgb3bEm8WZZW5hLicpOwogICAgaWYoIXBheWxvYWR8fE9iamVjdC5nZXRQcm90b3R5cGVPZihwYXlsb2FkKSE9PU9iamVjdC5wcm90b3R5cGV8fE9iamVjdC5rZXlzKHBheWxvYWQpLmxlbmd0aD40NSl0aHJvdyBFcnJvcignTmVwb2Rwb3JvdmFuw6Egc3RydWt0dXJhIG5hdGl2bsOtIHVkw6Fsb3N0aS4nKTsKICAgIGxldCB3cmFwcGVyPW51bGw7CiAgICBjb25zdCBrZXlzPU9iamVjdC5r",
      "ZXlzKHBheWxvYWQpOwogICAgaWYoa2V5cy5sZW5ndGg9PT0xJiZbJ2RhdGEnLCdldmVudCcsJ2NhbGVuZGFyX2V2ZW50JywnYXZhaWxhYmlsaXR5JywndGltZV9vZmYnLCd0aW1lT2ZmJ10uaW5jbHVkZXMoa2V5c1swXSkmJnBheWxvYWRba2V5c1swXV0mJk9iamVjdC5nZXRQcm90b3R5cGVPZihwYXlsb2FkW2tleXNbMF1dKT09PU9iamVjdC5wcm90b3R5cGUpe3dyYXBwZXI9a2V5c1swXTtwYXlsb2FkPXBheWxvYWRbd3JhcHBlcl07aWYoT2JqZWN0LmtleXMocGF5bG9hZCkubGVuZ3RoPjQ1KXRocm93IEVycm9yKCdQxZnDrWxpxaEgbW5vaG8gcG9sw60gdWTDoWxvc3RpLicpO30KICAgIGNvbnN0IGZpZWxkcz17fSxzZWVuPW5ldyBTZXQoKTtsZXQgdXNlckluUGF0aD1mYWxzZTsKICAgIGNvbnN0IHBhcnRzUGF0aD11LnBhdGhuYW1lLnNwbGl0KCcvJyk7CiAgICBjb25zdCBwYXRoU2xvdHM9cGFydHNQYXRoLm1hcChwPT57aWYocD09PWlkKXtpZih1c2VySW5QYXRoKXRocm93IEVycm9yKCdJRCB0ZXJhcGV1dGEgamUgdiBjZXN0xJsgbmVqZWRub3puYcSNbsOpLicpO3VzZXJJblBhdGg9dHJ1ZTtyZXR1cm4gJ3t0aGVyYXBpc3R9Jzt9CiAgICAgIGlmKC9eXGQrJC8udGVzdChwKXx8L15bMC05YS1mXXs4fS1bMC05YS1mLV17Mjd9JC9pLnRlc3QocCl8fC9eWzAtOWEtZl17MTYsfSQvaS50ZXN0KHApfHxwLmxlbmd0aD40OHx8L1xkLy50ZXN0KHApJiZwIT09J3YxJyYmIS9eW2Etel0rLXZcZCskL2kudGVzdChwKSl0aHJvdyBFcnJvcignTmVvdsSbxZll",
      "bsO9IGlkZW50aWZpa8OhdG9yIHYgY2VzdMSbLicpO3JldHVybiBwO30pOwogICAgZm9yKGNvbnN0IFtrZXksdmFsdWVdIG9mIE9iamVjdC5lbnRyaWVzKHBheWxvYWQpKXsKICAgICAgbGV0IHRhZz1udWxsOwogICAgICBpZihuYXRpdmVLZXlzLnRpdGxlLmhhcyhrZXkpJiZ0eXBlb2YgdmFsdWU9PT0nc3RyaW5nJyYmbm9ybWFsaXplKHZhbHVlKT09PSdwb3JhZGEnKXRhZz0ndGl0bGUnOwogICAgICBlbHNlIGlmKG5hdGl2ZUtleXMudXNlci5oYXMoa2V5KSYmKHZhbHVlPT09aWR8fHR5cGVvZiB2YWx1ZT09PSdudW1iZXInJiZTdHJpbmcodmFsdWUpPT09aWQpKXRhZz10eXBlb2YgdmFsdWU9PT0nbnVtYmVyJz8ndXNlci1udW1iZXInOid1c2VyJzsKICAgICAgZWxzZSBpZihuYXRpdmVLZXlzLnVzZXIuaGFzKGtleSkmJkFycmF5LmlzQXJyYXkodmFsdWUpJiZ2YWx1ZS5sZW5ndGg9PT0xJiZTdHJpbmcodmFsdWVbMF0pPT09aWQmJlsnbnVtYmVyJywnc3RyaW5nJ10uaW5jbHVkZXModHlwZW9mIHZhbHVlWzBdKSl0YWc9dHlwZW9mIHZhbHVlWzBdPT09J251bWJlcic/J3VzZXItYXJyYXktbnVtYmVyJzondXNlci1hcnJheSc7CiAgICAgIGVsc2UgaWYobmF0aXZlTWVldGluZ0RhdGVTaWRlKGtleSx2YWx1ZSxibG9jaykpdGFnPW5hdGl2ZU1lZXRpbmdUaW1lVGFnKHZhbHVlLGJsb2NrLG5hdGl2ZU1lZXRpbmdEYXRlU2lkZShrZXksdmFsdWUsYmxvY2spKTsKICAgICAgZWxzZSBpZihuYXRpdmVLZXlzLmRhdGUuaGFzKGtleSkmJnZhbHVlPT09YmxvY2su",
      "ZGF0ZSl0YWc9J2RhdGUnOwogICAgICBpZih0YWcpe2ZpZWxkc1trZXldPXt0YWd9O3NlZW4uYWRkKHRhZyk7Y29udGludWU7fQogICAgICBpZigvXig/OmlzX2Z1bGxfZGF5fGFsbF9kYXl8YWxsRGF5fGZ1bGxfZGF5fGlzX2FsbF9kYXl8d2hvbGVfZGF5fGlzX3dob2xlX2RheXxpc1dob2xlRGF5fHdob2xlRGF5fGlzQWxsRGF5fGZ1bGxEYXkpJC8udGVzdChrZXkpJiZ2YWx1ZT09PXRydWUpdGhyb3cgRXJyb3IoJ0plIHphxaFrcnRudXTDvSBDZWzDvSBkZW4uIFBybyBuYXXEjWVuw60gdnl0dm/FmXRlIG5vdsOpIMSNYXNvdmFuw6kgVm9sbm8gYSBDZWzDvSBkZW4gdnlwbsSbdGUuJyk7CiAgICAgIGlmKG5hdGl2ZUtleXMudGl0bGUuaGFzKGtleSkmJnR5cGVvZiB2YWx1ZT09PSdzdHJpbmcnJiZbJ3ZvbG5vJywndm9sbm8gKGRvdm9sZW5hKScsJ2Rvdm9sZW5hJywndGltZSBvZmYnLCd0aW1lX29mZicsJ2Fic2VuY2UnLCd1bmF2YWlsYWJpbGl0eSddLmluY2x1ZGVzKG5vcm1hbGl6ZSh2YWx1ZSkpKXtmaWVsZHNba2V5XT17dGFnOiduYXRpdmUtbGFiZWwnLHZhbHVlfTtjb250aW51ZTt9CiAgICAgIGlmKG5hdGl2ZUtleXMudXNlci5oYXMoa2V5KSl0aHJvdyBFcnJvcignSUQgdGVyYXBldXRhIHZlIHZ6b3JrdSBuZW9kcG92w61kw6EgamVkaW7DqW11IHZ5YnJhbsOpbXUgdGVyYXBldXRvdmk6ICcra2V5KycuJyk7CiAgICAgIGlmKG5hdGl2ZU1lZXRpbmdEYXRlU2lkZShrZXksdmFsdWUsYmxvY2spfHxuYXRpdmVLZXlzLmRhdGUuaGFzKGtleSkpdGhy",
      "b3cgRXJyb3IoJ0RhdHVtIG5lYm8gxI1hcyBuYXRpdm7DrSB1ZMOhbG9zdGkgbmVvZHBvdsOtZMOhIHphZGFuw6ltdSB2em9ya3U6ICcra2V5KycuJyk7CiAgICAgIGlmKCFuYXRpdmVLZXlzLmNvbnN0YW50LmhhcyhrZXkpKXRocm93IEVycm9yKCdOZXpuw6Ftw6kgcG9sZSBuYXRpdm7DrSB1ZMOhbG9zdGk6ICcra2V5KycuJyk7CiAgICAgIGlmKGtleT09PSd0aW1lT2ZmVHlwZScpewogICAgICAgIC8vIEtlZXAgb25seSB0aGUgZW51bSBmcm9tIHRoZSBzdWNjZXNzZnVsLCByZWFkLWJhY2sgdmVyaWZpZWQgYmxvY2tpbmcgZm9ybS4KICAgICAgICBpZih0eXBlb2YgdmFsdWUhPT0nc3RyaW5nJ3x8IXZhbHVlfHx2YWx1ZS5sZW5ndGg+NjB8fCEvXlthLXpBLVowLTlfLV0rJC8udGVzdCh2YWx1ZSl8fC8oZXh0cmF8d29ya2luZ3x3b3JraG91cnN8b2ZmaWNlaG91cnN8b3ZlcnRpbWV8YXZhaWxhYmxlKS9pLnRlc3QodmFsdWUpJiYhL151bmF2YWlsYWJsZSQvaS50ZXN0KHZhbHVlKSl0aHJvdyBFcnJvcignTmVvdsSbxZllbsO9IGJsb2t1asOtY8OtIHR5cCB0aW1lT2ZmVHlwZS4nKTsKICAgICAgICBpZigvKGV4dHJhb2ZmaWNlaG91cnN8d29ya2luZ2hvdXJzfG92ZXJ0aW1lKS9pLnRlc3QoZXZlbnRUeXBlKSl0aHJvdyBFcnJvcignVHlwIHVkw6Fsb3N0aSBuZW7DrSBWb2xuby4nKTsKICAgICAgICBmaWVsZHNba2V5XT17dGFnOidjb25zdGFudCcsdmFsdWV9O2NvbnRpbnVlOwogICAgICB9CiAgICAgIGlmKGtleT09PSdleHRyYU9mZmljZUhvdXJzUm9v",
      "bUlkJyl7CiAgICAgICAgY29uc3Qga2luZD1uYXRpdmVNZWV0aW5nUm9vbUtpbmQodmFsdWUpOwogICAgICAgIGlmKGtpbmQ9PT0nZW1wdHknKXtmaWVsZHNba2V5XT17dGFnOidjb25zdGFudCcsdmFsdWV9O2NvbnRpbnVlO30KICAgICAgICAvLyBUaGlzIHNwZWNpYWwgY2FzZSBpcyByZXN0cmljdGVkIHRvIHRoZSB2ZXJpZmllZCB0aW1lLW9mZiBmb3JtIHdpdGggZXhwbGljaXQgdGhlcmFwaXN0CiAgICAgICAgLy8gYXJyYXkuIEluIHVucmVsYXRlZCBzY2hlbWFzLCBhIG5vbmVtcHR5IHJvb20gZmllbGQgaXMgc3RpbGwgcmVqZWN0ZWQuCiAgICAgICAgaWYoIS9cL3RpbWVbLV9dP29mZig/OlwvfCQpL2kudGVzdCh1LnBhdGhuYW1lKXx8IW5hdGl2ZU1lZXRpbmdWZXJpZmllZExlYXZlVHlwZShldmVudFR5cGUpfHwKICAgICAgICAgICAhT2JqZWN0Lmhhc093bihwYXlsb2FkLCd0aW1lT2ZmVHlwZScpfHwhQXJyYXkuaXNBcnJheShwYXlsb2FkLnVzZXJJZHMpfHxwYXlsb2FkLnVzZXJJZHMubGVuZ3RoIT09MXx8CiAgICAgICAgICAgU3RyaW5nKHBheWxvYWQudXNlcklkc1swXSkhPT1pZHx8a2luZD09PSd1bnN1cHBvcnRlZCcpdGhyb3cgRXJyb3IoJ05lb3bEm8WZZW7DoSB2YXpiYSBuYSBtw61zdG5vc3QgKGV4dHJhT2ZmaWNlSG91cnNSb29tSWQpLiBQb3XFvmlqdGUgYsSbxb5uw6kgVm9sbm8gYmV6IG3DrXN0bm9zdGkuJyk7CiAgICAgICAgLy8gS25vd24gZW1wdHkvbm8tcm9vbSBwbGFjZWhvbGRlcnMgYXJlIGtlcHQgYnl0ZS1mb3ItYnl0ZTsg",
      "YW4gYWN0dWFsIHJvb20gSUQgaXMKICAgICAgICAvLyByZXBsYWNlZCBieSB0aGUgZW1wdHkgc3RyaW5nIHJhdGhlciB0aGFuIHNhdmVkIG9yIHRyYW5zZmVycmVkIHRvIGFub3RoZXIgdGhlcmFwaXN0LgogICAgICAgIGZpZWxkc1trZXldPXt0YWc6J2NvbnN0YW50Jyx2YWx1ZTpraW5kPT09J3NlbnRpbmVsJz92YWx1ZTonJ307Y29udGludWU7CiAgICAgIH0KICAgICAgLy8gQSBmaXhlZCBuYXRpdmUgYXZhaWxhYmlsaXR5IGxhYmVsIGNhbiBjb2V4aXN0IHdpdGggdGhlIGV4YWN0IFBvcmFkYSBkZXNjcmlwdGlvbi4KICAgICAgLy8gQWxsIG90aGVyIG5vdGVzLCBwYXRpZW50LCB2aXNpdCwgbG9jYXRpb24gYW5kIGJyYW5jaCBJRHMgbWF5IG5ldmVyIGJlIGNvcGllZC4KICAgICAgaWYoL14oPzp0eXBlfHR5cGVfaWR8ZXZlbnRfdHlwZXxldmVudF90eXBlX2lkfHR5cGVJZHxldmVudFR5cGV8ZXZlbnRUeXBlSWR8Y2FsZW5kYXJfZXZlbnRfdHlwZXxjYWxlbmRhcl9ldmVudF90eXBlX2lkfGtpbmR8Y2F0ZWdvcnl8Y2F0ZWdvcnlfaWR8Y29sb3J8Y29sb3VyfGJhY2tncm91bmRfY29sb3J8dGV4dF9jb2xvcnxkaXNwbGF5fHRpbWV6b25lfHRpbWVfem9uZSkkLy50ZXN0KGtleSkpewogICAgICAgIGlmKHR5cGVvZiB2YWx1ZT09PSdzdHJpbmcnJiZ2YWx1ZS5sZW5ndGg8PTgwJiYvXltccHtMfVxwe059IF8jLV0rJC91LnRlc3QodmFsdWUpfHx2YWx1ZT09PW51bGx8fHR5cGVvZiB2YWx1ZT09PSdudW1iZXInJiZOdW1iZXIuaXNTYWZlSW50ZWdlcih2YWx1",
      "ZSkpZmllbGRzW2tleV09e3RhZzonY29uc3RhbnQnLHZhbHVlfTsKICAgICAgICBlbHNlIHRocm93IEVycm9yKCdOZW92xJvFmWVuw6EgaG9kbm90YSBwb2xlICcra2V5KycuJyk7CiAgICAgIH1lbHNlIGlmKC9eKGR1cmF0aW9ufGR1cmF0aW9uX21pbnV0ZXN8bGVuZ3RoKSQvLnRlc3Qoa2V5KSl7CiAgICAgICAgY29uc3QgbWludXRlcz0obmF0aXZlTWVldGluZ01vbWVudChibG9jaywnZW5kJyktbmF0aXZlTWVldGluZ01vbWVudChibG9jaywnc3RhcnQnKSkvTUlOOwogICAgICAgIGlmKHZhbHVlPT09bWludXRlc3x8dmFsdWU9PT1TdHJpbmcobWludXRlcykpZmllbGRzW2tleV09e3RhZzp0eXBlb2YgdmFsdWU9PT0nbnVtYmVyJz8nZHVyYXRpb24nOidkdXJhdGlvbi1zdHJpbmcnfTsKICAgICAgICBlbHNlIHRocm93IEVycm9yKCdOZW92xJvFmWVuw6EgamVkbm90a2EgZMOpbGt5LicpOwogICAgICB9ZWxzZSBpZigvXihibG9ja2luZ3xpc19ibG9ja2luZykkLy50ZXN0KGtleSkpewogICAgICAgIGlmKHZhbHVlIT09dHJ1ZSl0aHJvdyBFcnJvcignVWTDoWxvc3QgdiBuYXRpdm7DrW0gcG/FvmFkYXZrdSBuZW7DrSBibG9rdWrDrWPDrS4nKTtmaWVsZHNba2V5XT17dGFnOidjb25zdGFudCcsdmFsdWV9OwogICAgICB9ZWxzZSBpZih2YWx1ZT09PW51bGx8fHZhbHVlPT09Jyd8fHZhbHVlPT09ZmFsc2V8fEFycmF5LmlzQXJyYXkodmFsdWUpJiZ2YWx1ZS5sZW5ndGg9PT0wfHx2YWx1ZSYmT2JqZWN0LmdldFByb3RvdHlwZU9mKHZhbHVlKT09PU9iamVj",
      "dC5wcm90b3R5cGUmJk9iamVjdC5rZXlzKHZhbHVlKS5sZW5ndGg9PT0wKWZpZWxkc1trZXldPXt0YWc6J2NvbnN0YW50Jyx2YWx1ZX07CiAgICAgIGVsc2UgdGhyb3cgRXJyb3IoJ05hdGl2bsOtIHVkw6Fsb3N0IG9ic2FodWplIGRhbMWhw60gaG9kbm90dSB2IHBvbGkgJytrZXkrJy4gWmFsb8W+dGUgamVkbm9kdWNob3UgamVkbm9yw6F6b3ZvdSBibG9rYWNpIGJleiBrbGllbnRhLCBtw61zdG5vc3RpIGEgZGFsxaHDrWNoIHZhemViLicpOwogICAgfQogICAgY29uc3QgaGFzU3RhcnQ9Wy4uLnNlZW5dLnNvbWUodGFnPT4vXnN0YXJ0LSg/Omlzb3woPzpsb2NhbHx1dGMpKD86VHxTcGFjZSkoPzpIbXxNc1sxLTZdKT98bWlsbGlzZWNvbmRzfHNlY29uZHMpJC8udGVzdCh0YWcpKXx8KHNlZW4uaGFzKCdzdGFydC1obScpfHxzZWVuLmhhcygnc3RhcnQtaG1zJykpJiYoc2Vlbi5oYXMoJ2RhdGUnKXx8c2Vlbi5oYXMoJ3N0YXJ0LWRhdGUnKSk7CiAgICBjb25zdCBoYXNFbmQ9Wy4uLnNlZW5dLnNvbWUodGFnPT4vXmVuZC0oPzppc298KD86bG9jYWx8dXRjKSg/OlR8U3BhY2UpKD86SG18TXNbMS02XSk/fG1pbGxpc2Vjb25kc3xzZWNvbmRzKSQvLnRlc3QodGFnKSl8fChzZWVuLmhhcygnZW5kLWhtJyl8fHNlZW4uaGFzKCdlbmQtaG1zJykpJiYoc2Vlbi5oYXMoJ2RhdGUnKXx8c2Vlbi5oYXMoJ2VuZC1kYXRlJyl8fHNlZW4uaGFzKCdzdGFydC1kYXRlJykpOwogICAgaWYoIXNlZW4uaGFzKCd0aXRsZScpfHwhaGFzU3RhcnR8fCFoYXNFbmR8fCF1c2VySW5Q",
      "YXRoJiYhWy4uLnNlZW5dLnNvbWUoeD0+eC5zdGFydHNXaXRoKCd1c2VyJykpKXRocm93IEVycm9yKCdOw6F6ZXYsIHRlcmFwZXV0IG5lYm8gemHEjcOhdGVrIGEga29uZWMgbmVieWx5IHYgcG/FvmFkYXZrdSBqZWRub3puYcSNbsSbIHJvenBvem7DoW55LicpOwogICAgcmV0dXJuIHtzY2hlbWE6MSxwYXRoOnBhdGhTbG90cy5qb2luKCcvJyksZmllbGRzLHdyYXBwZXIsc2NvcGU6bmF0aXZlUHJvZmlsZVNjb3BlKHJlc291cmNlcyksZXZlbnRUeXBlfTsKICB9CiAgZnVuY3Rpb24gbmF0aXZlTWVldGluZ1JlcXVlc3QocHJvZmlsZSxibG9jayxpZCxyZXNvdXJjZXMpewogICAgaWYoIXByb2ZpbGV8fHByb2ZpbGUuc2NoZW1hIT09MXx8cHJvZmlsZS5zY29wZSE9PW5hdGl2ZVByb2ZpbGVTY29wZShyZXNvdXJjZXMpfHwhcmVzb3VyY2VzLnNvbWUocj0+ci5pZD09PWlkKSl0aHJvdyBFcnJvcignWm3Em25pbCBzZSBzZXpuYW0gdGVyYXBldXTFry4gTmF1xI10ZSB6w6FwaXMgcHJvIHR1dG8gcG9ib8SNa3Ugem5vdnUuJyk7CiAgICBpZighL15bYS16QS1aMC05Xy1dezEsMjAwfSQvLnRlc3QoaWQpKXRocm93IEVycm9yKCdOZXBvZHBvcm92YW7DqSBJRCB0ZXJhcGV1dGEuJyk7CiAgICBjb25zdCBwYXRoPVN0cmluZyhwcm9maWxlLnBhdGgpLnJlcGxhY2UoJ3t0aGVyYXBpc3R9JyxpZCk7CiAgICBpZighbmF0aXZlTWVldGluZ1JvdXRlKHBhdGgpfHxTdHJpbmcocHJvZmlsZS5wYXRoKS5zcGxpdCgne3RoZXJhcGlzdH0nKS5sZW5ndGg+Mil0aHJvdyBFcnJv",
      "cignTmVwbGF0bsOhIGNlc3RhIHVkw6Fsb3N0aS4nKTsKICAgIGlmKCFwcm9maWxlLmZpZWxkc3x8T2JqZWN0LmtleXMocHJvZmlsZS5maWVsZHMpLmxlbmd0aD40NSl0aHJvdyBFcnJvcignTmVwbGF0bsO9IHByb2ZpbCB1ZMOhbG9zdGkuJyk7CiAgICBjb25zdCBwYXlsb2FkPXt9O2NvbnN0IG51bWJlcklkPSgpPT57Y29uc3Qgbj1OdW1iZXIoaWQpO2lmKCFOdW1iZXIuaXNTYWZlSW50ZWdlcihuKXx8U3RyaW5nKG4pIT09aWQpdGhyb3cgRXJyb3IoJ0lEIHRlcmFwZXV0YSBuZW9kcG92w61kw6EgbmF1xI1lbsOpbXUgZm9ybcOhdHUuJyk7cmV0dXJuIG47fTsKICAgIGNvbnN0IGR1cmF0aW9uPShuYXRpdmVNZWV0aW5nTW9tZW50KGJsb2NrLCdlbmQnKS1uYXRpdmVNZWV0aW5nTW9tZW50KGJsb2NrLCdzdGFydCcpKS9NSU47CiAgICBmb3IoY29uc3QgW2tleSxmaWVsZF1vZiBPYmplY3QuZW50cmllcyhwcm9maWxlLmZpZWxkcykpewogICAgICBjb25zdCB0YWc9ZmllbGQ/LnRhZztsZXQgdmFsdWU7CiAgICAgIGlmKHRhZz09PSd0aXRsZScmJm5hdGl2ZUtleXMudGl0bGUuaGFzKGtleSkpdmFsdWU9bmF0aXZlTWVldGluZ1RpdGxlOwogICAgICBlbHNlIGlmKHRhZz09PSduYXRpdmUtbGFiZWwnJiZuYXRpdmVLZXlzLnRpdGxlLmhhcyhrZXkpKXZhbHVlPWZpZWxkLnZhbHVlOwogICAgICBlbHNlIGlmKG5hdGl2ZUtleXMudXNlci5oYXMoa2V5KSYmWyd1c2VyJywndXNlci1udW1iZXInLCd1c2VyLWFycmF5JywndXNlci1hcnJheS1udW1iZXInXS5pbmNs",
      "dWRlcyh0YWcpKXZhbHVlPXRhZz09PSd1c2VyJz9pZDp0YWc9PT0ndXNlci1udW1iZXInP251bWJlcklkKCk6dGFnPT09J3VzZXItYXJyYXknP1tpZF06W251bWJlcklkKCldOwogICAgICBlbHNlIGlmKHRhZz09PSdkYXRlJyYmbmF0aXZlS2V5cy5kYXRlLmhhcyhrZXkpKXZhbHVlPWJsb2NrLmRhdGU7CiAgICAgIGVsc2UgaWYoL14oc3RhcnR8ZW5kKS0oaXNvfGhtfGhtc3xkYXRlfCg/OmxvY2FsfHV0YykoPzpUfFNwYWNlKSg/OkhtfE1zWzEtNl0pP3xtaWxsaXNlY29uZHN8c2Vjb25kcykkLy50ZXN0KHRhZ3x8JycpKXsKICAgICAgICBjb25zdCBbc2lkZSxraW5kXT10YWcuc3BsaXQoJy0nKTtpZighbmF0aXZlS2V5c1tzaWRlXS5oYXMoa2V5KSYmIShzaWRlPT09J3N0YXJ0JyYma2V5PT09J2RhdGUnJiZraW5kIT09J2RhdGUnKSl0aHJvdyBFcnJvcignTmVwbGF0bsOpIG1hcG92w6Fuw60gZGF0YS4nKTsKICAgICAgICB2YWx1ZT1raW5kPT09J2lzbyc/bmV3IERhdGUobmF0aXZlTWVldGluZ01vbWVudChibG9jayxzaWRlKSkudG9JU09TdHJpbmcoKTpraW5kPT09J21pbGxpc2Vjb25kcyc/bmF0aXZlTWVldGluZ01vbWVudChibG9jayxzaWRlKTpraW5kPT09J3NlY29uZHMnP25hdGl2ZU1lZXRpbmdNb21lbnQoYmxvY2ssc2lkZSkvMTAwMDooL14oPzpsb2NhbHx1dGMpLy50ZXN0KGtpbmQpKT8oa2luZC5zdGFydHNXaXRoKCd1dGMnKT9uZXcgRGF0ZShuYXRpdmVNZWV0aW5nTW9tZW50KGJsb2NrLHNpZGUpKS50b0lTT1N0cmluZygpLnNsaWNlKDAs",
      "MTApOmJsb2NrLmRhdGUpKyhraW5kLmluY2x1ZGVzKCdUJyk/J1QnOicgJykrKGtpbmQuc3RhcnRzV2l0aCgndXRjJyk/bmV3IERhdGUobmF0aXZlTWVldGluZ01vbWVudChibG9jayxzaWRlKSkudG9JU09TdHJpbmcoKS5zbGljZSgxMSwxNik6YmxvY2tbc2lkZV0pKyhraW5kLmVuZHNXaXRoKCdIbScpPycnOic6MDAnKSsoa2luZC5pbmNsdWRlcygnTXMnKT8nLicrJzAnLnJlcGVhdChOdW1iZXIoa2luZC5zbGljZSgtMSkpKTonJyk6a2luZD09PSdkYXRlJz9ibG9jay5kYXRlOmtpbmQ9PT0naG0nP2Jsb2NrW3NpZGVdOmJsb2NrW3NpZGVdKyc6MDAnOwogICAgICB9ZWxzZSBpZigodGFnPT09J2R1cmF0aW9uJ3x8dGFnPT09J2R1cmF0aW9uLXN0cmluZycpJiYvXihkdXJhdGlvbnxkdXJhdGlvbl9taW51dGVzfGxlbmd0aCkkLy50ZXN0KGtleSkpdmFsdWU9dGFnPT09J2R1cmF0aW9uJz9kdXJhdGlvbjpTdHJpbmcoZHVyYXRpb24pOwogICAgICBlbHNlIGlmKHRhZz09PSdjb25zdGFudCcmJm5hdGl2ZUtleXMuY29uc3RhbnQuaGFzKGtleSkpdmFsdWU9ZmllbGQudmFsdWU7CiAgICAgIGVsc2UgdGhyb3cgRXJyb3IoJ05lcGxhdG7DqSBwb2xlIG5hdcSNZW7DqSB1ZMOhbG9zdGkuJyk7CiAgICAgIHBheWxvYWRba2V5XT12YWx1ZTsKICAgIH0KICAgIC8vIFJlLWxlYXJuIHRoZSBnZW5lcmF0ZWQgcmVxdWVzdCBzbyBlZGl0ZWQvY29ycnVwdCBsb2NhbCBwcm9maWxlcyBjYW5ub3QgY29weSB1bnJlbGF0ZWQgZGF0YS4KICAgIGlmKHByb2ZpbGUud3JhcHBl",
      "ciE9bnVsbCYmIVsnZGF0YScsJ2V2ZW50JywnY2FsZW5kYXJfZXZlbnQnLCdhdmFpbGFiaWxpdHknLCd0aW1lX29mZicsJ3RpbWVPZmYnXS5pbmNsdWRlcyhwcm9maWxlLndyYXBwZXIpKXRocm93IEVycm9yKCdOZXBsYXRuw70gb2JhbCBwb8W+YWRhdmt1LicpOwogICAgY29uc3QgYm9keT1wcm9maWxlLndyYXBwZXI/e1twcm9maWxlLndyYXBwZXJdOnBheWxvYWR9OnBheWxvYWQ7CiAgICBjb25zdCBleHBlY3RlZD1sZWFybk5hdGl2ZU1lZXRpbmdQcm9maWxlKCdodHRwczovL2FwaS5meXppb24uY3onK3BhdGgsYm9keSxibG9jayxpZCxyZXNvdXJjZXMscHJvZmlsZS5ldmVudFR5cGUpOwogICAgaWYoZXhwZWN0ZWQucGF0aCE9PXByb2ZpbGUucGF0aHx8ZXhwZWN0ZWQud3JhcHBlciE9PShwcm9maWxlLndyYXBwZXI/P251bGwpfHxKU09OLnN0cmluZ2lmeShleHBlY3RlZC5maWVsZHMpIT09SlNPTi5zdHJpbmdpZnkocHJvZmlsZS5maWVsZHMpKXRocm93IEVycm9yKCdOYXXEjWVuw70gZm9ybcOhdCBqZSBuZXBsYXRuw70sIHByb3ZlxI90ZSBuYXXEjWVuw60gem5vdnUuJyk7CiAgICByZXR1cm4ge3VybDonaHR0cHM6Ly9hcGkuZnl6aW9uLmN6JytwYXRoLHBheWxvYWQ6Ym9keX07CiAgfQogIGFzeW5jIGZ1bmN0aW9uIHN5bmNocm9uaXplTmF0aXZlTWVldGluZyhibG9jayxyZXNvdXJjZXMscHJvZmlsZSxyZWFkLHdyaXRlLHByb2dyZXNzPSgpPT57fSxwYXVzZT0oKT0+UHJvbWlzZS5yZXNvbHZlKCkpewogICAgY29uc3QgdGFyZ2V0PWJsb2NrLnRo",
      "ZXJhcGlzdElkcz09PW51bGw/cmVzb3VyY2VzLm1hcChyPT5yLmlkKTpbLi4uYmxvY2sudGhlcmFwaXN0SWRzXTsKICAgIGNvbnN0IGlkcz1bLi4ubmV3IFNldCh0YXJnZXQpXTtpZighaWRzLmxlbmd0aHx8aWRzLnNvbWUoaWQ9PiFyZXNvdXJjZXMuc29tZShyPT5yLmlkPT09aWQpKSl0aHJvdyBFcnJvcignVGVyYXBldXRpIHBvcmFkeSBuZWpzb3UgZG9zdHVwbsOtIHYgYWt0dcOhbG7DrSBwb2JvxI1jZS4nKTsKICAgIC8vIFByZXBhcmUgdGhlIGZ1bGwgYmF0Y2ggYmVmb3JlIHRoZSBmaXJzdCB3cml0ZS4KICAgIGNvbnN0IHJlcXVlc3RzPWlkcy5tYXAoaWQ9PltpZCxuYXRpdmVNZWV0aW5nUmVxdWVzdChwcm9maWxlLGJsb2NrLGlkLHJlc291cmNlcyldKTsKICAgIGxldCB2ZXJpZmllZD1bXSxmYWlsZWQ9W10sdW5hdHRlbXB0ZWQ9W107CiAgICBmb3IoY29uc3QgW2luZGV4LFtpZCxyZXF1ZXN0XV0gb2YgcmVxdWVzdHMuZW50cmllcygpKXsKICAgICAgcHJvZ3Jlc3ModmVyaWZpZWQubGVuZ3RoLGlkcy5sZW5ndGgsaWQpOwogICAgICB0cnl7CiAgICAgICAgY29uc3QgYmVmb3JlPWF3YWl0IHJlYWQoYmxvY2ssW2lkXSk7Y29uc3QgbWF0Y2hpbmc9YmVmb3JlLmZpbHRlcihlPT5uYXRpdmVNZWV0aW5nRXZlbnRNYXRjaGVzKGUsYmxvY2ssaWQscHJvZmlsZS5ldmVudFR5cGUpKTsKICAgICAgICBpZihtYXRjaGluZy5sZW5ndGgpe3ZlcmlmaWVkLnB1c2goe2lkLHN0YXR1czonZXhpc3RpbmcnfSk7Y29udGludWU7fQogICAgICAgIC8vIEFuIGV2ZW50",
      "IHdpdGggdGhlIHNhbWUgZXhhY3QgdGl0bGUvdGltZSBidXQgYSBkaWZmZXJlbnQgdHlwZSBtdXN0IGJlIGluc3BlY3RlZCBtYW51YWxseS4KICAgICAgICBpZihiZWZvcmUuc29tZShlPT5uYXRpdmVNZWV0aW5nRXZlbnRNYXRjaGVzKGUsYmxvY2ssaWQpKSl0aHJvdyBFcnJvcignU3Rlam7DoSBwb3JhZGEgbcOhIGppbsO9IG5hdGl2bsOtIHR5cDsgemtvbnRyb2x1anRlIGppIHJ1xI1uxJsuJyk7CiAgICAgICAgbGV0IHdyaXRlRXJyb3I9bnVsbDsKICAgICAgICB0cnl7YXdhaXQgd3JpdGUocmVxdWVzdCk7fWNhdGNoKGUpe3dyaXRlRXJyb3I9ZTt9CiAgICAgICAgbGV0IGZvdW5kPWZhbHNlOwogICAgICAgIGZvcihsZXQgYXR0ZW1wdD0wO2F0dGVtcHQ8MzthdHRlbXB0Kyspe2lmKGF0dGVtcHQpYXdhaXQgcGF1c2UoKTtjb25zdCBhZnRlcj1hd2FpdCByZWFkKGJsb2NrLFtpZF0pO2lmKGFmdGVyLnNvbWUoZT0+bmF0aXZlTWVldGluZ0V2ZW50TWF0Y2hlcyhlLGJsb2NrLGlkLHByb2ZpbGUuZXZlbnRUeXBlKSkpe2ZvdW5kPXRydWU7YnJlYWs7fX0KICAgICAgICBpZighZm91bmQpdGhyb3cgRXJyb3Iod3JpdGVFcnJvcj8nWsOhcGlzIG5lYnlsIHBvdHZyemVuOiAnK3dyaXRlRXJyb3IubWVzc2FnZTonU2VydmVyb3bDoSB1ZMOhbG9zdCBuZW7DrSBwbyB6w6FwaXN1IG92xJvFmWVuYS4nKTsKICAgICAgICB2ZXJpZmllZC5wdXNoKHtpZCxzdGF0dXM6J2NyZWF0ZWQnfSk7CiAgICAgIH1jYXRjaChlKXtmYWlsZWQucHVzaCh7aWQsbWVzc2FnZTplLm1l",
      "c3NhZ2V9KTt1bmF0dGVtcHRlZD1yZXF1ZXN0cy5zbGljZShpbmRleCsxKS5tYXAoKFtpZF0pPT5pZCk7YnJlYWs7fQogICAgfQogICAgcHJvZ3Jlc3ModmVyaWZpZWQubGVuZ3RoLGlkcy5sZW5ndGgsbnVsbCk7CiAgICByZXR1cm4ge3ZlcmlmaWVkLGZhaWxlZCx1bmF0dGVtcHRlZCx0b3RhbDppZHMubGVuZ3RofTsKICB9CgogIGZ1bmN0aW9uIHZvdWNoZXJGaXJzdEJlZm9yZShlbmFibGVkLCBkYXRlKSB7CiAgICBpZiAoIWVuYWJsZWQpIHJldHVybiBJbmZpbml0eTsKICAgIGNvbnN0IHBhcnNlZCA9IHR5cGVvZiBkYXRlID09PSAnc3RyaW5nJyAmJiAvXlxkezR9LVxkezJ9LVxkezJ9JC8udGVzdChkYXRlKSA/IERhdGUucGFyc2UoYCR7ZGF0ZX1UMTI6MDA6MDBaYCkgOiBOYU47CiAgICBpZiAoIU51bWJlci5pc0Zpbml0ZShwYXJzZWQpIHx8IGRhdGUuc3RhcnRzV2l0aCgnMDAwMCcpIHx8IG5ldyBEYXRlKHBhcnNlZCkudG9JU09TdHJpbmcoKS5zbGljZSgwLCAxMCkgIT09IGRhdGUpCiAgICAgIHRocm93IEVycm9yKCdWeWJlcnRlIHBsYXRuw6kgZGF0dW0gdiBwb2xpIFZ5c3RhdmVuw60gRlQgcG91a2F6dS4nKTsKICAgIC8vIEV4Y2x1c2l2ZSBtaWRuaWdodCBhZnRlciB0aGUgaW5jbHVzaXZlIDQwdGggY2FsZW5kYXIgZGF5IChQcmFndWUgdGltZSkuCiAgICBjb25zdCBkZWFkbGluZSA9IGFkZERheXMoZGF0ZSwgNDEpOwogICAgaWYgKCEvXlxkezR9LVxkezJ9LVxkezJ9JC8udGVzdChkZWFkbGluZSkpIHRocm93IEVycm9yKCdEYXR1bSB2eXN0",
      "YXZlbsOtIEZUIHBvdWthenUgamUgbWltbyBwb2Rwb3JvdmFuw70gcm96c2FoLicpOwogICAgcmV0dXJuIGxvY2FsTXMoZGVhZGxpbmUsICcwMDowMDowMCcpOwogIH0KICBmdW5jdGlvbiB2b3VjaGVyVmlzaXRTdGF0dXMoaXNzdWVkLHZpc2l0VmFsdWUpewogICAgY29uc3QgcGFyc2U9dmFsdWU9PnsKICAgICAgY29uc3QgcmF3PVN0cmluZyh2YWx1ZXx8JycpLnRyaW0oKTsKICAgICAgY29uc3QgbWF0Y2g9L14oXGR7MSwyfSlcLlxzKihcZHsxLDJ9KVwuXHMqKFxkezR9KSQvLmV4ZWMocmF3KTsKICAgICAgY29uc3QgZGF0ZT1tYXRjaD9gJHttYXRjaFszXX0tJHttYXRjaFsyXS5wYWRTdGFydCgyLCcwJyl9LSR7bWF0Y2hbMV0ucGFkU3RhcnQoMiwnMCcpfWA6cmF3OwogICAgICBjb25zdCBtcz0vXlxkezR9LVxkezJ9LVxkezJ9JC8udGVzdChkYXRlKT9EYXRlLnBhcnNlKGRhdGUrJ1QxMjowMDowMFonKTpOYU47CiAgICAgIHJldHVybiBOdW1iZXIuaXNGaW5pdGUobXMpJiYhZGF0ZS5zdGFydHNXaXRoKCcwMDAwJykmJm5ldyBEYXRlKG1zKS50b0lTT1N0cmluZygpLnNsaWNlKDAsMTApPT09ZGF0ZT97ZGF0ZSxtc306bnVsbDsKICAgIH07CiAgICBpZighaXNzdWVkKXJldHVybntraW5kOidtaXNzaW5nJyx0ZXh0OidWeXBsxYh0ZSBkYXR1bSB2eXN0YXZlbsOtIEZUIHBvdWthenUgcHJvIGtvbnRyb2x1IDQwZGVubsOtIGxoxa90eS4nfTsKICAgIGNvbnN0IHN0YXJ0PXBhcnNlKGlzc3VlZCksdmlzaXQ9cGFyc2UodmlzaXRWYWx1ZSk7CiAgICBpZigh",
      "c3RhcnQpcmV0dXJue2tpbmQ6J2ludmFsaWQnLHRleHQ6J0RhdHVtIHZ5c3RhdmVuw60gRlQgcG91a2F6dSBuZW7DrSBwbGF0bsOpLid9OwogICAgaWYoIXZpc2l0KXJldHVybntraW5kOidpbnZhbGlkJyx0ZXh0OidaYWRlanRlIHBsYXRuw6kgZGF0dW0gbsOhdsWhdMSbdnkgcHJvIHbDvXBvxI1ldCBsaMWvdHkuJ307CiAgICBjb25zdCBkYXlzPU1hdGgucm91bmQoKHZpc2l0Lm1zLXN0YXJ0Lm1zKS84NjQwMDAwMCk7CiAgICBpZihkYXlzPDApcmV0dXJue2tpbmQ6J2JlZm9yZScsZGF5cyx0ZXh0OmBOw6F2xaF0xJt2YSBqZSAkey1kYXlzfSBkbsOtIHDFmWVkIHZ5c3RhdmVuw61tIEZUIHBvdWthenUuIFprb250cm9sdWp0ZSBkYXRhLmB9OwogICAgaWYoZGF5cz40MClyZXR1cm57a2luZDonbGF0ZScsZGF5cyxyZW1haW5pbmc6NDAtZGF5cyx0ZXh0OmBPZCB2eXN0YXZlbsOtIEZUIHBvdWthenU6ICR7ZGF5c30gZG7DrS4gTGjFr3RhIDQwIGRuw60gcHJvIHBydm7DrSBuw6F2xaF0xJt2dSBqZSBwxZlla3JvxI1lbmEgbyAke2RheXMtNDB9IGRuw60uYH07CiAgICByZXR1cm57a2luZDonb2snLGRheXMscmVtYWluaW5nOjQwLWRheXMsdGV4dDpgT2QgdnlzdGF2ZW7DrSBGVCBwb3VrYXp1OiAke2RheXN9IGRuw60geiA0MC4gJHtkYXlzPT09NDA/J1Bvc2xlZG7DrSBkZW4gbGjFr3R5IHBydm7DrSBuw6F2xaF0xJt2eS4nOmBEbyBrb25jZSBsaMWvdHkgemLDvXbDoSAkezQwLWRheXN9IGRuw60uYH1gfTsKICB9CiAgZnVuY3Rpb24gcmFuZ2VDaHVua3Mo",
      "ZGF0ZSwgZGF5cykgewogICAgaWYgKCEvXlxkezR9LVxkezJ9LVxkezJ9JC8udGVzdChkYXRlKSB8fCAhTnVtYmVyLmlzSW50ZWdlcihkYXlzKSB8fCBkYXlzIDwgMSB8fCBkYXlzID4gMTgwKQogICAgICB0aHJvdyBFcnJvcignVnliZXJ0ZSBkYXR1bSBhIHJvenNhaCAx4oCTMTgwIGRuw60uJyk7CiAgICBjb25zdCBjaHVua3MgPSBbXTsKICAgIGZvciAobGV0IGkgPSAwOyBpIDwgZGF5czsgaSArPSA3KSBjaHVua3MucHVzaCh7IGZyb206IGxvY2FsTXMoYWRkRGF5cyhkYXRlLCBpKSwgJzAwOjAwOjAwJyksCiAgICAgIHRvOiBsb2NhbE1zKGFkZERheXMoZGF0ZSwgTWF0aC5taW4oZGF5cywgaSArIDcpKSwgJzAwOjAwOjAwJykgfSk7CiAgICByZXR1cm4gY2h1bmtzOwogIH0KICAvLyBGWVpJT05fQkxPQ0tfQUxMX0VYQ0VQVF9PVkVSVElNRV9WMQogIC8vIEthxb5kw6EgdWTDoWxvc3QgYmxva3VqZSDEjWFzLiBKZWRpbsOhIHbDvWppbWthOiBwxZllc27EmyBwb2ptZW5vdmFuw70gUMWZZXPEjWFzCiAgLy8gdHlwdSBFeHRyYU9mZmljZUhvdXJzLiBaYWNob3bDoXbDoW1lIHDFmcOtem5ha3kgYSBtZXRhZGF0YSBvc3RhdG7DrWNoIHVkw6Fsb3N0w60uCiAgZnVuY3Rpb24gbm9ybWFsaXplU3RyaWN0QXZhaWxhYmlsaXR5KGV2ZW50KSB7CiAgICBpZiAoZXZlbnQuZXh0ZW5kZWRQcm9wcz8uZXZlbnRfdHlwZSAhPT0gJ0V4dHJhT2ZmaWNlSG91cnMnKSByZXR1cm4gZXZlbnQ7CiAgICBpZiAobm9ybWFsaXplKGV2ZW50LnRpdGxlKSA9PT0gJ3ByZXNjYXMn",
      "KSByZXR1cm4gZXZlbnQ7CiAgICByZXR1cm4gey4uLmV2ZW50LCBleHRlbmRlZFByb3BzOnsuLi5ldmVudC5leHRlbmRlZFByb3BzLCBldmVudF90eXBlOid0aW1lX29mZid9fTsKICB9CiAgZnVuY3Rpb24gYXZhaWxhYmlsaXR5T25seSh2YWx1ZXMpIHsKICAgIHJldHVybiB2YWx1ZXMubWFwKG5vcm1hbGl6ZVN0cmljdEF2YWlsYWJpbGl0eSkubWFwKGUgPT4gKHsgc3RhcnQ6IGUuc3RhcnQsIGVuZDogZS5lbmQsIHJlc291cmNlSWQ6IGUucmVzb3VyY2VJZCwKICAgICAgcmVzb3VyY2VJZHM6IGUucmVzb3VyY2VJZHMsIGRpc3BsYXk6IGUuZGlzcGxheSwgcmVjdXJyZW5jZV9zZXR0aW5nczogZS5yZWN1cnJlbmNlX3NldHRpbmdzLAogICAgICBpc0x1bmNoOmlzTHVuY2hFdmVudChlKSxleHRlbmRlZFByb3BzOiB7IHVzZXJfaWQ6IGUuZXh0ZW5kZWRQcm9wcz8udXNlcl9pZCwgZXZlbnRfdHlwZTogZS5leHRlbmRlZFByb3BzPy5ldmVudF90eXBlIH0gfSkpOwogIH0KICBhc3luYyBmdW5jdGlvbiBsb2FkUmFuZ2UoeyBkYXRlLCBkYXlzLCByZXNvdXJjZUlkLCBnZXRFdmVudHMsIGNoZWNrID0gKCkgPT4ge30sIHByb2dyZXNzID0gKCkgPT4ge30gfSkgewogICAgY29uc3QgY2h1bmtzPXJhbmdlQ2h1bmtzKGRhdGUsZGF5cyksYmF0Y2hlcz1uZXcgQXJyYXkoY2h1bmtzLmxlbmd0aCk7CiAgICBjb25zdCBsb2FkZWQ9RGF0ZS5ub3coKTtsZXQgbmV4dD0wLGRvbmU9MCxmYWlsdXJlPW51bGw7CiAgICBwcm9ncmVzcygwLGNodW5rcy5sZW5ndGgpOwogICAg",
      "Y29uc3Qgd29ya2VyPWFzeW5jKCk9PnsKICAgICAgd2hpbGUoIWZhaWx1cmUpewogICAgICAgIGNvbnN0IGluZGV4PW5leHQrKztpZihpbmRleD49Y2h1bmtzLmxlbmd0aClyZXR1cm47CiAgICAgICAgdHJ5ewogICAgICAgICAgY2hlY2soKTtjb25zdCBib2R5PWF3YWl0IGdldEV2ZW50cyhjaHVua3NbaW5kZXhdLHJlc291cmNlSWQpO2NoZWNrKCk7CiAgICAgICAgICBpZihmYWlsdXJlKXJldHVybjsKICAgICAgICAgIGJhdGNoZXNbaW5kZXhdPWF2YWlsYWJpbGl0eU9ubHkoYXJyYXlPZihib2R5KSk7cHJvZ3Jlc3MoKytkb25lLGNodW5rcy5sZW5ndGgpOwogICAgICAgIH1jYXRjaChlcnJvcil7ZmFpbHVyZT1lcnJvcjtyZXR1cm47fQogICAgICB9CiAgICB9OwogICAgYXdhaXQgUHJvbWlzZS5hbGwoQXJyYXkuZnJvbSh7bGVuZ3RoOk1hdGgubWluKDMsY2h1bmtzLmxlbmd0aCl9LHdvcmtlcikpOwogICAgaWYoZmFpbHVyZSl0aHJvdyBmYWlsdXJlOwogICAgY2hlY2soKTtjb25zdCBldmVudHM9YmF0Y2hlcy5mbGF0KCk7CiAgICBpZihEYXRlLm5vdygpLWxvYWRlZD49TUFYX0FHRSl0aHJvdyBFcnJvcignTmHEjXRlbsOhIGRhdGEganNvdSBwxZnDrWxpxaEgc3RhcsOhLiBab3Bha3VqdGUgaGxlZMOhbsOtLicpOwogICAgcHJvZ3Jlc3MoY2h1bmtzLmxlbmd0aCwgY2h1bmtzLmxlbmd0aCk7CiAgICByZXR1cm4geyBldmVudHMsIGZyb206IGNodW5rc1swXS5mcm9tLCB0bzogY2h1bmtzW2NodW5rcy5sZW5ndGggLSAxXS50bywgbG9hZGVkIH07CiAg",
      "fQogIGZ1bmN0aW9uIGFycmF5T2YoYm9keSkgewogICAgaWYgKEFycmF5LmlzQXJyYXkoYm9keSkpIHJldHVybiBib2R5OwogICAgaWYgKGJvZHkgJiYgQXJyYXkuaXNBcnJheShib2R5LnJlc3VsdHMpICYmIGJvZHkubmV4dCA9PT0gbnVsbCAmJgogICAgICAgIChib2R5LmNvdW50ID09PSB1bmRlZmluZWQgfHwgYm9keS5jb3VudCA9PT0gYm9keS5yZXN1bHRzLmxlbmd0aCkpIHJldHVybiBib2R5LnJlc3VsdHM7CiAgICB0aHJvdyBFcnJvcignTmV6bsOhbcO9IG5lYm8gc3Ryw6Fua292YW7DvSBmb3Jtw6F0IG9kcG92xJtkaS4gVGVybcOtbnkgbmVsemUgb3bEm8WZaXQuJyk7CiAgfQogIGZ1bmN0aW9uIGluc3RhbnQodmFsdWUpIHsKICAgIGNvbnN0IG1hdGNoPXR5cGVvZiB2YWx1ZT09PSdzdHJpbmcnJiYvXihcZHs0fS1cZHsyfS1cZHsyfSlUKD86WzAxXVxkfDJbMC0zXSk6WzAtNV1cZCg/OjpbMC01XVxkKD86XC5cZCspPyk/KD86WnxbKy1dKD86WzAxXVxkfDJbMC0zXSk6WzAtNV1cZCkkLy5leGVjKHZhbHVlKTsKICAgIGlmKCFtYXRjaCl0aHJvdyBFcnJvcignVWTDoWxvc3QgbmVtw6EgamVkbm96bmHEjW7DvSDEjWFzLicpOwogICAgY29uc3QgZGF5PURhdGUucGFyc2UobWF0Y2hbMV0rJ1QxMjowMDowMFonKTsKICAgIGlmKCFOdW1iZXIuaXNGaW5pdGUoZGF5KXx8bmV3IERhdGUoZGF5KS50b0lTT1N0cmluZygpLnNsaWNlKDAsMTApIT09bWF0Y2hbMV0pdGhyb3cgRXJyb3IoJ1Vkw6Fsb3N0IG9ic2FodWplIG5lcGxhdG7DqSBkYXR1bS4nKTsK",
      "ICAgIGNvbnN0IG4gPSBEYXRlLnBhcnNlKHZhbHVlKTsKICAgIGlmICghTnVtYmVyLmlzRmluaXRlKG4pKSB0aHJvdyBFcnJvcignVWTDoWxvc3Qgb2JzYWh1amUgbmVwbGF0bsO9IMSNYXMuJyk7CiAgICByZXR1cm4gbjsKICB9CiAgZnVuY3Rpb24gbWVyZ2UoaXRlbXMpIHsKICAgIGNvbnN0IG91dCA9IFtdOwogICAgZm9yIChjb25zdCBbYSwgYl0gb2YgaXRlbXMuc29ydCgoeCwgeSkgPT4geFswXSAtIHlbMF0pKSB7CiAgICAgIGNvbnN0IGxhc3QgPSBvdXRbb3V0Lmxlbmd0aCAtIDFdOwogICAgICBpZiAobGFzdCAmJiBhIDw9IGxhc3RbMV0pIGxhc3RbMV0gPSBNYXRoLm1heChsYXN0WzFdLCBiKTsKICAgICAgZWxzZSBvdXQucHVzaChbYSwgYl0pOwogICAgfQogICAgcmV0dXJuIG91dDsKICB9CiAgY29uc3Qgbm9ybWFsaXplID0gdGV4dCA9PiBTdHJpbmcodGV4dCB8fCAnJykubm9ybWFsaXplKCdORkQnKS5yZXBsYWNlKC9bXHUwMzAwLVx1MDM2Zl0vZywgJycpLnRvTG93ZXJDYXNlKCkucmVwbGFjZSgvWyInXS9nLCAnJykudHJpbSgpOwogIC8vIEJyYW5jaCBmaWx0ZXJzIGFyZSBub3cgbmF0aXZlIHRvIEZ5emlvbi4gQWxsIG5vbi1vdmVydGltZSBldmVudHMgcmVtYWluIGJ1c3kuCiAgZnVuY3Rpb24gaXNVbmF2YWlsYWJsZUV2ZW50KGV2ZW50KXtyZXR1cm4gaXNMdW5jaEV2ZW50KGV2ZW50KXx8ZXZlbnQuZXh0ZW5kZWRQcm9wcz8uZXZlbnRfdHlwZT09PSdFeHRyYU9mZmljZUhvdXJzJyYmT2JqZWN0Lmhhc093bihldmVudCwndGl0bGUnKSYm",
      "bm9ybWFsaXplKGV2ZW50LnRpdGxlKSE9PSdwcmVzY2FzJzt9CiAgZnVuY3Rpb24gaXNMdW5jaEV2ZW50KGV2ZW50KXsKICAgIHJldHVybiBldmVudC5pc0x1bmNoPT09dHJ1ZXx8LyhefFteYS16MC05XSlvYmVkKD89JHxbXmEtejAtOV0pLy50ZXN0KG5vcm1hbGl6ZShldmVudC50aXRsZSkpOwogIH0KICBjb25zdCBtb250aE5hbWVzID0gWydsZWRlbicsICd1bm9yJywgJ2JyZXplbicsICdkdWJlbicsICdrdmV0ZW4nLCAnY2VydmVuJywgJ2NlcnZlbmVjJywgJ3NycGVuJywgJ3phcmknLCAncmlqZW4nLCAnbGlzdG9wYWQnLCAncHJvc2luZWMnXTsKICBjb25zdCBlbmdsaXNoTW9udGhzID0gWydqYW51YXJ5JywgJ2ZlYnJ1YXJ5JywgJ21hcmNoJywgJ2FwcmlsJywgJ21heScsICdqdW5lJywgJ2p1bHknLCAnYXVndXN0JywgJ3NlcHRlbWJlcicsICdvY3RvYmVyJywgJ25vdmVtYmVyJywgJ2RlY2VtYmVyJ107CiAgZnVuY3Rpb24gcGlja2VyUGVyaW9kKHBpY2tlcikgewogICAgY29uc3QgbmF2ID0gcGlja2VyLnF1ZXJ5U2VsZWN0b3IoJy5xLWRhdGVfX25hdmlnYXRpb24nKTsKICAgIGlmICghbmF2KSB0aHJvdyBFcnJvcignVsO9YsSbciBkYXRhIG5lbcOhIG92bMOhZMOhbsOtIG3Em3PDrWNlLicpOwogICAgY29uc3QgdGV4dHMgPSBbLi4ubmF2LnF1ZXJ5U2VsZWN0b3JBbGwoJ2J1dHRvbicpXS5tYXAoYiA9PiBub3JtYWxpemUoYi50ZXh0Q29udGVudCkpOwogICAgY29uc3QgbW9udGggPSB0ZXh0cy5tYXAodCA9PiBNYXRoLm1heChtb250aE5hbWVz",
      "LmluZGV4T2YodCksIGVuZ2xpc2hNb250aHMuaW5kZXhPZih0KSkpLmZpbmQobSA9PiBtID49IDApOwogICAgY29uc3QgeWVhcnMgPSB0ZXh0cy5maWx0ZXIodCA9PiAvXlxkezR9JC8udGVzdCh0KSk7CiAgICBpZiAobW9udGggPT09IHVuZGVmaW5lZCB8fCB5ZWFycy5sZW5ndGggIT09IDEpIHRocm93IEVycm9yKCdOZXJvenBvem5hbsO9IG3Em3PDrWMgbmVibyByb2sgdmUgdsO9YsSbcnUgZGF0YS4nKTsKICAgIHJldHVybiBOdW1iZXIoeWVhcnNbMF0pICogMTIgKyBtb250aDsKICB9CiAgYXN5bmMgZnVuY3Rpb24gd2FpdEZvcihyZWFkLCBtZXNzYWdlLCB0aW1lb3V0ID0gVElNRU9VVFMuY29udHJvbCkgewogICAgY29uc3QgdW50aWwgPSBEYXRlLm5vdygpICsgdGltZW91dDsKICAgIHdoaWxlIChEYXRlLm5vdygpIDwgdW50aWwpIHsKICAgICAgY29uc3QgdmFsdWUgPSByZWFkKCk7CiAgICAgIGlmICh2YWx1ZSkgcmV0dXJuIHZhbHVlOwogICAgICBhd2FpdCBuZXcgUHJvbWlzZShyZXNvbHZlID0+IHNldFRpbWVvdXQocmVzb2x2ZSwgMTAwKSk7CiAgICB9CiAgICB0aHJvdyBFcnJvcihtZXNzYWdlKTsKICB9CiAgYXN5bmMgZnVuY3Rpb24gY2hvb3NlUGlja2VyRGF0ZShwaWNrZXIsIGRhdGUpIHsKICAgIGNvbnN0IFt5ZWFyLCBtb250aCwgZGF5XSA9IGRhdGUuc3BsaXQoJy0nKS5tYXAoTnVtYmVyKSwgdGFyZ2V0ID0geWVhciAqIDEyICsgbW9udGggLSAxOwogICAgZm9yIChsZXQgc3RlcCA9IDA7IHN0ZXAgPCAxMjA7IHN0ZXArKykgewogICAg",
      "ICBjb25zdCBjdXJyZW50ID0gcGlja2VyUGVyaW9kKHBpY2tlcik7CiAgICAgIGlmIChjdXJyZW50ID09PSB0YXJnZXQpIHsKICAgICAgICBjb25zdCBidXR0b25zID0gWy4uLnBpY2tlci5xdWVyeVNlbGVjdG9yQWxsKCcucS1kYXRlX19jYWxlbmRhci1pdGVtLS1pbiBidXR0b24nKV0uZmlsdGVyKGIgPT4gYi50ZXh0Q29udGVudC50cmltKCkgPT09IFN0cmluZyhkYXkpKTsKICAgICAgICBpZiAoYnV0dG9ucy5sZW5ndGggIT09IDEgfHwgYnV0dG9uc1swXS5kaXNhYmxlZCB8fCBidXR0b25zWzBdLmdldEF0dHJpYnV0ZSgnYXJpYS1kaXNhYmxlZCcpID09PSAndHJ1ZScpCiAgICAgICAgICB0aHJvdyBFcnJvcignUG/FvmFkb3ZhbsO9IGRlbiBuZWx6ZSB2ZSB2w71ixJtydSBkYXRhIHp2b2xpdC4nKTsKICAgICAgICBidXR0b25zWzBdLmNsaWNrKCk7CiAgICAgICAgcmV0dXJuOwogICAgICB9CiAgICAgIGNvbnN0IG5leHQgPSBjdXJyZW50IDwgdGFyZ2V0OwogICAgICBjb25zdCBsYWJlbHMgPSBuZXh0ID8gWydwcmlzdGkgbWVzaWMnLCAnbmV4dCBtb250aCddIDogWydwcmVkY2hvemkgbWVzaWMnLCAncHJldmlvdXMgbW9udGgnXTsKICAgICAgY29uc3QgYXJyb3dzID0gWy4uLnBpY2tlci5xdWVyeVNlbGVjdG9yQWxsKCcucS1kYXRlX19uYXZpZ2F0aW9uIGJ1dHRvbicpXS5maWx0ZXIoYiA9PiBsYWJlbHMuaW5jbHVkZXMobm9ybWFsaXplKGIuZ2V0QXR0cmlidXRlKCdhcmlhLWxhYmVsJykpKSk7CiAgICAgIGlmIChhcnJvd3MubGVuZ3RoICE9PSAx",
      "IHx8IGFycm93c1swXS5kaXNhYmxlZCkgdGhyb3cgRXJyb3IoJ05lbHplIHDFmWVwbm91dCBtxJtzw61jIHZlIHbDvWLEm3J1IGRhdGEuJyk7CiAgICAgIGFycm93c1swXS5jbGljaygpOwogICAgICBhd2FpdCB3YWl0Rm9yKCgpID0+IHBpY2tlclBlcmlvZChwaWNrZXIpICE9PSBjdXJyZW50LCAnVsO9YsSbciBkYXRhIG5lcmVhZ3VqZSBuYSBwxZllcG51dMOtIG3Em3PDrWNlLicpOwogICAgICAvLyBOZWNoYXQgZG9ixJtobm91dCBhbmltYWNpLCBhYnkgxI3DrXNsYSBkbsWvIHBhdMWZaWxhIG5vdsOpbXUgbcSbc8OtY2kuCiAgICAgIGF3YWl0IG5ldyBQcm9taXNlKHJlc29sdmUgPT4gc2V0VGltZW91dChyZXNvbHZlLCAyNTApKTsKICAgIH0KICAgIHRocm93IEVycm9yKCdUZXJtw61uIGplIHDFmcOtbGnFoSBkYWxla28gb2Qgb3RldsWZZW7DqWhvIGthbGVuZMOhxZllLicpOwogIH0KICBmdW5jdGlvbiB3b3JrUnVsZXMocmVzb3VyY2UpIHsKICAgIGNvbnN0IG5hbWU9U3RyaW5nKHJlc291cmNlLnRpdGxlfHxyZXNvdXJjZS5pZHx8J1RlcmFwZXV0Jyk7CiAgICBpZighQXJyYXkuaXNBcnJheShyZXNvdXJjZS5idXNpbmVzc0hvdXJzKSl0aHJvdyBFcnJvcihgJHtuYW1lfTogY2h5YsOtIHByYWNvdm7DrSByb3p2cmguYCk7CiAgICBjb25zdCBydWxlcz1bXTsKICAgIGZvcihjb25zdCBydWxlIG9mIHJlc291cmNlLmJ1c2luZXNzSG91cnMpewogICAgICBpZighcnVsZXx8IUFycmF5LmlzQXJyYXkocnVsZS5kYXlzT2ZXZWVrKSl0aHJvdyBFcnJvcihg",
      "JHtuYW1lfTogbmVvxI1la8OhdmFuw70gc2V6bmFtIHByYWNvdm7DrWNoIGRuxa8gKCR7SlNPTi5zdHJpbmdpZnkocnVsZT8uZGF5c09mV2Vlayk/PydjaHliw60nfSkuYCk7CiAgICAgIGlmKCFydWxlLmRheXNPZldlZWsubGVuZ3RoKWNvbnRpbnVlOwogICAgICBjb25zdCBkYXlzPXJ1bGUuZGF5c09mV2Vlay5tYXAoZD0+dHlwZW9mIGQ9PT0nc3RyaW5nJyYmL15bMC02XSQvLnRlc3QoZCk/TnVtYmVyKGQpOmQpOwogICAgICBpZihkYXlzLnNvbWUoZD0+IU51bWJlci5pc0ludGVnZXIoZCl8fGQ8MHx8ZD42KSl0aHJvdyBFcnJvcihgJHtuYW1lfTogbmVwbGF0bsOpIGRueSBwcmFjb3Zuw61obyByb3p2cmh1ICgke0pTT04uc3RyaW5naWZ5KHJ1bGUuZGF5c09mV2Vlaykuc2xpY2UoMCwxMDApfSkuYCk7CiAgICAgIHJ1bGVzLnB1c2goey4uLnJ1bGUsZGF5c09mV2VlazpkYXlzfSk7CiAgICB9CiAgICByZXR1cm4gcnVsZXM7CiAgfQogIGZ1bmN0aW9uIHZhbGlkYXRlUGF0aWVudFByZWZlcmVuY2VzKHByZWZzKXsKICAgIGlmKCFwcmVmc3x8IUFycmF5LmlzQXJyYXkocHJlZnMuZGF5cyl8fCFwcmVmcy5kYXlzLmxlbmd0aHx8cHJlZnMuZGF5cy5zb21lKGQ9PiFOdW1iZXIuaXNJbnRlZ2VyKGQpfHxkPDB8fGQ+NikpdGhyb3cgRXJyb3IoJ1YgbW/Fvm5vc3RlY2ggcGFjaWVudGEgdnliZXJ0ZSBhbGVzcG/FiCBqZWRlbiBwbGF0bsO9IGRlbi4nKTsKICAgIGZvcihjb25zdCB2YWx1ZSBvZiBbcHJlZnMuZnJvbSxwcmVmcy50b10paWYodHlwZW9mIHZhbHVl",
      "IT09J3N0cmluZyd8fHZhbHVlIT09JycmJiEvXihbMDFdXGR8MlswLTNdKTpbMC01XVxkJC8udGVzdCh2YWx1ZSkpdGhyb3cgRXJyb3IoJ05lcGxhdG7DvSDEjWFzIHYgbW/Fvm5vc3RlY2ggcGFjaWVudGEuJyk7CiAgICBpZihwcmVmcy5mcm9tJiZwcmVmcy50byYmcHJlZnMuZnJvbT49cHJlZnMudG8pdGhyb3cgRXJyb3IoJ8SMYXMgT2QgbXVzw60gYsO9dCBkxZnDrXZlIG5lxb4gRG8uJyk7CiAgICByZXR1cm57ZGF5czpbLi4ubmV3IFNldChwcmVmcy5kYXlzKV0sZnJvbTpwcmVmcy5mcm9tLHRvOnByZWZzLnRvfTsKICB9CiAgZnVuY3Rpb24gZXh0cmFPZmZpY2VQZXJpb2RzKHJlc291cmNlLCBldmVudHMsIGZyb20sIHRvLCBibG9ja2luZykgewogICAgY29uc3QgcGVyaW9kcz1bXTsKICAgIGZvcihjb25zdCBlIG9mIGV2ZW50cyl7CiAgICAgIGlmKGUuZXh0ZW5kZWRQcm9wcz8uZXZlbnRfdHlwZSE9PSdFeHRyYU9mZmljZUhvdXJzJ3x8aXNVbmF2YWlsYWJsZUV2ZW50KGUsYmxvY2tpbmcpKWNvbnRpbnVlOwogICAgICBjb25zdCBpZHM9QXJyYXkuaXNBcnJheShlLnJlc291cmNlSWRzKT9lLnJlc291cmNlSWRzOltlLnJlc291cmNlSWR8fGUuZXh0ZW5kZWRQcm9wcz8udXNlcl9pZF07CiAgICAgIGlmKCFpZHMubGVuZ3RofHxpZHMuc29tZShpZD0+dHlwZW9mIGlkIT09J3N0cmluZyd8fCFpZCkpdGhyb3cgRXJyb3IoJ05lcHJhdmlkZWxub3UgcHJhY292bsOtIGRvYnUgbmVsemUgcMWZacWZYWRpdCB0ZXJhcGV1dG92aS4nKTsKICAgICAgaWYoIWlk",
      "cy5pbmNsdWRlcyhyZXNvdXJjZS5pZCkpY29udGludWU7CiAgICAgIGNvbnN0IHN0YXJ0PWluc3RhbnQoZS5zdGFydCksZW5kPWluc3RhbnQoZS5lbmQpOwogICAgICBpZihzdGFydD49ZW5kKXRocm93IEVycm9yKCdOZXByYXZpZGVsbsOhIHByYWNvdm7DrSBkb2JhIG3DoSBuZXBsYXRub3UgZMOpbGt1LicpOwogICAgICBjb25zdCBhPU1hdGgubWF4KGZyb20sc3RhcnQpLGI9TWF0aC5taW4odG8sZW5kKTsKICAgICAgaWYoYTxiKXBlcmlvZHMucHVzaChbYSxiXSk7CiAgICB9CiAgICByZXR1cm4gcGVyaW9kczsKICB9CiAgZnVuY3Rpb24gcGF0aWVudEFsbG93cyhzbG90LHByZWZzKXsKICAgIGlmKCFwcmVmcylyZXR1cm4gdHJ1ZTsKICAgIGNvbnN0IHN0YXJ0PXBhcnRzKHNsb3Quc3RhcnQpLGVuZD1wYXJ0cyhzbG90LmVuZCksZGF5PW5ldyBEYXRlKHN0YXJ0LmRhdGUrJ1QxMjowMDowMFonKS5nZXRVVENEYXkoKTsKICAgIGlmKCFwcmVmcy5kYXlzLmluY2x1ZGVzKGRheSl8fHBhcnRzKHNsb3QuZW5kLTEpLmRhdGUhPT1zdGFydC5kYXRlKXJldHVybiBmYWxzZTsKICAgIGNvbnN0IHNlY29uZHM9dGltZT0+e2NvbnN0IFtoLG0scz0wXT10aW1lLnNwbGl0KCc6JykubWFwKE51bWJlcik7cmV0dXJuIGgqMzYwMCttKjYwK3M7fTsKICAgIGNvbnN0IGVuZFNlY29uZHM9ZW5kLmRhdGU9PT1zdGFydC5kYXRlP3NlY29uZHMoZW5kLnRpbWUpOjg2NDAwOwogICAgcmV0dXJuIHNlY29uZHMoc3RhcnQudGltZSk+PShwcmVmcy5mcm9tP3NlY29uZHMocHJlZnMu",
      "ZnJvbSk6MCkmJmVuZFNlY29uZHM8PShwcmVmcy50bz9zZWNvbmRzKHByZWZzLnRvKTo4NjQwMCk7CiAgfQogIGZ1bmN0aW9uIGZpbmRTbG90cyh7IHJlc291cmNlLCBldmVudHMsIGZyb20sIHRvLCBkdXJhdGlvbiwgbm93ID0gRGF0ZS5ub3coKSwgbGltaXQgPSAxNTAsIHBhdGllbnRQcmVmZXJlbmNlcz1udWxsLCBpbmNsdWRlT3ZlcnRpbWU9dHJ1ZSwgYmxvY2tpbmcgfSkgewogICAgaWYocGF0aWVudFByZWZlcmVuY2VzKXBhdGllbnRQcmVmZXJlbmNlcz12YWxpZGF0ZVBhdGllbnRQcmVmZXJlbmNlcyhwYXRpZW50UHJlZmVyZW5jZXMpOwogICAgaWYgKCFOdW1iZXIuaXNJbnRlZ2VyKGR1cmF0aW9uKSB8fCBkdXJhdGlvbiA8IDEgfHwgZHVyYXRpb24gPiA0ODApIHRocm93IEVycm9yKCdEw6lsa2EgbXVzw60gYsO9dCAx4oCTNDgwIG1pbnV0LicpOwogICAgaWYgKCEoZnJvbSA8IHRvKSB8fCB0byAtIGZyb20gPiAxODAgKiA4NjQwMDAwMCArIDM2MDAwMDApIHRocm93IEVycm9yKCdQb2Rwb3JvdmFuw6kgb2Jkb2LDrSBqZSBuZWp2w73FoWUgMTgwIGRuxa8uJyk7CiAgICBpZiAoIUFycmF5LmlzQXJyYXkocmVzb3VyY2UuYnVzaW5lc3NIb3VycykpIHRocm93IEVycm9yKCdDaHliw60gcHJhY292bsOtIHJvenZyaCB0ZXJhcGV1dGEuJyk7CiAgICBjb25zdCBydWxlcyA9IHdvcmtSdWxlcyhyZXNvdXJjZSk7CiAgICBmb3IgKGNvbnN0IHIgb2YgcnVsZXMpIHsKICAgICAgaWYgKCFyIHx8IE9iamVjdC5rZXlzKHIpLnNvbWUoayA9PiAhWydkYXlzT2ZX",
      "ZWVrJywgJ3N0YXJ0VGltZScsICdlbmRUaW1lJywgJ3Jlc291cmNlSWQnXS5pbmNsdWRlcyhrKSkpCiAgICAgICAgdGhyb3cgRXJyb3IoJ1ByYWNvdm7DrSByb3p2cmggb2JzYWh1amUgbmVvdsSbxZllbsOhIG9tZXplbsOtLicpOwogICAgICBpZiAoIUFycmF5LmlzQXJyYXkoci5kYXlzT2ZXZWVrKSB8fCAhci5kYXlzT2ZXZWVrLmxlbmd0aCB8fCByLmRheXNPZldlZWsuc29tZShkID0+ICFOdW1iZXIuaXNJbnRlZ2VyKGQpIHx8IGQgPCAwIHx8IGQgPiA2KSkKICAgICAgICB0aHJvdyBFcnJvcignTmVwbGF0bsOpIGRueSBwcmFjb3Zuw61obyByb3p2cmh1LicpOwogICAgICBpZiAoIVtyLnN0YXJ0VGltZSwgci5lbmRUaW1lXS5ldmVyeSh0ID0+IHR5cGVvZiB0ID09PSAnc3RyaW5nJyAmJiAvXihbMDFdXGR8MlswLTNdKTpbMC01XVxkOlswLTVdXGQkLy50ZXN0KHQpKSkKICAgICAgICB0aHJvdyBFcnJvcignTmVwb2Rwb3JvdmFuw70gxI1hcyBwcmFjb3Zuw61obyByb3p2cmh1LicpOwogICAgICBpZiAoci5yZXNvdXJjZUlkICYmIHIucmVzb3VyY2VJZCAhPT0gcmVzb3VyY2UuaWQpIHRocm93IEVycm9yKCdSb3p2cmggbmVvZHBvdsOtZMOhIHRlcmFwZXV0b3ZpLicpOwogICAgICBpZiAoci5zdGFydFRpbWUgPj0gci5lbmRUaW1lKSB0aHJvdyBFcnJvcignTm/EjW7DrSBuZWJvIG51bG92w6Egc23Em25hIHphdMOtbSBuZW7DrSBwb2Rwb3JvdsOhbmEuJyk7CiAgICB9CiAgICBjb25zdCB3b3JrID0gaW5jbHVkZU92ZXJ0aW1lP2V4dHJhT2ZmaWNlUGVy",
      "aW9kcyhyZXNvdXJjZSxldmVudHMsZnJvbSx0byxibG9ja2luZyk6W107CiAgICBjb25zdCBidXN5ID0gWy4uLmN6SG9saWRheUJ1c3koZnJvbSx0byksLi4ubWVldGluZ0J1c3kocmVzb3VyY2UuaWQsZnJvbSx0byxtZWV0aW5nUnVsZXMoYmxvY2tpbmcpKS5tYXAoYj0+W2IuZnJvbSxiLnRvXSldOwogICAgZm9yIChjb25zdCBlIG9mIGV2ZW50cykgewogICAgICBjb25zdCBpZHMgPSBBcnJheS5pc0FycmF5KGUucmVzb3VyY2VJZHMpID8gZS5yZXNvdXJjZUlkcyA6IFtlLnJlc291cmNlSWQgfHwgZS5leHRlbmRlZFByb3BzPy51c2VyX2lkXTsKICAgICAgaWYgKCFpZHMubGVuZ3RoIHx8IGlkcy5zb21lKGlkID0+IHR5cGVvZiBpZCAhPT0gJ3N0cmluZycgfHwgIWlkKSkgdGhyb3cgRXJyb3IoJ07Em2t0ZXLDqSB1ZMOhbG9zdGkgbmVsemUgcMWZacWZYWRpdCB0ZXJhcGV1dG92aS4nKTsKICAgICAgaWYgKCFpZHMuaW5jbHVkZXMocmVzb3VyY2UuaWQpKSBjb250aW51ZTsKICAgICAgaWYgKGUuZXh0ZW5kZWRQcm9wcz8uZXZlbnRfdHlwZSA9PT0gJ0V4dHJhT2ZmaWNlSG91cnMnJiYhaXNVbmF2YWlsYWJsZUV2ZW50KGUsYmxvY2tpbmcpKSBjb250aW51ZTsKICAgICAgaWYgKGUuZGlzcGxheSA9PT0gJ2ludmVyc2UtYmFja2dyb3VuZCcgfHwgZS5yZWN1cnJlbmNlX3NldHRpbmdzICYmICghZS5zdGFydCB8fCAhZS5lbmQpKQogICAgICAgIHRocm93IEVycm9yKCdVZMOhbG9zdCBvYnNhaHVqZSBuZXBvZHBvcm92YW7DqSBwcmF2aWRsbyBkb3N0dXBub3N0",
      "aS4nKTsKICAgICAgY29uc3QgYSA9IGluc3RhbnQoZS5zdGFydCksIGIgPSBpbnN0YW50KGUuZW5kKTsKICAgICAgaWYgKGEgPj0gYikgdGhyb3cgRXJyb3IoJ1Vkw6Fsb3N0IG3DoSBuZXBsYXRub3UgZMOpbGt1LicpOwogICAgICBidXN5LnB1c2goW2EsIGJdKTsgLy8gS2HFvmTDvSB6w6F6bmFtIGJsb2t1amUgxI1hcywgYmV6IG9obGVkdSBuYSB0eXAsIGJhcnZ1IMSNaSBrYXBhY2l0dS4KICAgIH0KICAgIGNvbnN0IGJsb2NrZWQgPSBtZXJnZShidXN5KTsKICAgIGZvciAobGV0IGRhdGUgPSBwYXJ0cyhmcm9tKS5kYXRlOyBsb2NhbE1zKGRhdGUsICcwMDowMDowMCcpIDwgdG87IGRhdGUgPSBuZXh0RGF5KGRhdGUpKSB7CiAgICAgIGNvbnN0IGRvdyA9IG5ldyBEYXRlKGAke2RhdGV9VDEyOjAwOjAwWmApLmdldFVUQ0RheSgpOwogICAgICBmb3IgKGNvbnN0IHIgb2YgcnVsZXMuZmlsdGVyKHIgPT4gci5kYXlzT2ZXZWVrLmluY2x1ZGVzKGRvdykpKSB7CiAgICAgICAgY29uc3QgYSA9IE1hdGgubWF4KGZyb20sIGxvY2FsTXMoZGF0ZSwgci5zdGFydFRpbWUpKTsKICAgICAgICBjb25zdCBiID0gTWF0aC5taW4odG8sIGxvY2FsTXMoZGF0ZSwgci5lbmRUaW1lKSk7CiAgICAgICAgaWYgKGEgPCBiKSB3b3JrLnB1c2goW2EsIGJdKTsKICAgICAgfQogICAgfQogICAgY29uc3Qgb3V0cHV0ID0gW107CiAgICBsZXQgbW9yZSA9IGZhbHNlLGJsb2NrZWRJbmRleD0wOwogICAgZm9yIChjb25zdCBbYSwgYl0gb2YgbWVyZ2Uod29yaykpIHsKICAgICAgZm9y",
      "IChsZXQgc3RhcnQgPSBNYXRoLmNlaWwoTWF0aC5tYXgoYSwgbm93KSAvICgxNSAqIE1JTikpICogMTUgKiBNSU47IHN0YXJ0ICsgZHVyYXRpb24gKiBNSU4gPD0gYjsgc3RhcnQgKz0gMTUgKiBNSU4pIHsKICAgICAgICBjb25zdCBlbmQgPSBzdGFydCArIGR1cmF0aW9uICogTUlOOwogICAgICAgIHdoaWxlKGJsb2NrZWRJbmRleDxibG9ja2VkLmxlbmd0aCYmYmxvY2tlZFtibG9ja2VkSW5kZXhdWzFdPD1zdGFydClibG9ja2VkSW5kZXgrKzsKICAgICAgICBjb25zdCBjb2xsaXNpb249YmxvY2tlZEluZGV4PGJsb2NrZWQubGVuZ3RoJiZibG9ja2VkW2Jsb2NrZWRJbmRleF1bMF08ZW5kOwogICAgICAgIGlmICghY29sbGlzaW9uJiZwYXRpZW50QWxsb3dzKHtzdGFydCxlbmR9LHBhdGllbnRQcmVmZXJlbmNlcykpIHsKICAgICAgICAgIGlmIChvdXRwdXQubGVuZ3RoID09PSBsaW1pdCkgeyBtb3JlID0gdHJ1ZTsgYnJlYWs7IH0KICAgICAgICAgIG91dHB1dC5wdXNoKHsgc3RhcnQsIGVuZCB9KTsKICAgICAgICB9CiAgICAgIH0KICAgICAgaWYgKG1vcmUpIGJyZWFrOwogICAgfQogICAgcmV0dXJuIHsgc2xvdHM6IG91dHB1dCwgbW9yZSB9OwogIH0KICBmdW5jdGlvbiBmaW5kQWxsU2xvdHMoeyByZXNvdXJjZXMsIGV2ZW50cywgZnJvbSwgdG8sIGR1cmF0aW9uLCBub3cgPSBEYXRlLm5vdygpLCBsaW1pdCA9IDEwMDAwLCBwYXRpZW50UHJlZmVyZW5jZXM9bnVsbCwgaW5jbHVkZU92ZXJ0aW1lPXRydWUsIGJsb2NraW5nIH0pIHsKICAgIGNvbnN0IHNs",
      "b3RzID0gW10sIGlkcyA9IG5ldyBTZXQoKTsKICAgIGNvbnN0IGJ5UmVzb3VyY2U9bmV3IE1hcChyZXNvdXJjZXMubWFwKHI9PltyPy5pZCxbXV0pKTsKICAgIGlmKHJlc291cmNlcy5sZW5ndGgpZm9yKGNvbnN0IGV2ZW50IG9mIGV2ZW50cyl7CiAgICAgIGNvbnN0IGV2ZW50SWRzPUFycmF5LmlzQXJyYXkoZXZlbnQucmVzb3VyY2VJZHMpP2V2ZW50LnJlc291cmNlSWRzOltldmVudC5yZXNvdXJjZUlkfHxldmVudC5leHRlbmRlZFByb3BzPy51c2VyX2lkXTsKICAgICAgaWYoIWV2ZW50SWRzLmxlbmd0aHx8ZXZlbnRJZHMuc29tZShpZD0+dHlwZW9mIGlkIT09J3N0cmluZyd8fCFpZCkpdGhyb3cgRXJyb3IoJ07Em2t0ZXLDqSB1ZMOhbG9zdGkgbmVsemUgcMWZacWZYWRpdCB0ZXJhcGV1dG92aS4nKTsKICAgICAgZm9yKGNvbnN0IGlkIG9mIG5ldyBTZXQoZXZlbnRJZHMpKWJ5UmVzb3VyY2UuZ2V0KGlkKT8ucHVzaChldmVudCk7CiAgICB9CiAgICBsZXQgbW9yZSA9IGZhbHNlOwogICAgZm9yIChjb25zdCByZXNvdXJjZSBvZiByZXNvdXJjZXMpIHsKICAgICAgaWYgKCFyZXNvdXJjZSB8fCB0eXBlb2YgcmVzb3VyY2UuaWQgIT09ICdzdHJpbmcnIHx8ICFyZXNvdXJjZS5pZCB8fCBpZHMuaGFzKHJlc291cmNlLmlkKSkgdGhyb3cgRXJyb3IoJ05lcGxhdG7DvSBzZXpuYW0gdGVyYXBldXTFry4nKTsKICAgICAgaWRzLmFkZChyZXNvdXJjZS5pZCk7CiAgICAgIGxldCByZXN1bHQ7CiAgICAgIHRyeSB7IHJlc3VsdCA9IGZpbmRTbG90cyh7IHJlc291cmNl",
      "LCBldmVudHM6YnlSZXNvdXJjZS5nZXQocmVzb3VyY2UuaWQpLCBmcm9tLCB0bywgZHVyYXRpb24sIG5vdywgbGltaXQsIHBhdGllbnRQcmVmZXJlbmNlcywgaW5jbHVkZU92ZXJ0aW1lLCBibG9ja2luZyB9KTsgfQogICAgICBjYXRjaCAoZSkgeyB0aHJvdyBFcnJvcihgJHtyZXNvdXJjZS50aXRsZSB8fCAnVGVyYXBldXQnfTogJHtlLm1lc3NhZ2V9YCk7IH0KICAgICAgbW9yZSB8fD0gcmVzdWx0Lm1vcmU7CiAgICAgIHNsb3RzLnB1c2goLi4ucmVzdWx0LnNsb3RzLm1hcChzbG90ID0+ICh7IC4uLnNsb3QsIHJlc291cmNlSWQ6IHJlc291cmNlLmlkLCB0aXRsZTogU3RyaW5nKHJlc291cmNlLnRpdGxlIHx8ICdUZXJhcGV1dCcpIH0pKSk7CiAgICB9CiAgICBzbG90cy5zb3J0KChhLCBiKSA9PiBhLnN0YXJ0IC0gYi5zdGFydCB8fCBhLnRpdGxlLmxvY2FsZUNvbXBhcmUoYi50aXRsZSwgJ2NzJykgfHwgYS5yZXNvdXJjZUlkLmxvY2FsZUNvbXBhcmUoYi5yZXNvdXJjZUlkKSk7CiAgICByZXR1cm4geyBzbG90czogc2xvdHMuc2xpY2UoMCwgbGltaXQpLCBtb3JlOiBtb3JlIHx8IHNsb3RzLmxlbmd0aCA+IGxpbWl0IH07CiAgfQogIGNvbnN0IFBMVVNfVElNRV9DU1MgPSAiLyogRnl6aW9uOiBjYXN5IHBvZCB1ZGFsb3N0bWkgYSBuZXBydWhsZWRueW0gdm9sbmVtLlxuICAgWmt1c2VibmkgdmFyaWFudGEgcHJvIG9zdSAwMDowMC0yNDowMCBwbyAxNSBtaW51dGFjaC5cbiAgIFByaWRhdCBkbyBleGlzdHVqaWNpaG8gc3R5bHUgb21lemVuZWhvIG5hIHdl",
      "YiBGeXppb251LiAqL1xuLmZjOmhhcyguZmMtdGltZWdyaWQtc2xvdHMgdHI6Zmlyc3QtY2hpbGQgW2RhdGEtdGltZT1cIjAwOjAwOjAwXCJdKTpoYXMoLmZjLXRpbWVncmlkLXNsb3RzIHRyOmxhc3QtY2hpbGQgW2RhdGEtdGltZT1cIjIzOjQ1OjAwXCJdKTpoYXMoLmZjLXRpbWVncmlkLXNsb3RzIHRyOm50aC1jaGlsZCg5Nik6bGFzdC1jaGlsZCkgLmZjLXRpbWVncmlkLWNvbDpub3QoLmZjLXRpbWVncmlkLWF4aXMpIC5mYy10aW1lZ3JpZC1jb2wtZnJhbWU6OmJlZm9yZSB7XG4gIGNvbnRlbnQ6IFwiXCI7XG4gIHBvc2l0aW9uOiBhYnNvbHV0ZTtcbiAgaW5zZXQ6IDA7XG4gIHotaW5kZXg6IDA7XG4gIHBvaW50ZXItZXZlbnRzOiBub25lO1xuICBiYWNrZ3JvdW5kLWltYWdlOiB1cmwoXCJkYXRhOmltYWdlL3N2Zyt4bWwsJTNDc3ZnJTIweG1sbnMlM0QlMjJodHRwJTNBJTJGJTJGd3d3LnczLm9yZyUyRjIwMDAlMkZzdmclMjIlMjB3aWR0aCUzRCUyMjI0MCUyMiUyMGhlaWdodCUzRCUyMjI3NjUlMjIlMjB2aWV3Qm94JTNEJTIyMCUyMDAlMjAyNDAlMjAyNzY1JTIyJTIwcHJlc2VydmVBc3BlY3RSYXRpbyUzRCUyMm5vbmUlMjIlM0UlM0NnJTIwZm9udC1mYW1pbHklM0QlMjJBcmlhbCUyQ3NhbnMtc2VyaWYlMjIlMjBmb250LXNpemUlM0QlMjIxMCUyMiUyMGZpbGwlM0QlMjIlMjM3Nzc3NzclMjIlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMTIlMjIlM0UwMCUzQTAwJTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHkl",
      "M0QlMjI0MC44MDIlMjIlM0UwMCUzQTE1JTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjI2OS42MDQlMjIlM0UwMCUzQTMwJTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjI5OC40MDYlMjIlM0UwMCUzQTQ1JTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIxMjcuMjA4JTIyJTNFMDElM0EwMCUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMTU2LjAxJTIyJTNFMDElM0ExNSUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMTg0LjgxMiUyMiUzRTAxJTNBMzAlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjIxMy42MTUlMjIlM0UwMSUzQTQ1JTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIyNDIuNDE3JTIyJTNFMDIlM0EwMCUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMjcxLjIxOSUyMiUzRTAyJTNBMTUlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjMwMC4wMjElMjIlM0UwMiUzQTMwJTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIzMjguODIzJTIyJTNFMDIlM0E0NSUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMzU3LjYyNSUyMiUzRTAzJTNBMDAlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUy",
      "MjM4Ni40MjclMjIlM0UwMyUzQTE1JTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjI0MTUuMjI5JTIyJTNFMDMlM0EzMCUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyNDQ0LjAzMSUyMiUzRTAzJTNBNDUlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjQ3Mi44MzMlMjIlM0UwNCUzQTAwJTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjI1MDEuNjM1JTIyJTNFMDQlM0ExNSUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyNTMwLjQzNyUyMiUzRTA0JTNBMzAlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjU1OS4yNCUyMiUzRTA0JTNBNDUlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjU4OC4wNDIlMjIlM0UwNSUzQTAwJTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjI2MTYuODQ0JTIyJTNFMDUlM0ExNSUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyNjQ1LjY0NiUyMiUzRTA1JTNBMzAlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjY3NC40NDglMjIlM0UwNSUzQTQ1JTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjI3MDMuMjUlMjIlM0UwNiUzQTAwJTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjI3",
      "MzIuMDUyJTIyJTNFMDYlM0ExNSUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyNzYwLjg1NCUyMiUzRTA2JTNBMzAlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjc4OS42NTYlMjIlM0UwNiUzQTQ1JTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjI4MTguNDU4JTIyJTNFMDclM0EwMCUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyODQ3LjI2JTIyJTNFMDclM0ExNSUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyODc2LjA2MiUyMiUzRTA3JTNBMzAlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjkwNC44NjUlMjIlM0UwNyUzQTQ1JTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjI5MzMuNjY3JTIyJTNFMDglM0EwMCUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyOTYyLjQ2OSUyMiUzRTA4JTNBMTUlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjk5MS4yNzElMjIlM0UwOCUzQTMwJTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIxMDIwLjA3MyUyMiUzRTA4JTNBNDUlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjEwNDguODc1JTIyJTNFMDklM0EwMCUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIy",
      "MTA3Ny42NzclMjIlM0UwOSUzQTE1JTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIxMTA2LjQ3OSUyMiUzRTA5JTNBMzAlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjExMzUuMjgxJTIyJTNFMDklM0E0NSUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMTE2NC4wODMlMjIlM0UxMCUzQTAwJTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIxMTkyLjg4NSUyMiUzRTEwJTNBMTUlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjEyMjEuNjg3JTIyJTNFMTAlM0EzMCUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMTI1MC40OSUyMiUzRTEwJTNBNDUlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjEyNzkuMjkyJTIyJTNFMTElM0EwMCUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMTMwOC4wOTQlMjIlM0UxMSUzQTE1JTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIxMzM2Ljg5NiUyMiUzRTExJTNBMzAlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjEzNjUuNjk4JTIyJTNFMTElM0E0NSUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMTM5NC41JTIyJTNFMTIlM0EwMCUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIl",
      "MjB5JTNEJTIyMTQyMy4zMDIlMjIlM0UxMiUzQTE1JTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIxNDUyLjEwNCUyMiUzRTEyJTNBMzAlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjE0ODAuOTA2JTIyJTNFMTIlM0E0NSUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMTUwOS43MDglMjIlM0UxMyUzQTAwJTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIxNTM4LjUxJTIyJTNFMTMlM0ExNSUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMTU2Ny4zMTIlMjIlM0UxMyUzQTMwJTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIxNTk2LjExNSUyMiUzRTEzJTNBNDUlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjE2MjQuOTE3JTIyJTNFMTQlM0EwMCUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMTY1My43MTklMjIlM0UxNCUzQTE1JTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIxNjgyLjUyMSUyMiUzRTE0JTNBMzAlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjE3MTEuMzIzJTIyJTNFMTQlM0E0NSUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMTc0MC4xMjUlMjIlM0UxNSUzQTAwJTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4",
      "JTNEJTIyNiUyMiUyMHklM0QlMjIxNzY4LjkyNyUyMiUzRTE1JTNBMTUlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjE3OTcuNzI5JTIyJTNFMTUlM0EzMCUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMTgyNi41MzElMjIlM0UxNSUzQTQ1JTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIxODU1LjMzMyUyMiUzRTE2JTNBMDAlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjE4ODQuMTM1JTIyJTNFMTYlM0ExNSUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMTkxMi45MzclMjIlM0UxNiUzQTMwJTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIxOTQxLjc0JTIyJTNFMTYlM0E0NSUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMTk3MC41NDIlMjIlM0UxNyUzQTAwJTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIxOTk5LjM0NCUyMiUzRTE3JTNBMTUlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjIwMjguMTQ2JTIyJTNFMTclM0EzMCUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMjA1Ni45NDglMjIlM0UxNyUzQTQ1JTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIyMDg1Ljc1JTIyJTNFMTglM0EwMCUzQyUyRnRleHQlM0Ul",
      "M0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMjExNC41NTIlMjIlM0UxOCUzQTE1JTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIyMTQzLjM1NCUyMiUzRTE4JTNBMzAlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjIxNzIuMTU2JTIyJTNFMTglM0E0NSUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMjIwMC45NTglMjIlM0UxOSUzQTAwJTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIyMjI5Ljc2JTIyJTNFMTklM0ExNSUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMjI1OC41NjIlMjIlM0UxOSUzQTMwJTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIyMjg3LjM2NSUyMiUzRTE5JTNBNDUlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjIzMTYuMTY3JTIyJTNFMjAlM0EwMCUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMjM0NC45NjklMjIlM0UyMCUzQTE1JTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIyMzczLjc3MSUyMiUzRTIwJTNBMzAlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjI0MDIuNTczJTIyJTNFMjAlM0E0NSUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMjQzMS4zNzUlMjIlM0UyMSUzQTAwJTND",
      "JTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIyNDYwLjE3NyUyMiUzRTIxJTNBMTUlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjI0ODguOTc5JTIyJTNFMjElM0EzMCUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMjUxNy43ODElMjIlM0UyMSUzQTQ1JTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIyNTQ2LjU4MyUyMiUzRTIyJTNBMDAlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjI1NzUuMzg1JTIyJTNFMjIlM0ExNSUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMjYwNC4xODclMjIlM0UyMiUzQTMwJTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIyNjMyLjk5JTIyJTNFMjIlM0E0NSUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMjY2MS43OTIlMjIlM0UyMyUzQTAwJTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIyNjkwLjU5NCUyMiUzRTIzJTNBMTUlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjI3MTkuMzk2JTIyJTNFMjMlM0EzMCUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMjc0OC4xOTglMjIlM0UyMyUzQTQ1JTNDJTJGdGV4dCUzRSUzQyUyRmclM0UlM0MlMkZzdmclM0VcIik7XG4gIGJhY2tncm91bmQtcmVw",
      "ZWF0OiBuby1yZXBlYXQ7XG4gYmFja2dyb3VuZC1zaXplOiAyNDBweCAxMDAlO1xuYmFja2dyb3VuZC1wb3NpdGlvbjogbGVmdCB0b3A7XG59IjsKICBjb25zdCBQTFVTX1ZFUlNJT04gPSAnMi4xLjQnOwogIGNvbnN0IFBMVVNfS0VZID0gJ2Z5emlvbi1wbHVzLXByZWZlcmVuY2VzLXYxJzsKICBjb25zdCBQTFVTX0RFRkFVTFRTID0gT2JqZWN0LmZyZWV6ZSh7cmFuZ2VFeHBhbmRlZDp0cnVlLG5lYXJlc3RWaXNpdDp0cnVlLHZvdWNoZXJDb3VudGVyOnRydWUsdGhlcmFwaXN0QXV0b0hpZGU6dHJ1ZSxjYWxlbmRhcldlZWtMYWJlbDp0cnVlLGluY2x1ZGVPdmVydGltZTp0cnVlLGZpcnN0V2l0aGluNDA6ZmFsc2Usc2VyaWVzTW9kdWxlOmZhbHNlLHNlcmllc0NvdW50OjUsc2VyaWVzU2luZ2xlOnRydWUsdGhlcmFwaXN0c01vZHVsZTp0cnVlLGJvb2tpbmdNb2R1bGU6dHJ1ZSxoaWRlTmF0aXZlVmlzaXRCdXR0b246ZmFsc2Usc2hvd1ByZXBhcmF0aW9uTWVzc2FnZXM6dHJ1ZSxjb250cmFzdDp0cnVlLGhpZGVQb3B1cDp0cnVlLHRpbWVMYWJlbHM6dHJ1ZSxoaWRlVmlzaXRTdGF0dXM6dHJ1ZSxpbnN1cmFuY2VDb2Rlczp0cnVlLGhhdGNoOnRydWUsY2FzaEhpZ2hsaWdodDp0cnVlLAogICAgb2ZmQ29sb3I6JyNiZmMzY2EnLGhhdGNoQ29sb3I6JyNiOWRkZjUnLGNhc2hDb2xvcjonI2ZmZTBhMycsZHVyYXRpb246MzAsZGF5czo5MCxwb3NpdGlvbjpudWxsLG1lZXRpbmdCbG9ja3M6T2JqZWN0LmZyZWV6ZShbXSl9KTsKICBmdW5jdGlvbiB2YWxpZGF0ZVBy",
      "ZWZlcmVuY2VzKGlucHV0KSB7CiAgICBpZiAoIWlucHV0IHx8IHR5cGVvZiBpbnB1dCAhPT0gJ29iamVjdCcgfHwgQXJyYXkuaXNBcnJheShpbnB1dCkpIHRocm93IEVycm9yKCdOZXBsYXRuw6kgbmFzdGF2ZW7DrS4nKTsKICAgIC8vIFN0YXLFocOtIGV4cG9ydHkgbW9ob3Ugb2JzYWhvdmF0IHJvemVzdHVwOyBub3bEmyB2w71wb8SNZXQgbmVvbWV6dWplLgogICAgY29uc3Qge3Nlcmllc1NwYWNpbmc6bGVnYWN5U3BhY2luZyxuYXRpdmVUaGVyYXBpc3RQaWNrZXI6bGVnYWN5TmF0aXZlUGlja2VyLGJsb2NrVHM6bGVnYWN5VHMsYmxvY2tCb3JvdmFueTpsZWdhY3lCb3JvdmFueSwuLi5jdXJyZW50fT1pbnB1dDsKICAgIGlmIChPYmplY3Qua2V5cyhjdXJyZW50KS5zb21lKGsgPT4gIU9iamVjdC5oYXNPd24oUExVU19ERUZBVUxUUyxrKSkpIHRocm93IEVycm9yKCdTb3Vib3Igb2JzYWh1amUgbmV6bsOhbcOpIG5hc3RhdmVuw60uJyk7CiAgICBjb25zdCBvdXQgPSB7Li4uUExVU19ERUZBVUxUUywuLi5jdXJyZW50fTsKICAgIGZvciAoY29uc3QgayBvZiBbJ3JhbmdlRXhwYW5kZWQnLCduZWFyZXN0VmlzaXQnLCd2b3VjaGVyQ291bnRlcicsJ3RoZXJhcGlzdEF1dG9IaWRlJywnY2FsZW5kYXJXZWVrTGFiZWwnLCdpbmNsdWRlT3ZlcnRpbWUnLCdmaXJzdFdpdGhpbjQwJywnc2VyaWVzTW9kdWxlJywnc2VyaWVzU2luZ2xlJywndGhlcmFwaXN0c01vZHVsZScsJ2Jvb2tpbmdNb2R1bGUnLCdoaWRlTmF0aXZlVmlzaXRCdXR0b24nLCdzaG93UHJlcGFyYXRp",
      "b25NZXNzYWdlcycsJ2NvbnRyYXN0JywnaGlkZVBvcHVwJywndGltZUxhYmVscycsJ2hpZGVWaXNpdFN0YXR1cycsJ2luc3VyYW5jZUNvZGVzJywnaGF0Y2gnLCdjYXNoSGlnaGxpZ2h0J10pIGlmICh0eXBlb2Ygb3V0W2tdICE9PSAnYm9vbGVhbicpIHRocm93IEVycm9yKCdOZXBsYXRuw70gcMWZZXDDrW5hxI0gbmFzdGF2ZW7DrS4nKTsKICAgIGlmKCFOdW1iZXIuaXNJbnRlZ2VyKG91dC5zZXJpZXNDb3VudCl8fG91dC5zZXJpZXNDb3VudDwxfHxvdXQuc2VyaWVzQ291bnQ+MzApdGhyb3cgRXJyb3IoJ1BvxI1ldCB0ZXJtw61uxa8gbXVzw60gYsO9dCAx4oCTMzAuJyk7CiAgICBmb3IgKGNvbnN0IGsgb2YgWydvZmZDb2xvcicsJ2hhdGNoQ29sb3InLCdjYXNoQ29sb3InXSkgaWYgKCEvXiNbMC05YS1mXXs2fSQvaS50ZXN0KG91dFtrXSkpIHRocm93IEVycm9yKCdOZXBsYXRuw6EgYmFydmEuJyk7CiAgICBpZiAoIVsxNSwzMCw0NSw2MF0uaW5jbHVkZXMob3V0LmR1cmF0aW9uKSB8fCAhTnVtYmVyLmlzSW50ZWdlcihvdXQuZGF5cykgfHwgb3V0LmRheXM8MSB8fCBvdXQuZGF5cz4xODApIHRocm93IEVycm9yKCdOZXBsYXRuw6EgZMOpbGthIG5lYm8gcm96c2FoIGhsZWTDoW7DrS4nKTsKICAgIGlmIChvdXQucG9zaXRpb24gIT09IG51bGwgJiYgKHR5cGVvZiBvdXQucG9zaXRpb24gIT09ICdvYmplY3QnIHx8IEFycmF5LmlzQXJyYXkob3V0LnBvc2l0aW9uKSB8fAogICAgICBPYmplY3Qua2V5cyhvdXQucG9zaXRpb24pLnNvcnQoKS5qb2luKCcsJykg",
      "IT09ICd4LHknIHx8ICFbb3V0LnBvc2l0aW9uLngsb3V0LnBvc2l0aW9uLnldLmV2ZXJ5KHY9Pk51bWJlci5pc0Zpbml0ZSh2KSYmdj49MCYmdjw9MTAwMDAwKSkpIHRocm93IEVycm9yKCdOZXBsYXRuw6EgcG9sb2hhIHBhbmVsdS4nKTsKICAgIG91dC5tZWV0aW5nQmxvY2tzPXZhbGlkYXRlTWVldGluZ0Jsb2NrcyhvdXQubWVldGluZ0Jsb2Nrcyk7CiAgICByZXR1cm4gb3V0OwogIH0KICBjb25zdCBNT0RVTEVfS0VZUz1PYmplY3QuZnJlZXplKHsKICAgIHJlcG9ydDonZnl6aW9uLXBsdXMtcmVwb3J0LXByaW50LXYxJyxmdDonZnl6aW9uLXBsdXMtZnQtb3ZlcnZpZXctdjEnLAogICAgdGhlcmFwaXN0OidmeXppb24tcGx1cy1xdWljay1uZWFyZXN0LXRoZXJhcGlzdC12MScsY29sbGFwc2VkOidmeXppb24tcGx1cy1xdWljay1uZWFyZXN0LWNvbGxhcHNlZC12MicsCiAgICBlbmFibGVkOidmeXppb24tcGx1cy1xdWljay1uZWFyZXN0LWVuYWJsZWQtdjInLGZpbHRlcjonZnl6aW9uLXBsdXMtcXVpY2stbmVhcmVzdC1maWx0ZXItdjMnCiAgfSk7CiAgZnVuY3Rpb24gdmFsaWRhdGVNb2R1bGVTZXR0aW5ncyhpbnB1dCl7CiAgICBpZighaW5wdXR8fHR5cGVvZiBpbnB1dCE9PSdvYmplY3QnfHxBcnJheS5pc0FycmF5KGlucHV0KSl0aHJvdyBFcnJvcignTmVwbGF0bsOpIG5hc3RhdmVuw60gbW9kdWzFry4nKTsKICAgIGNvbnN0IHtyZXBvcnQsZnQscXVpY2t9PWlucHV0OwogICAgaWYoIXJlcG9ydHx8dHlwZW9mIHJlcG9ydC5lbmFibGVkIT09J2Jvb2xl",
      "YW4nfHx0eXBlb2YgcmVwb3J0LmNsZWFuRWRpdG9yIT09J2Jvb2xlYW4nfHwhWzksOS41LDEwLDEwLjUsMTEsMTJdLmluY2x1ZGVzKHJlcG9ydC5zaXplKSl0aHJvdyBFcnJvcignTmVwbGF0bsOpIG5hc3RhdmVuw60gdGlza3UuJyk7CiAgICBpZighZnR8fHR5cGVvZiBmdC5jb3VudCE9PSdib29sZWFuJ3x8dHlwZW9mIGZ0LmRlYWRsaW5lIT09J2Jvb2xlYW4nKXRocm93IEVycm9yKCdOZXBsYXRuw6kgbmFzdGF2ZW7DrSBGVCBwb3VrYXrFry4nKTsKICAgIGlmKCFxdWlja3x8dHlwZW9mIHF1aWNrLnRoZXJhcGlzdCE9PSdzdHJpbmcnfHwhcXVpY2sudGhlcmFwaXN0LnRyaW0oKXx8cXVpY2sudGhlcmFwaXN0Lmxlbmd0aD4yMDB8fHR5cGVvZiBxdWljay5jb2xsYXBzZWQhPT0nYm9vbGVhbid8fHR5cGVvZiBxdWljay5lbmFibGVkIT09J2Jvb2xlYW4nKXRocm93IEVycm9yKCdOZXBsYXRuw6kgbmFzdGF2ZW7DrSByeWNobMOpaG8gaGxlZMOhbsOtLicpOwogICAgcmV0dXJue3JlcG9ydDp7ZW5hYmxlZDpyZXBvcnQuZW5hYmxlZCxzaXplOnJlcG9ydC5zaXplLGNsZWFuRWRpdG9yOnJlcG9ydC5jbGVhbkVkaXRvcn0sZnQ6e2NvdW50OmZ0LmNvdW50LGRlYWRsaW5lOmZ0LmRlYWRsaW5lfSwKICAgICAgcXVpY2s6e3RoZXJhcGlzdDpxdWljay50aGVyYXBpc3QsY29sbGFwc2VkOnF1aWNrLmNvbGxhcHNlZCxlbmFibGVkOnF1aWNrLmVuYWJsZWQsZmlsdGVyOnZhbGlkYXRlUGF0aWVudFByZWZlcmVuY2VzKHF1aWNrLmZpbHRlcil9fTsKICB9CiAgZnVuY3Rp",
      "b24gcmVhZE1vZHVsZVNldHRpbmdzKHN0b3JhZ2UpewogICAgY29uc3QgZ2V0PWtleT0+e3RyeXtyZXR1cm4gc3RvcmFnZS5nZXRJdGVtKGtleSk7fWNhdGNoKF8pe3JldHVybiBudWxsO319OwogICAgY29uc3QganNvbj1rZXk9Pnt0cnl7cmV0dXJuIEpTT04ucGFyc2UoZ2V0KGtleSl8fCdudWxsJyk7fWNhdGNoKF8pe3JldHVybiBudWxsO319OwogICAgbGV0IHJlcG9ydD17ZW5hYmxlZDp0cnVlLHNpemU6MTAuNSxjbGVhbkVkaXRvcjp0cnVlfSxmdD17Y291bnQ6dHJ1ZSxkZWFkbGluZTp0cnVlfSxxdWljaz17dGhlcmFwaXN0OidfX2FsbF9fJyxjb2xsYXBzZWQ6ZmFsc2UsZW5hYmxlZDp0cnVlLGZpbHRlcjp7ZGF5czpbMCwxLDIsMyw0LDUsNl0sZnJvbTonJyx0bzonJ319OwogICAgY29uc3Qgcj1qc29uKE1PRFVMRV9LRVlTLnJlcG9ydCksZj1qc29uKE1PRFVMRV9LRVlTLmZ0KSxxPWpzb24oTU9EVUxFX0tFWVMuZmlsdGVyKSxpZD1nZXQoTU9EVUxFX0tFWVMudGhlcmFwaXN0KTsKICAgIGlmKHImJnR5cGVvZiByLmVuYWJsZWQ9PT0nYm9vbGVhbicmJls5LDkuNSwxMCwxMC41LDExLDEyXS5pbmNsdWRlcyhyLnNpemUpKXJlcG9ydD17ZW5hYmxlZDpyLmVuYWJsZWQsc2l6ZTpyLnNpemUsY2xlYW5FZGl0b3I6ci5jbGVhbkVkaXRvciE9PWZhbHNlfTsKICAgIGlmKGYmJnR5cGVvZiBmLmNvdW50PT09J2Jvb2xlYW4nJiZ0eXBlb2YgZi5kZWFkbGluZT09PSdib29sZWFuJylmdD17Y291bnQ6Zi5jb3VudCxkZWFkbGluZTpmLmRlYWRsaW5lfTsKICAg",
      "IGlmKHR5cGVvZiBpZD09PSdzdHJpbmcnJiZpZC50cmltKCkmJmlkLmxlbmd0aDw9MjAwKXF1aWNrLnRoZXJhcGlzdD1pZDsKICAgIHF1aWNrLmNvbGxhcHNlZD1nZXQoTU9EVUxFX0tFWVMuY29sbGFwc2VkKT09PScxJztxdWljay5lbmFibGVkPWdldChNT0RVTEVfS0VZUy5lbmFibGVkKSE9PScwJzsKICAgIGlmKHEpdHJ5e3F1aWNrLmZpbHRlcj12YWxpZGF0ZVBhdGllbnRQcmVmZXJlbmNlcyhxKTt9Y2F0Y2goXyl7fQogICAgcmV0dXJuIHZhbGlkYXRlTW9kdWxlU2V0dGluZ3Moe3JlcG9ydCxmdCxxdWlja30pOwogIH0KICBmdW5jdGlvbiBtb2R1bGVTZXR0aW5nRW50cmllcyhpbnB1dCl7CiAgICBjb25zdCBtPXZhbGlkYXRlTW9kdWxlU2V0dGluZ3MoaW5wdXQpOwogICAgcmV0dXJuW1tNT0RVTEVfS0VZUy5yZXBvcnQsSlNPTi5zdHJpbmdpZnkobS5yZXBvcnQpXSxbTU9EVUxFX0tFWVMuZnQsSlNPTi5zdHJpbmdpZnkobS5mdCldLFtNT0RVTEVfS0VZUy50aGVyYXBpc3QsbS5xdWljay50aGVyYXBpc3RdLAogICAgICBbTU9EVUxFX0tFWVMuY29sbGFwc2VkLG0ucXVpY2suY29sbGFwc2VkPycxJzonMCddLFtNT0RVTEVfS0VZUy5lbmFibGVkLG0ucXVpY2suZW5hYmxlZD8nMSc6JzAnXSxbTU9EVUxFX0tFWVMuZmlsdGVyLEpTT04uc3RyaW5naWZ5KG0ucXVpY2suZmlsdGVyKV1dOwogIH0KICBmdW5jdGlvbiB3cml0ZVNldHRpbmdzQXRvbWljYWxseShzdG9yYWdlLGVudHJpZXMpewogICAgY29uc3QgYmVmb3JlPWVudHJpZXMubWFwKChba2V5XSk9",
      "PltrZXksc3RvcmFnZS5nZXRJdGVtKGtleSldKTsKICAgIHRyeXtmb3IoY29uc3QgW2tleSx2YWx1ZV1vZiBlbnRyaWVzKXN0b3JhZ2Uuc2V0SXRlbShrZXksdmFsdWUpO30KICAgIGNhdGNoKGUpe2Zvcihjb25zdCBba2V5LHZhbHVlXW9mIGJlZm9yZSl0cnl7aWYodmFsdWU9PT1udWxsKXN0b3JhZ2UucmVtb3ZlSXRlbShrZXkpO2Vsc2Ugc3RvcmFnZS5zZXRJdGVtKGtleSx2YWx1ZSk7fWNhdGNoKF8pe30KICAgICAgdGhyb3cgRXJyb3IoJ0ltcG9ydCBzZSBuZXBvZGHFmWlsbyB1bG/Fvml0LiBaa29udHJvbHVqdGUgw7psb8W+acWhdMSbIHByb2hsw63FvmXEjWUuJyk7fQogIH0KICBmdW5jdGlvbiByZWNvdmVyU3RvcmVkUHJlZmVyZW5jZXMocmF3KXsKICAgIGxldCBzdG9yZWQ7CiAgICB0cnl7c3RvcmVkPUpTT04ucGFyc2UocmF3fHwne30nKTt9Y2F0Y2goXyl7cmV0dXJue3NldHRpbmdzOnZhbGlkYXRlUHJlZmVyZW5jZXMoe30pLHdhcm5pbmc6J1Vsb8W+ZW7DqSBuYXN0YXZlbsOtIGplIHBvxaFrb3plbsOpLiBPdsSbxZl0ZSB6ZWptw6luYSBibG9rYWNlIHBvcmFkIGEgb2Jub3Z0ZSB6w6Fsb2h1Lid9O30KICAgIGlmKCFzdG9yZWR8fHR5cGVvZiBzdG9yZWQhPT0nb2JqZWN0J3x8QXJyYXkuaXNBcnJheShzdG9yZWQpKXJldHVybntzZXR0aW5nczp2YWxpZGF0ZVByZWZlcmVuY2VzKHt9KSx3YXJuaW5nOidVbG/FvmVuw6kgbmFzdGF2ZW7DrSBqZSBwb8Wha296ZW7DqS4gT3bEm8WZdGUgYmxva2FjZSBwb3JhZC4nfTsKICAgIGlmKCFPYmplY3Qu",
      "aGFzT3duKHN0b3JlZCwncmFuZ2VFeHBhbmRlZCcpJiZzdG9yZWQuZGF5cz09PTQwKXN0b3JlZC5kYXlzPTkwOwogICAgdHJ5e3JldHVybntzZXR0aW5nczp2YWxpZGF0ZVByZWZlcmVuY2VzKHN0b3JlZCksd2FybmluZzonJ307fWNhdGNoKF8pe30KICAgIGNvbnN0IHJlY292ZXJlZD17fSxpbnZhbGlkPVtdOwogICAgZm9yKGNvbnN0IGtleSBvZiBPYmplY3Qua2V5cyhQTFVTX0RFRkFVTFRTKSl7CiAgICAgIGlmKCFPYmplY3QuaGFzT3duKHN0b3JlZCxrZXkpKWNvbnRpbnVlOwogICAgICB0cnl7cmVjb3ZlcmVkW2tleV09dmFsaWRhdGVQcmVmZXJlbmNlcyh7W2tleV06c3RvcmVkW2tleV19KVtrZXldO30KICAgICAgY2F0Y2goXyl7CiAgICAgICAgaW52YWxpZC5wdXNoKGtleSk7CiAgICAgICAgaWYoa2V5PT09J21lZXRpbmdCbG9ja3MnJiZBcnJheS5pc0FycmF5KHN0b3JlZFtrZXldKSl7CiAgICAgICAgICBjb25zdCB2YWxpZD1bXTsKICAgICAgICAgIGZvcihjb25zdCByb3cgb2Ygc3RvcmVkW2tleV0uc2xpY2UoMCwxMDApKXRyeXtjb25zdCBiPXZhbGlkYXRlTWVldGluZ0Jsb2Nrcyhbcm93XSlbMF07aWYoIXZhbGlkLnNvbWUoeD0+eC5pZD09PWIuaWQpKXZhbGlkLnB1c2goYik7fWNhdGNoKF8pe30KICAgICAgICAgIHJlY292ZXJlZC5tZWV0aW5nQmxvY2tzPXZhbGlkOwogICAgICAgIH0KICAgICAgfQogICAgfQogICAgY29uc3Qgd2FybmluZz1pbnZhbGlkLmxlbmd0aD8nTmFzdGF2ZW7DrSBvYnNhaG92YWxvIG5lcGxhdG7DqSBwb2xvxb5r",
      "eTogJytpbnZhbGlkLmpvaW4oJywgJykrJy4gUGxhdG7DqSBob2Rub3R5IGEgcGxhdG7DqSBibG9rYWNlIGJ5bHkgemFjaG92w6FueS4gWmtvbnRyb2x1anRlIGJsb2thY2UvaW1wb3J0IHrDoWxvaHkuJzonU3RhcsWhw60gbmVibyBuZXpuw6Ftw6kgcG9sb8W+a3kgYnlseSBiZXpwZcSNbsSbIHZ5bmVjaMOhbnkuJzsKICAgIHJldHVybntzZXR0aW5nczp2YWxpZGF0ZVByZWZlcmVuY2VzKHJlY292ZXJlZCksd2FybmluZ307CiAgfQoKICBmdW5jdGlvbiB2YWxpZGF0ZUJ1bmRsZShib2R5KSB7CiAgICBpZiAoIWJvZHkgfHwgYm9keS5hcHAgIT09ICdGeXppb24rJyB8fCBib2R5LnNjaGVtYSAhPT0gMSkgdGhyb3cgRXJyb3IoJ1Z5YmVydGUgZXhwb3J0IG5hc3RhdmVuw60gRnl6aW9uKy4nKTsKICAgIGlmICghQXJyYXkuaXNBcnJheShib2R5LmhpZGRlblRoZXJhcGlzdElkcykgfHwgYm9keS5oaWRkZW5UaGVyYXBpc3RJZHMubGVuZ3RoPjEwMDAgfHwKICAgICAgYm9keS5oaWRkZW5UaGVyYXBpc3RJZHMuc29tZShpZD0+dHlwZW9mIGlkIT09J3N0cmluZyd8fCFpZHx8aWQubGVuZ3RoPjIwMCkpIHRocm93IEVycm9yKCdOZXBsYXRuw70gc2V6bmFtIHRlcmFwZXV0xa8uJyk7CiAgICByZXR1cm4ge3NldHRpbmdzOnZhbGlkYXRlUHJlZmVyZW5jZXMoYm9keS5zZXR0aW5ncyksIGhpZGRlblRoZXJhcGlzdElkczpbLi4ubmV3IFNldChib2R5LmhpZGRlblRoZXJhcGlzdElkcyldLG1vZHVsZVNldHRpbmdzOmJvZHkubW9kdWxlU2V0dGluZ3M9PT11bmRlZmlu",
      "ZWQ/bnVsbDp2YWxpZGF0ZU1vZHVsZVNldHRpbmdzKGJvZHkubW9kdWxlU2V0dGluZ3MpfTsKICB9CiAgLy8gUmVhZCBhc3NpZ25lZCB0YWdzIG9ubHk7IGV2ZW50IHRpdGxlcyBhbmQgbm90ZXMgbXVzdCBuZXZlciB0cmlnZ2VyIGhpZ2hsaWdodGluZy4KICBmdW5jdGlvbiBoYXNDYXNoVGFnKGV2ZW50KSB7CiAgICBjb25zdCBjYXNoID0gdGFnID0+IHR5cGVvZiB0YWc/Lm5hbWUgPT09ICdzdHJpbmcnICYmIHRhZy5uYW1lLm5vcm1hbGl6ZSgnTkZDJykudHJpbSgpLnRvTG9jYWxlVXBwZXJDYXNlKCdjcy1DWicpID09PSAnS0XFoCc7CiAgICBpZiAoWy4uLmV2ZW50LnF1ZXJ5U2VsZWN0b3JBbGwoJy50YWctcGlsbF9fdGV4dCcpXS5zb21lKG5vZGUgPT4gY2FzaCh7bmFtZTpub2RlLnRleHRDb250ZW50fSkpKSByZXR1cm4gdHJ1ZTsKICAgIC8vIFRhZ3NMaXN0IG1heSBjb2xsYXBzZSB0YWdzIGJlaGluZCArTi4gUmVhZCBpdHMgZXhpc3RpbmcgVnVlIHByb3BzIHdpdGhvdXQgZmV0Y2hpbmcgb3IgY2hhbmdpbmcgdGhlbS4KICAgIGZvciAoY29uc3Qgbm9kZSBvZiBldmVudC5xdWVyeVNlbGVjdG9yQWxsKCcub2JqZWN0LXRhZ3MsLnRhZ3MtbGlzdCcpKSB7CiAgICAgIGxldCBjb21wb25lbnQ9bm9kZS5fX3Z1ZVBhcmVudENvbXBvbmVudDsKICAgICAgZm9yKGxldCBkZXB0aD0wO2NvbXBvbmVudCYmZGVwdGg8NDtkZXB0aCsrLGNvbXBvbmVudD1jb21wb25lbnQucGFyZW50KXsKICAgICAgICBjb25zdCBwcm9wcz1jb21wb25lbnQucHJvcHM7CiAgICAg",
      "ICAgaWYoQXJyYXkuaXNBcnJheShwcm9wcz8udGFncykmJnByb3BzLnRhZ3Muc29tZShjYXNoKSlyZXR1cm4gdHJ1ZTsKICAgICAgICBpZihBcnJheS5pc0FycmF5KHByb3BzPy50YWdTb3VyY2VzKSYmcHJvcHMudGFnU291cmNlcy5zb21lKHNvdXJjZT0+QXJyYXkuaXNBcnJheShzb3VyY2U/LnRhZ3MpJiZzb3VyY2UudGFncy5zb21lKGNhc2gpKSlyZXR1cm4gdHJ1ZTsKICAgICAgfQogICAgfQogICAgcmV0dXJuIGZhbHNlOwogIH0KICBmdW5jdGlvbiBpbnN1cmFuY2VDb2RlKHZhbHVlKXsKICAgIGNvbnN0IHM9U3RyaW5nKHZhbHVlfHwnJykubm9ybWFsaXplKCdORkQnKS5yZXBsYWNlKC9bXHUwMzAwLVx1MDM2Zl0vZywnJykudG9Mb3dlckNhc2UoKS5yZXBsYWNlKC9bXmEtejAtOV0rL2csJyAnKS50cmltKCk7CiAgICBjb25zdCBydWxlcz1bWycxMTEnLC9cYnZ6cFxifFxidnNlb2JlY25hIHpkcmF2b3RuaSBwb2ppc3Rvdm5hXGIvXSxbJzIwMScsL1xidm96cFxifFxidm9qZW5za2FcYi9dLFsnMjA1JywvXGJjcHpwXGJ8XGJjZXNrYSBwcnVteXNsb3ZhXGIvXSxbJzIwNycsL1xib3pwXGJ8XGJvYm9yb3ZhXGIvXSxbJzIwOScsL1xienBzXGJ8XGJza29kYVxiL10sWycyMTEnLC9cYnpwbXYoPzpjcik/XGJ8XGJ6cCBtdig/OiBjcik/XGJ8XGJtaW5pc3RlcnN0dmEgdm5pdHJhXGIvXSxbJzIxMycsL1xicmJwXGJ8XGJyZXZpcm5pIGJyYXRyIHNrYVxifFxicmV2aXJuaSBicmF0ciBza2EgcG9rbGFkbmFcYnxcYnJldmlybmkgYnJhdHJza2FcYi9dXTsK",
      "ICAgIGNvbnN0IG1hdGNoZXM9cnVsZXMuZmlsdGVyKChbY29kZSxwYXR0ZXJuXSk9PnBhdHRlcm4udGVzdChzKXx8bmV3IFJlZ0V4cCgnKD86XnwgKScrY29kZSsnKD86IHwkKScpLnRlc3QocykpOwogICAgcmV0dXJuIG1hdGNoZXMubGVuZ3RoPT09MT9tYXRjaGVzWzBdWzBdOm51bGw7CiAgfQogIGNvbnN0IGluc3VyYW5jZUVkaXRzPW5ldyBNYXAoKTsKICBmdW5jdGlvbiBzeW5jSW5zdXJhbmNlQ29kZXMoc2V0dGluZ3Msc2NvcGU9ZG9jdW1lbnQpewogICAgY29uc3QgY2VsbHM9bmV3IFNldCgpOwogICAgaWYoc2V0dGluZ3MuaW5zdXJhbmNlQ29kZXMmJi9eXC9wYXRpZW50c1wvPyQvLnRlc3QobG9jYXRpb24ucGF0aG5hbWUpKXsKICAgICAgZm9yKGNvbnN0IHRhYmxlIG9mIHNjb3BlLnF1ZXJ5U2VsZWN0b3JBbGwoJ3RhYmxlJykpewogICAgICAgIGNvbnN0IGhlYWRlcnM9Wy4uLnRhYmxlLnF1ZXJ5U2VsZWN0b3JBbGwoJ3RoZWFkIHRyOmxhc3QtY2hpbGQgdGgnKV07CiAgICAgICAgY29uc3QgaGVhZGVyPWhlYWRlcnMuZmluZChoPT4vXnBvamlzdG92big/OmF8eSkkLy50ZXN0KGgudGV4dENvbnRlbnQubm9ybWFsaXplKCdORkQnKS5yZXBsYWNlKC9bXHUwMzAwLVx1MDM2Zl0vZywnJykudHJpbSgpLnRvTG93ZXJDYXNlKCkpKTsKICAgICAgICBpZighaGVhZGVyKWNvbnRpbnVlOwogICAgICAgIGZvcihjb25zdCByb3cgb2YgdGFibGUucXVlcnlTZWxlY3RvckFsbCgndGJvZHkgdHInKSl7Y29uc3QgY2VsbD1yb3cuY2VsbHNbaGVhZGVyLmNlbGxJ",
      "bmRleF07aWYoY2VsbCYmY2VsbC5jb2xTcGFuPT09MSljZWxscy5hZGQoY2VsbCk7fQogICAgICB9CiAgICB9CiAgICBmb3IoY29uc3QgW2NlbGwsZWRpdF0gb2YgaW5zdXJhbmNlRWRpdHMpewogICAgICBpZihjZWxscy5oYXMoY2VsbCkmJmVkaXQubm9kZS5pc0Nvbm5lY3RlZCYmY2VsbC5jb250YWlucyhlZGl0Lm5vZGUpJiZlZGl0Lm5vZGUuZGF0YT09PWVkaXQuY29kZSYmY2VsbC50ZXh0Q29udGVudC50cmltKCk9PT1lZGl0LmNvZGUpY29udGludWU7CiAgICAgIGlmKGVkaXQubm9kZS5kYXRhPT09ZWRpdC5jb2RlJiZjZWxsLmNvbnRhaW5zKGVkaXQubm9kZSkpZWRpdC5ub2RlLmRhdGE9ZWRpdC5vcmlnaW5hbDsKICAgICAgaWYoY2VsbC5nZXRBdHRyaWJ1dGUoJ3RpdGxlJyk9PT1lZGl0LmxhYmVsKXtpZihlZGl0LnRpdGxlPT09bnVsbCljZWxsLnJlbW92ZUF0dHJpYnV0ZSgndGl0bGUnKTtlbHNlIGNlbGwuc2V0QXR0cmlidXRlKCd0aXRsZScsZWRpdC50aXRsZSk7fQogICAgICBpbnN1cmFuY2VFZGl0cy5kZWxldGUoY2VsbCk7CiAgICB9CiAgICBmb3IoY29uc3QgY2VsbCBvZiBjZWxscyl7CiAgICAgIGlmKGluc3VyYW5jZUVkaXRzLmhhcyhjZWxsKXx8Y2VsbC5xdWVyeVNlbGVjdG9yKCdpbnB1dCxzZWxlY3QsdGV4dGFyZWEsYnV0dG9uLGEsW2NvbnRlbnRlZGl0YWJsZT10cnVlXScpKWNvbnRpbnVlOwogICAgICBjb25zdCB3YWxrZXI9Y2VsbC5vd25lckRvY3VtZW50LmNyZWF0ZVRyZWVXYWxrZXIoY2VsbCw0KSxub2Rlcz1bXTtsZXQgbm9k",
      "ZTsKICAgICAgd2hpbGUoKG5vZGU9d2Fsa2VyLm5leHROb2RlKCkpKWlmKG5vZGUuZGF0YS50cmltKCkpbm9kZXMucHVzaChub2RlKTsKICAgICAgaWYobm9kZXMubGVuZ3RoIT09MSljb250aW51ZTsKICAgICAgbm9kZT1ub2Rlc1swXTtjb25zdCBvcmlnaW5hbD1ub2RlLmRhdGEsbGFiZWw9b3JpZ2luYWwudHJpbSgpLGNvZGU9aW5zdXJhbmNlQ29kZShsYWJlbCk7CiAgICAgIGlmKCFjb2RlfHxsYWJlbD09PWNvZGUpY29udGludWU7CiAgICAgIGluc3VyYW5jZUVkaXRzLnNldChjZWxsLHtub2RlLG9yaWdpbmFsLGxhYmVsLGNvZGUsdGl0bGU6Y2VsbC5nZXRBdHRyaWJ1dGUoJ3RpdGxlJyl9KTsKICAgICAgY2VsbC5zZXRBdHRyaWJ1dGUoJ3RpdGxlJyxsYWJlbCk7bm9kZS5kYXRhPWNvZGU7CiAgICB9CiAgfQogIGZ1bmN0aW9uIHN5bmNDYXNoRXZlbnRzKHNldHRpbmdzLCBzY29wZT1kb2N1bWVudCkgewogICAgZm9yKGNvbnN0IGV2ZW50IG9mIHNjb3BlLnF1ZXJ5U2VsZWN0b3JBbGwoJy5mYy1ldmVudCcpKXsKICAgICAgY29uc3QgbWFya2VkPXNldHRpbmdzLmNhc2hIaWdobGlnaHQmJmhhc0Nhc2hUYWcoZXZlbnQpOwogICAgICBpZihldmVudC5jbGFzc0xpc3QuY29udGFpbnMoJ2Z5emlvbi1wbHVzLWNhc2gtZXZlbnQnKSE9PW1hcmtlZClldmVudC5jbGFzc0xpc3QudG9nZ2xlKCdmeXppb24tcGx1cy1jYXNoLWV2ZW50JyxtYXJrZWQpOwogICAgfQogIH0KICAvLyBDbGllbnQgdmlzaXRzOiBvbmx5IGluc3BlY3QgdmlzaWJsZSB2aXNpdCB0YWJs",
      "ZXMsIG5ldmVyIG1vZGlmeSBzZXJ2ZXIgZGF0YS4KICBmdW5jdGlvbiB2aXNpdFJvd1RpbWUodGV4dCwgbm93PURhdGUubm93KCkpIHsKICAgIGNvbnN0IG09U3RyaW5nKHRleHQpLm1hdGNoKC9cYihcZHsxLDJ9KVwuXHMqKFxkezEsMn0pXC5ccyooXGR7NH0pXGJ8XGIoXGR7NH0pLShcZHsyfSktKFxkezJ9KVxiLyk7CiAgICBpZighbSlyZXR1cm4gbnVsbDsKICAgIGNvbnN0IGRhdGU9bVs0XT9gJHttWzRdfS0ke21bNV19LSR7bVs2XX1gOmAke21bM119LSR7bVsyXS5wYWRTdGFydCgyLCcwJyl9LSR7bVsxXS5wYWRTdGFydCgyLCcwJyl9YDsKICAgIGNvbnN0IHQ9U3RyaW5nKHRleHQpLnNsaWNlKG0uaW5kZXgrbVswXS5sZW5ndGgpLm1hdGNoKC9eXHMqKD86WyzCt+KAky1dXHMqKT8oXGR7MSwyfSk6KFxkezJ9KVxiLyk7CiAgICBpZighdCYmZGF0ZTxwYXJ0cyhub3cpLmRhdGUpcmV0dXJuIG51bGw7CiAgICB0cnl7Y29uc3QgbXM9bG9jYWxNcyhkYXRlLHQ/YCR7dFsxXS5wYWRTdGFydCgyLCcwJyl9OiR7dFsyXX06MDBgOicyMzo1OTo1OScpO3JldHVybiBtcz49bm93P21zOm51bGw7fWNhdGNoKF8pe3JldHVybiBudWxsO30KICB9CiAgZnVuY3Rpb24gbmVhcmVzdFZpc2l0Um93KHJvd3Msbm93PURhdGUubm93KCkpIHsKICAgIGxldCBiZXN0PW51bGw7CiAgICBmb3IoY29uc3Qgcm93IG9mIHJvd3MpewogICAgICBjb25zdCB0ZXh0PXJvdy50ZXh0Q29udGVudHx8Jyc7CiAgICAgIGlmKC9cYig/OnpydcWhZW5bw6HDqcO9YW95XT98c3Rvcm5vdsOh",
      "blvDocOpw71hb3ldP3xuZWRvc3RhdmlsW2FhXT98bmVwxZlpxaFlbHxuZXDFmWnFoWxhKVxiL2l1LnRlc3QodGV4dC5ub3JtYWxpemUoJ05GQycpKSB8fCAvenJ1xaFlbnxzdG9ybm92w6FuL2kudGVzdCh0ZXh0KSljb250aW51ZTsKICAgICAgY29uc3QgY2VsbHM9Wy4uLnJvdy5xdWVyeVNlbGVjdG9yQWxsKCd0ZCxbcm9sZT0iY2VsbCJdJyldOwogICAgICBjb25zdCB0aW1lPXZpc2l0Um93VGltZShjZWxscy5tYXAoYz0+Yy5pbm5lclRleHR8fGMudGV4dENvbnRlbnQpLmpvaW4oJyAnKSxub3cpOwogICAgICBpZih0aW1lIT09bnVsbCYmKCFiZXN0fHx0aW1lPGJlc3QudGltZSkpYmVzdD17cm93LHRpbWV9OwogICAgfQogICAgcmV0dXJuIGJlc3Q/LnJvd3x8bnVsbDsKICB9CiAgZnVuY3Rpb24gaW5zdGFsbE5lYXJlc3RWaXNpdChnZXRTZXR0aW5ncyl7CiAgICBjb25zdCBjbHM9J2Z5emlvbi1wbHVzLW5lYXJlc3QtdmlzaXQnO2xldCBjb250ZXh0PScnLG1hcmtlZD1udWxsLHF1ZXVlZD1mYWxzZSxqb2I9MCxzdGFydGVkPWZhbHNlLGludGVybmFsPWZhbHNlLCBydW5uaW5nPWZhbHNlLCBibG9ja2VkPWZhbHNlLCBmb3VuZFRpbWU9bnVsbDsKICAgIGNvbnN0IHN0eWxlPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3N0eWxlJyk7c3R5bGUudGV4dENvbnRlbnQ9YC4ke2Nsc30+dGQsLiR7Y2xzfT5bcm9sZT0iY2VsbCJde2JhY2tncm91bmQ6I2UyZjVlOSFpbXBvcnRhbnQ7Y29sb3I6IzE2M2QyYiFpbXBvcnRhbnR9LiR7Y2xzfT46Zmlyc3QtY2hpbGR7",
      "Ym94LXNoYWRvdzppbnNldCA0cHggMCAjMjQ5NjVhfWA7ZG9jdW1lbnQuaGVhZC5hcHBlbmQoc3R5bGUpOwogICAgY29uc3QgdmlzaWJsZT1uPT4hIW4/LmdldENsaWVudFJlY3RzKCkubGVuZ3RoJiZnZXRDb21wdXRlZFN0eWxlKG4pLnZpc2liaWxpdHkhPT0naGlkZGVuJyYmIW4uY2xvc2VzdCgnW2FyaWEtaGlkZGVuPSJ0cnVlIl0sIFtoaWRkZW5dJyk7CiAgICBjb25zdCBjbGVhbj10PT5TdHJpbmcodHx8JycpLnRyaW0oKS5ub3JtYWxpemUoJ05GRCcpLnJlcGxhY2UoL1tcdTAzMDAtXHUwMzZmXS9nLCcnKS50b0xvd2VyQ2FzZSgpOwogICAgZnVuY3Rpb24gYWN0aXZlKCl7CiAgICAgIGNvbnN0IHBhdGllbnQ9cGF0aWVudENhcmRLZXkobG9jYXRpb24ucGF0aG5hbWUpO2lmKCFwYXRpZW50fHwvXC9uZXdcLz8kLy50ZXN0KGxvY2F0aW9uLnBhdGhuYW1lKSlyZXR1cm4gJyc7CiAgICAgIGNvbnN0IHRhYj1bLi4uZG9jdW1lbnQucXVlcnlTZWxlY3RvckFsbCgnW3JvbGU9InRhYiJdLC5xLXRhYixhJyldLmZpbmQobj0+dmlzaWJsZShuKSYmY2xlYW4obi50ZXh0Q29udGVudCk9PT0nbmF2c3RldnknJiZuLm1hdGNoZXMoJ1thcmlhLXNlbGVjdGVkPSJ0cnVlIl0sLnEtdGFiLS1hY3RpdmUsLnJvdXRlci1saW5rLWFjdGl2ZSxbYXJpYS1jdXJyZW50PSJwYWdlIl0nKSk7CiAgICAgIHJldHVybiAodGFifHwvXC8oPzp2aXNpdHN8YXBwb2ludG1lbnRzKVwvPyQvaS50ZXN0KGxvY2F0aW9uLnBhdGhuYW1lKSk/cGF0aWVudDonJzsKICAgIH0KICAgIGZ1bmN0",
      "aW9uIHRhYmxlKCl7Y29uc3QgdHM9Wy4uLmRvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGwoJ3RhYmxlLFtyb2xlPSJ0YWJsZSJdLFtyb2xlPSJncmlkIl0nKV0uZmlsdGVyKHZpc2libGUpLmZpbHRlcih0PT57Y29uc3QgaD1jbGVhbihbLi4udC5xdWVyeVNlbGVjdG9yQWxsKCd0aCxbcm9sZT0iY29sdW1uaGVhZGVyIl0nKV0ubWFwKG49Pm4udGV4dENvbnRlbnQpLmpvaW4oJyAnKSk7cmV0dXJuIC9kYXR1bXx0ZXJtaW58Y2FzfHphY2F0ZWsvLnRlc3QoaCkmJi90ZXJhcGV1dHxzbHV6YmF8bmF2c3RldnxzdGF2fG1pc3Rub3N0fHZ5a29uLy50ZXN0KGgpO30pO3JldHVybiB0cy5sZW5ndGg9PT0xP3RzWzBdOm51bGw7fQogICAgZnVuY3Rpb24gcm93cyh0KXtyZXR1cm4gWy4uLnQucXVlcnlTZWxlY3RvckFsbCgndGJvZHkgdHIsW3JvbGU9InJvdyJdJyldLmZpbHRlcihyPT52aXNpYmxlKHIpJiZyLnF1ZXJ5U2VsZWN0b3IoJ3RkLFtyb2xlPSJjZWxsIl0nKSk7fQogICAgZnVuY3Rpb24gcm93VGV4dChyKXtyZXR1cm4gWy4uLnIucXVlcnlTZWxlY3RvckFsbCgndGQsW3JvbGU9ImNlbGwiXScpXS5tYXAoYz0+Yy5pbm5lclRleHR8fGMudGV4dENvbnRlbnQpLmpvaW4oJyAnKTt9CiAgICBmdW5jdGlvbiBwYWdlcih0KXsKICAgICAgZm9yKGxldCByb290PXQucGFyZW50RWxlbWVudCxkZXB0aD0wO3Jvb3QmJmRlcHRoPDg7cm9vdD1yb290LnBhcmVudEVsZW1lbnQsZGVwdGgrKyl7CiAgICAgICAgY29uc3Qgbm9kZXM9Wy4uLnJvb3QucXVlcnlTZWxlY3RvckFs",
      "bCgnc3BhbixkaXYscCcpXS5maWx0ZXIobj0+dmlzaWJsZShuKSYmL15ccypcZCtccypcL1xzKlxkK1xzKiQvLnRlc3Qobi50ZXh0Q29udGVudCkpOwogICAgICAgIGZvcihjb25zdCBuIG9mIG5vZGVzKXtjb25zdCBtPW4udGV4dENvbnRlbnQubWF0Y2goLyhcZCspXHMqXC9ccyooXGQrKS8pO2ZvcihsZXQgcD1uLnBhcmVudEVsZW1lbnQ7cCYmcm9vdC5jb250YWlucyhwKTtwPXAucGFyZW50RWxlbWVudCl7CiAgICAgICAgICBjb25zdCBidXR0b25zPVsuLi5wLnF1ZXJ5U2VsZWN0b3JBbGwoJ2J1dHRvbixbcm9sZT0iYnV0dG9uIl0nKV0uZmlsdGVyKHZpc2libGUpO2NvbnN0IGJlZm9yZT1idXR0b25zLmZpbHRlcihiPT5iLmNvbXBhcmVEb2N1bWVudFBvc2l0aW9uKG4pJjQpLGFmdGVyPWJ1dHRvbnMuZmlsdGVyKGI9Pm4uY29tcGFyZURvY3VtZW50UG9zaXRpb24oYikmNCk7CiAgICAgICAgICBpZihiZWZvcmUubGVuZ3RoJiZhZnRlci5sZW5ndGgpcmV0dXJuIHtwYWdlOittWzFdLHRvdGFsOittWzJdLHByZXY6YmVmb3JlLmF0KC0xKSxuZXh0OmFmdGVyWzBdLHJvb3Q6cCxzY29wZTpyb290fTtpZihwPT09cm9vdClicmVhazsKICAgICAgICB9fQogICAgICB9cmV0dXJuIG51bGw7CiAgICB9CiAgICBmdW5jdGlvbiBjbGVhcigpe2lmKG1hcmtlZCl7bWFya2VkLmNsYXNzTGlzdC5yZW1vdmUoY2xzKTttYXJrZWQucmVtb3ZlQXR0cmlidXRlKCdkYXRhLWZ5emlvbi1uZWFyZXN0Jyk7aWYobWFya2VkLnRpdGxlPT09J05lamJsacW+xaHDrSBuw6F2xaF0",
      "xJt2YScpbWFya2VkLnJlbW92ZUF0dHJpYnV0ZSgndGl0bGUnKTt9bWFya2VkPW51bGw7fQogICAgbGV0IHBhbmVsPW51bGwsIGhpZGVUaW1lcj1udWxsOwogICAgZnVuY3Rpb24gcHJvZ3Jlc3MobWVzc2FnZSxkb25lPWZhbHNlKXsKICAgICAgY2xlYXJUaW1lb3V0KGhpZGVUaW1lcik7CiAgICAgIGlmKCFwYW5lbCl7cGFuZWw9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnZGl2Jyk7cGFuZWwuc3R5bGUuY3NzVGV4dD0ncG9zaXRpb246Zml4ZWQ7dG9wOjc2cHg7cmlnaHQ6MjBweDt6LWluZGV4OjIxNDc0ODM2NDA7d2lkdGg6MjgwcHg7cGFkZGluZzoxMnB4IDE0cHg7YmFja2dyb3VuZDojZmZmO2NvbG9yOiMxOTQ0Mzg7Ym9yZGVyOjFweCBzb2xpZCAjYjhkOWNiO2JvcmRlci1yYWRpdXM6OXB4O2JveC1zaGFkb3c6MCA0cHggMThweCAjMDAwMjtmb250OjEzcHggc3lzdGVtLXVpJztwYW5lbC5pbm5lckhUTUw9JzxkaXYgc3R5bGU9ImRpc3BsYXk6ZmxleDthbGlnbi1pdGVtczpjZW50ZXI7Z2FwOjhweCI+PHNwYW4gZGF0YS1tZXNzYWdlIHN0eWxlPSJmbGV4OjEiPjwvc3Bhbj48YnV0dG9uIHR5cGU9ImJ1dHRvbiIgc3R5bGU9ImJvcmRlcjowO2JhY2tncm91bmQ6dHJhbnNwYXJlbnQ7Y29sb3I6aW5oZXJpdDtjdXJzb3I6cG9pbnRlcjtmb250LXNpemU6MThweCIgYXJpYS1sYWJlbD0iWmFzdGF2aXQgaGxlZMOhbsOtIj7DlzwvYnV0dG9uPjwvZGl2Pjxwcm9ncmVzcyBzdHlsZT0id2lkdGg6MTAwJTtoZWlnaHQ6OHB4O2FjY2VudC1jb2xvcjojMjQ5NjVh",
      "O21hcmdpbi10b3A6OHB4Ij48L3Byb2dyZXNzPic7cGFuZWwucXVlcnlTZWxlY3RvcignYnV0dG9uJykub25jbGljaz0oKT0+e2pvYisrO3J1bm5pbmc9ZmFsc2U7YmxvY2tlZD10cnVlO2hpZGVQcm9ncmVzcygpO307ZG9jdW1lbnQuYm9keS5hcHBlbmQocGFuZWwpO30KICAgICAgcGFuZWwucXVlcnlTZWxlY3RvcignW2RhdGEtbWVzc2FnZV0nKS50ZXh0Q29udGVudD1tZXNzYWdlO2NvbnN0IGJhcj1wYW5lbC5xdWVyeVNlbGVjdG9yKCdwcm9ncmVzcycpO2lmKGRvbmUpe2Jhci5tYXg9MTtiYXIudmFsdWU9MTtoaWRlVGltZXI9c2V0VGltZW91dChoaWRlUHJvZ3Jlc3MsMjIwMCk7fWVsc2UgYmFyLnJlbW92ZUF0dHJpYnV0ZSgndmFsdWUnKTsKICAgIH0KICAgIGZ1bmN0aW9uIGhpZGVQcm9ncmVzcygpe2NsZWFyVGltZW91dChoaWRlVGltZXIpO3BhbmVsPy5yZW1vdmUoKTtwYW5lbD1udWxsO30KICAgIGNvbnN0IHNsZWVwPW1zPT5uZXcgUHJvbWlzZShyPT5zZXRUaW1lb3V0KHIsbXMpKTsKICAgIGNvbnN0IHZhbGlkPWlkPT5pZD09PWpvYiYmZ2V0U2V0dGluZ3MoKS5uZWFyZXN0VmlzaXQmJmFjdGl2ZSgpPT09Y29udGV4dDsKICAgIGNvbnN0IHNpZ25hdHVyZT10PT5yb3dzKHQpLm1hcChyb3dUZXh0KS5qb2luKCdcbicpOwogICAgYXN5bmMgZnVuY3Rpb24gbW92ZShkaXIsaWQpe2NvbnN0IHQ9dGFibGUoKSxwPXQmJnBhZ2VyKHQpO2lmKCFwfHwhdmFsaWQoaWQpKXJldHVybiBmYWxzZTtjb25zdCBiPXBbZGlyXSx0YXJnZXQ9cC5wYWdlKyhkaXI9",
      "PT0nbmV4dCc/MTotMSksb2xkPXNpZ25hdHVyZSh0KTtpZighYnx8Yi5kaXNhYmxlZHx8Yi5nZXRBdHRyaWJ1dGUoJ2FyaWEtZGlzYWJsZWQnKT09PSd0cnVlJylyZXR1cm4gZmFsc2U7CiAgICAgIGludGVybmFsPXRydWU7dHJ5e2IuY2xpY2soKTt9ZmluYWxseXtpbnRlcm5hbD1mYWxzZTt9CiAgICAgIGxldCBsYXN0PScnLHN0YWJsZT0wO2ZvcihsZXQgaT0wO2k8MTAwJiZ2YWxpZChpZCk7aSsrKXthd2FpdCBzbGVlcCg1MCk7Y29uc3QgbnQ9dGFibGUoKSxucD1udCYmcGFnZXIobnQpO2lmKCFudHx8bnA/LnBhZ2UhPT10YXJnZXR8fG50LmNsb3Nlc3QoJ1thcmlhLWJ1c3k9InRydWUiXScpKWNvbnRpbnVlO2NvbnN0IHM9c2lnbmF0dXJlKG50KTtpZighc3x8cz09PW9sZCl7c3RhYmxlPTA7Y29udGludWU7fWlmKHM9PT1sYXN0KXN0YWJsZSsrO2Vsc2V7bGFzdD1zO3N0YWJsZT0wO31pZihzdGFibGU+PTEpcmV0dXJuIHRydWU7fXJldHVybiBmYWxzZTsKICAgIH0KICAgIC8vIEluY3JlYXNlIHBhZ2Ugc2l6ZSB0aHJvdWdoIHRoZSBuYXRpdmUgY29udHJvbCwgaWYgdGhlIHRhYmxlIGV4cG9zZXMgb25lLgogICAgYXN5bmMgZnVuY3Rpb24gZXhwYW5kUGFnZShpZCl7CiAgICAgIGNvbnN0IHQ9dGFibGUoKSxwPXQmJnBhZ2VyKHQpO2lmKCFwfHxwLnRvdGFsPD0xKXJldHVybiBmYWxzZTsKICAgICAgY29uc3QgY29udHJvbHM9Wy4uLnAuc2NvcGUucXVlcnlTZWxlY3RvckFsbCgnc2VsZWN0LFtyb2xlPSJjb21ib2JveCJdLC5xLXNlbGVjdCwudi1zZWxl",
      "Y3QsW2FyaWEtaGFzcG9wdXA9Imxpc3Rib3giXScpXS5maWx0ZXIobj0+dmlzaWJsZShuKSYmbi5jb21wYXJlRG9jdW1lbnRQb3NpdGlvbihwLnByZXYpJjQpOwogICAgICBjb25zdCBjb250cm9sPWNvbnRyb2xzLmZpbmQobj0+bi5tYXRjaGVzKCdzZWxlY3QnKT8gWy4uLm4ub3B0aW9uc10uZmlsdGVyKG89Pi9eXGQrJC8udGVzdChvLnRleHRDb250ZW50LnRyaW0oKSkpLmxlbmd0aD49MjovXlxzKlxkK1xzKig/OmFycm93X2Ryb3BfZG93bnxleHBhbmRfbW9yZSk/XHMqJC8udGVzdChuLmlubmVyVGV4dHx8bi50ZXh0Q29udGVudCkpOwogICAgICBpZighY29udHJvbClyZXR1cm4gZmFsc2U7CiAgICAgIGNvbnN0IG9sZD1zaWduYXR1cmUodCk7bGV0IGNob3Nlbj1mYWxzZTsKICAgICAgaWYoY29udHJvbC5tYXRjaGVzKCdzZWxlY3QnKSl7Y29uc3Qgb3B0cz1bLi4uY29udHJvbC5vcHRpb25zXS5maWx0ZXIobz0+L15cZCskLy50ZXN0KG8udGV4dENvbnRlbnQudHJpbSgpKSYmIW8uZGlzYWJsZWQpO29wdHMuc29ydCgoYSxiKT0+K2IudGV4dENvbnRlbnQtK2EudGV4dENvbnRlbnQpO2lmKG9wdHNbMF0mJmNvbnRyb2wudmFsdWUhPT1vcHRzWzBdLnZhbHVlKXtjb250cm9sLnZhbHVlPW9wdHNbMF0udmFsdWU7Y29udHJvbC5kaXNwYXRjaEV2ZW50KG5ldyBFdmVudCgnY2hhbmdlJyx7YnViYmxlczp0cnVlfSkpO2Nob3Nlbj10cnVlO319CiAgICAgIGVsc2UgewogICAgICAgIGNvbnN0IHNlbGVjdG9yPSdbcm9sZT0ib3B0aW9uIl0sLnEtbWVudSAucS1p",
      "dGVtLC52LW92ZXJsYXkgLnYtbGlzdC1pdGVtJztjb25zdCBleGlzdGluZz1uZXcgU2V0KFsuLi5kb2N1bWVudC5xdWVyeVNlbGVjdG9yQWxsKHNlbGVjdG9yKV0uZmlsdGVyKHZpc2libGUpKTsKICAgICAgICBjb250cm9sLmNsaWNrKCk7bGV0IG9wdHM9W107Zm9yKGxldCBpPTA7aTwxMiYmdmFsaWQoaWQpO2krKyl7YXdhaXQgc2xlZXAoNTApO29wdHM9Wy4uLmRvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGwoc2VsZWN0b3IpXS5maWx0ZXIobj0+dmlzaWJsZShuKSYmIWV4aXN0aW5nLmhhcyhuKSYmL15cZCskLy50ZXN0KChuLmlubmVyVGV4dHx8bi50ZXh0Q29udGVudCkudHJpbSgpKSYmIW4ubWF0Y2hlcygnW2FyaWEtZGlzYWJsZWQ9InRydWUiXSwuZGlzYWJsZWQnKSk7aWYob3B0cy5sZW5ndGg+PTIpYnJlYWs7fQogICAgICAgIGlmKCF2YWxpZChpZCkpcmV0dXJuIGZhbHNlOwogICAgICAgIG9wdHMuc29ydCgoYSxiKT0+K2IudGV4dENvbnRlbnQudHJpbSgpLSthLnRleHRDb250ZW50LnRyaW0oKSk7aWYob3B0cy5sZW5ndGg+PTIpe29wdHNbMF0uY2xpY2soKTtjaG9zZW49dHJ1ZTt9ZWxzZXtjb250cm9sLmRpc3BhdGNoRXZlbnQobmV3IEtleWJvYXJkRXZlbnQoJ2tleWRvd24nLHtrZXk6J0VzY2FwZScsYnViYmxlczp0cnVlfSkpO3JldHVybiBmYWxzZTt9CiAgICAgIH0KICAgICAgaWYoIWNob3NlbilyZXR1cm4gZmFsc2U7CiAgICAgIGxldCBsYXN0PScnLHN0YWJsZT0wO2ZvcihsZXQgaT0wO2k8MzUmJnZhbGlkKGlkKTtpKyspe2F3YWl0IHNs",
      "ZWVwKDUwKTtjb25zdCBudD10YWJsZSgpLG5wPW50JiZwYWdlcihudCk7aWYoIW50fHxudC5jbG9zZXN0KCdbYXJpYS1idXN5PSJ0cnVlIl0nKSljb250aW51ZTtjb25zdCBzaWc9c2lnbmF0dXJlKG50KTtpZighc2lnfHxzaWc9PT1vbGQpY29udGludWU7aWYoc2lnPT09bGFzdClzdGFibGUrKztlbHNle2xhc3Q9c2lnO3N0YWJsZT0wO31pZihzdGFibGU+PTEpcmV0dXJuIHRydWU7fXJldHVybiBmYWxzZTsKICAgIH0KICAgIGZ1bmN0aW9uIGJvdW5kcyh0KXtjb25zdCB0aW1lcz1yb3dzKHQpLm1hcChyPT52aXNpdFJvd1RpbWUocm93VGV4dChyKSwwKSk7aWYoIXRpbWVzLmxlbmd0aHx8dGltZXMuc29tZSh4PT54PT09bnVsbCkpcmV0dXJuIG51bGw7cmV0dXJuIHttaW46TWF0aC5taW4oLi4udGltZXMpLG1heDpNYXRoLm1heCguLi50aW1lcyksZGVzYzp0aW1lcy5ldmVyeSgoeCxpKT0+IWl8fHg8PXRpbWVzW2ktMV0pLGFzYzp0aW1lcy5ldmVyeSgoeCxpKT0+IWl8fHg+PXRpbWVzW2ktMV0pfTt9CiAgICBmdW5jdGlvbiBtYXJrKHIpe2NsZWFyKCk7bWFya2VkPXI7ci5jbGFzc0xpc3QuYWRkKGNscyk7ci5zZXRBdHRyaWJ1dGUoJ2RhdGEtZnl6aW9uLW5lYXJlc3QnLCd0cnVlJyk7aWYoIXIudGl0bGUpci50aXRsZT0nTmVqYmxpxb7FocOtIG7DoXbFoXTEm3ZhJztyLnNjcm9sbEludG9WaWV3KHtibG9jazonY2VudGVyJyxpbmxpbmU6J25lYXJlc3QnLGJlaGF2aW9yOidhdXRvJ30pO30KICAgIGFzeW5jIGZ1bmN0aW9uIHNlYXJjaChpZCl7CiAgICAg",
      "IGNvbnN0IG5vdz1EYXRlLm5vdygpO2xldCBiZXN0PW51bGw7CiAgICAgIHRyeXsKICAgICAgICBsZXQgdD10YWJsZSgpO2lmKCF0KXRocm93IEVycm9yKCdUYWJ1bGthIG7DoXbFoXTEm3YgemF0w61tIG5lbsOtIGRvc3R1cG7DoScpOwogICAgICAgIHJ1bm5pbmc9dHJ1ZTtwcm9ncmVzcygnSGxlZMOhbSBuZWpibGnFvsWhw60gbsOhdsWhdMSbdnXigKYnKTsKICAgICAgICBpZihwYWdlcih0KT8udG90YWw+MSlhd2FpdCBleHBhbmRQYWdlKGlkKTsKICAgICAgICBpZighdmFsaWQoaWQpKXJldHVybjsKICAgICAgICB0PXRhYmxlKCk7aWYoIXQpdGhyb3cgRXJyb3IoJ1RhYnVsa2Egem1pemVsYScpOwogICAgICAgIGxldCBwPXBhZ2VyKHQpOwogICAgICAgIGNvbnN0IHRvdGFsPXA/LnRvdGFsfHwxOwogICAgICAgIGlmKCFOdW1iZXIuaXNJbnRlZ2VyKHRvdGFsKXx8dG90YWw8MXx8dG90YWw+MjUwKXRocm93IEVycm9yKCdQxZnDrWxpxaEgbW5vaG8gc3Ryw6FuZWs7IHBvdcW+aWp0ZSB2xJt0xaHDrSB2ZWxpa29zdCBzdHLDoW5reS4nKTsKICAgICAgICAvLyBVbmtub3duL2NoYW5nZWQgc29ydGluZyBtYXkgcGxhY2UgdGhlIG5leHQgdmlzaXQgb24gYW55IHBhZ2UsIGluY2x1ZGluZyBlYXJsaWVyIHBhZ2VzLgogICAgICAgIC8vIFNjYW4gZXZlcnkgcGFnZSBhZnRlciBjaG9vc2luZyB0aGUgbWF4aW11bSBuYXRpdmUgcGFnZSBzaXplOyBuZXZlciBzaWxlbnRseSBza2lwIHBhZ2VzLgogICAgICAgIHdoaWxlKHAmJnAucGFnZT4xJiZ2YWxpZChpZCkp",
      "ewogICAgICAgICAgcHJvZ3Jlc3MoJ1DFmWVjaMOhesOtbSBuYSB6YcSNw6F0ZWsgwrcgJytwLnBhZ2UrJy8nK3AudG90YWwpOwogICAgICAgICAgaWYoIWF3YWl0IG1vdmUoJ3ByZXYnLGlkKSl0aHJvdyBFcnJvcignU3Ryw6Fua292w6Fuw60nKTsKICAgICAgICAgIHQ9dGFibGUoKTtwPXQmJnBhZ2VyKHQpOwogICAgICAgICAgaWYoIXB8fHAudG90YWwhPT10b3RhbCl0aHJvdyBFcnJvcignU3Ryw6Fua292w6Fuw60gc2Ugem3Em25pbG8nKTsKICAgICAgICB9CiAgICAgICAgZm9yKGxldCBwYWdlPTE7cGFnZTw9dG90YWwmJnZhbGlkKGlkKTtwYWdlKyspewogICAgICAgICAgdD10YWJsZSgpO2lmKCF0KXRocm93IEVycm9yKCdUYWJ1bGthIHptaXplbGEnKTsKICAgICAgICAgIHA9cGFnZXIodCk7CiAgICAgICAgICBpZih0b3RhbD4xJiYoIXB8fHAucGFnZSE9PXBhZ2V8fHAudG90YWwhPT10b3RhbCkpdGhyb3cgRXJyb3IoJ1N0csOhbmtvdsOhbsOtIHNlIHptxJtuaWxvJyk7CiAgICAgICAgICBwcm9ncmVzcygnSGxlZMOhbSB0ZXJtw61uIMK3IHN0cmFuYSAnK3BhZ2UrJy8nK3RvdGFsKTsKICAgICAgICAgIGNvbnN0IHI9bmVhcmVzdFZpc2l0Um93KHJvd3ModCksbm93KSx0aW1lPXImJnZpc2l0Um93VGltZShyb3dUZXh0KHIpLG5vdyk7CiAgICAgICAgICBpZihyJiZ0aW1lIT09bnVsbCYmKCFiZXN0fHx0aW1lPGJlc3QudGltZSkpYmVzdD17dGltZSxwYWdlfTsKICAgICAgICAgIGlmKHBhZ2U8dG90YWwmJiFhd2FpdCBtb3ZlKCduZXh0JyxpZCkp",
      "dGhyb3cgRXJyb3IoJ1N0csOhbmtvdsOhbsOtJyk7CiAgICAgICAgfQogICAgICAgIGlmKCF2YWxpZChpZCkpcmV0dXJuOwogICAgICAgIGlmKCFiZXN0KXtwcm9ncmVzcygnxb3DoWRuw6EgbmFkY2jDoXplasOtY8OtIG7DoXbFoXTEm3ZhJyx0cnVlKTtyZXR1cm47fQogICAgICAgIHdoaWxlKChwPXRhYmxlKCkmJnBhZ2VyKHRhYmxlKCkpKSYmcC5wYWdlIT09YmVzdC5wYWdlJiZ2YWxpZChpZCkpewogICAgICAgICAgcHJvZ3Jlc3MoJ090ZXbDrXLDoW0gdGVybcOtbiDCtyAnK3AucGFnZSsnLycrcC50b3RhbCk7CiAgICAgICAgICBpZihwLnRvdGFsIT09dG90YWx8fCFhd2FpdCBtb3ZlKHAucGFnZT5iZXN0LnBhZ2U/J3ByZXYnOiduZXh0JyxpZCkpdGhyb3cgRXJyb3IoJ1N0csOhbmtvdsOhbsOtJyk7CiAgICAgICAgfQogICAgICAgIGlmKCF2YWxpZChpZCkpcmV0dXJuOwogICAgICAgIHQ9dGFibGUoKTtjb25zdCByPXQmJm5lYXJlc3RWaXNpdFJvdyhyb3dzKHQpLG5vdyk7CiAgICAgICAgaWYoIXJ8fHZpc2l0Um93VGltZShyb3dUZXh0KHIpLG5vdykhPT1iZXN0LnRpbWUpdGhyb3cgRXJyb3IoJ1bDvXNsZWRlayBzZSB6bcSbbmlsJyk7CiAgICAgICAgZm91bmRUaW1lPWJlc3QudGltZTttYXJrKHIpO3Byb2dyZXNzKCdOZWpibGnFvsWhw60gbsOhdsWhdMSbdmEgbmFsZXplbmEnLHRydWUpOwogICAgICB9Y2F0Y2goZSl7aWYodmFsaWQoaWQpKXtwcm9ncmVzcygnSGxlZMOhbsOtIG5lZG9rb27EjWVubyDigJMgemt1c3RlIHRsYcSNw610a28gem5v",
      "dnUnLHRydWUpO2NvbnNvbGUud2FybignRnl6aW9uKyBuw6F2xaF0xJt2eTonLGUpO319CiAgICAgIGZpbmFsbHl7aWYoaWQ9PT1qb2IpcnVubmluZz1mYWxzZTt9CiAgICB9CgogICAgbGV0IGp1bXA9bnVsbDsKICAgIGZ1bmN0aW9uIGxhdW5jaCgpe2lmKCFjb250ZXh0fHxydW5uaW5nKXJldHVybjtibG9ja2VkPWZhbHNlO3N0YXJ0ZWQ9dHJ1ZTtmb3VuZFRpbWU9bnVsbDtjb25zdCBpZD0rK2pvYjtydW5uaW5nPXRydWU7c2V0VGltZW91dCgoKT0+e2lmKHZhbGlkKGlkKSlzZWFyY2goaWQpO2Vsc2UgaWYoaWQ9PT1qb2IpcnVubmluZz1mYWxzZTt9LDYwKTt9CiAgICBmdW5jdGlvbiBzeW5jKCl7cXVldWVkPWZhbHNlO2NvbnN0IGtleT1nZXRTZXR0aW5ncygpLm5lYXJlc3RWaXNpdD9hY3RpdmUoKTonJztpZihrZXkhPT1jb250ZXh0KXtqb2IrKztoaWRlUHJvZ3Jlc3MoKTtjbGVhcigpO2NvbnRleHQ9a2V5O3N0YXJ0ZWQ9ZmFsc2U7cnVubmluZz1mYWxzZTtibG9ja2VkPWZhbHNlO2ZvdW5kVGltZT1udWxsO30KICAgICAgaWYoIWtleSl7anVtcD8ucmVtb3ZlKCk7anVtcD1udWxsO3JldHVybjt9CiAgICAgIGNvbnN0IHQ9dGFibGUoKTtpZighdClyZXR1cm47CiAgICAgIGlmKCFqdW1wKXtqdW1wPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2J1dHRvbicpO2p1bXAudHlwZT0nYnV0dG9uJztqdW1wLnRleHRDb250ZW50PSfihrMgTmVqYmxpxb7FocOtIHRlcm3DrW4nO2p1bXAuc3R5bGUuY3NzVGV4dD0ncG9zaXRpb246Zml4ZWQ7cmlnaHQ6MjBweDti",
      "b3R0b206OTBweDt6LWluZGV4OjIxNDc0ODM2Mzk7YmFja2dyb3VuZDojMTY3MzRjO2NvbG9yOndoaXRlO2JvcmRlcjowO2JvcmRlci1yYWRpdXM6OHB4O3BhZGRpbmc6OXB4IDE0cHg7Y3Vyc29yOnBvaW50ZXI7Zm9udDo2MDAgMTNweCBzeXN0ZW0tdWk7Ym94LXNoYWRvdzowIDJweCA4cHggIzAwMDInO2p1bXAub25jbGljaz0oKT0+e2lmKHJ1bm5pbmcpcmV0dXJuO2lmKG1hcmtlZD8uaXNDb25uZWN0ZWQmJmZvdW5kVGltZT49RGF0ZS5ub3coKSl7bWFyayhtYXJrZWQpO3JldHVybjt9bGF1bmNoKCk7fTtkb2N1bWVudC5ib2R5LmFwcGVuZChqdW1wKTt9CiAgICAgIGlmKCFzdGFydGVkJiYhYmxvY2tlZCYmcm93cyh0KS5sZW5ndGgpbGF1bmNoKCk7CiAgICAgIGlmKCFydW5uaW5nJiZmb3VuZFRpbWUhPT1udWxsJiYhbWFya2VkPy5pc0Nvbm5lY3RlZCYmIWJsb2NrZWQpe2NvbnN0IHI9bmVhcmVzdFZpc2l0Um93KHJvd3ModCkpO2lmKHImJnZpc2l0Um93VGltZShyb3dUZXh0KHIpKT09PWZvdW5kVGltZSltYXJrKHIpO30KICAgIH0KICAgIGZ1bmN0aW9uIHNjaGVkdWxlKCl7aWYoIXF1ZXVlZCl7cXVldWVkPXRydWU7cmVxdWVzdEFuaW1hdGlvbkZyYW1lKHN5bmMpO319CiAgICBuZXcgTXV0YXRpb25PYnNlcnZlcihzY2hlZHVsZSkub2JzZXJ2ZShkb2N1bWVudC5ib2R5LHtjaGlsZExpc3Q6dHJ1ZSxzdWJ0cmVlOnRydWUsY2hhcmFjdGVyRGF0YTp0cnVlLGF0dHJpYnV0ZXM6dHJ1ZSxhdHRyaWJ1dGVGaWx0ZXI6WydhcmlhLXNlbGVjdGVkJywnYXJp",
      "YS1oaWRkZW4nLCdjbGFzcycsJ2hpZGRlbiddfSk7CiAgICBkb2N1bWVudC5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsZT0+e2lmKCFpbnRlcm5hbCYmZS5pc1RydXN0ZWQpe2NvbnN0IHRhYj1lLnRhcmdldC5jbG9zZXN0KCdbcm9sZT0idGFiIl0sLnEtdGFiLGEnKTtpZih0YWImJmNsZWFuKHRhYi50ZXh0Q29udGVudCk9PT0nbmF2c3RldnknJiZjb250ZXh0JiYhcnVubmluZyl7c3RhcnRlZD1mYWxzZTtibG9ja2VkPWZhbHNlO30gfWlmKCFpbnRlcm5hbCYmc3RhcnRlZCYmZS5pc1RydXN0ZWQpe2NvbnN0IHQ9dGFibGUoKSxwPXQmJnBhZ2VyKHQpO2lmKHAmJihwLnByZXYuY29udGFpbnMoZS50YXJnZXQpfHxwLm5leHQuY29udGFpbnMoZS50YXJnZXQpKSl7am9iKys7cnVubmluZz1mYWxzZTtibG9ja2VkPXRydWU7aGlkZVByb2dyZXNzKCk7Y2xlYXIoKTt9fXNjaGVkdWxlKCk7fSx0cnVlKTt3aW5kb3cuYWRkRXZlbnRMaXN0ZW5lcigncG9wc3RhdGUnLHNjaGVkdWxlKTtzZXRJbnRlcnZhbChzY2hlZHVsZSwxMDAwKTtzY2hlZHVsZSgpOwogIH0KCiAgZnVuY3Rpb24gbWFrZUFwcGVhcmFuY2Uoc2V0dGluZ3MsIGhyZWYpIHsKICAgIGNvbnN0IHBhdGg9bmV3IFVSTChocmVmKS5wYXRobmFtZTsKICAgIGxldCBjc3M9Jyc7CiAgICBpZihwYXRoLnN0YXJ0c1dpdGgoJy9jYWxlbmRhci9waHlzaW90aGVyYXBpc3RzJykpIHsKICAgICAgaWYoc2V0dGluZ3MuY29udHJhc3QpIGNzcys9YC5mY3stLWZjLW5vbi1idXNpbmVzcy1jb2xvcjoke3NldHRpbmdz",
      "Lm9mZkNvbG9yfX0uZmMgLmZjLW5vbi1idXNpbmVzc3tiYWNrZ3JvdW5kOiR7c2V0dGluZ3Mub2ZmQ29sb3J9IWltcG9ydGFudDtvcGFjaXR5OjEhaW1wb3J0YW50fVxuYDsKICAgICAgaWYoc2V0dGluZ3MuaGlkZVBvcHVwKSBjc3MrPScuYnViYmxlOmhhcyguYnViYmxlX19hY3Rpb25zKTpoYXMoLmJ1YmJsZV9fbmFtZSl7ZGlzcGxheTpub25lIWltcG9ydGFudH1cbic7CiAgICAgIGlmKHNldHRpbmdzLnRpbWVMYWJlbHMpIGNzcys9UExVU19USU1FX0NTUysnXG4nOwogICAgICBpZihzZXR0aW5ncy5oYXRjaCkgY3NzKz1gLmZjLXRpbWVncmlkLWV2ZW50OmhhcyguaGF0Y2hlZC1vdmVybGF5KXtiYWNrZ3JvdW5kLWNvbG9yOiR7c2V0dGluZ3MuaGF0Y2hDb2xvcn0haW1wb3J0YW50O2JvcmRlci1jb2xvcjojNmJhOWQxIWltcG9ydGFudH0uZmMtdGltZWdyaWQtZXZlbnQ6aGFzKC5oYXRjaGVkLW92ZXJsYXkpIC5mYy1ldmVudC1tYWlue2NvbG9yOiMxNzJiM2EhaW1wb3J0YW50fVxuYDsKICAgIH0KICAgIGlmKC9eXC9jYWxlbmRhcig/OlwvfCQpLy50ZXN0KHBhdGgpJiZzZXR0aW5ncy5jYXNoSGlnaGxpZ2h0KXsKICAgICAgY29uc3QgcmdiPXNldHRpbmdzLmNhc2hDb2xvci5zbGljZSgxKS5tYXRjaCgvLi4vZykubWFwKHZhbHVlPT5wYXJzZUludCh2YWx1ZSwxNikvMjU1KS5tYXAodmFsdWU9PnZhbHVlPD0wLjA0MDQ1P3ZhbHVlLzEyLjkyOigodmFsdWUrMC4wNTUpLzEuMDU1KSoqMi40KTsKICAgICAgY29uc3QgbHVtaW5hbmNlPXJnYlswXSowLjIx",
      "MjYrcmdiWzFdKjAuNzE1MityZ2JbMl0qMC4wNzIyOwogICAgICBjb25zdCBpbms9bHVtaW5hbmNlPjAuMTc5PycjMDAwMDAwJzonI2ZmZmZmZic7CiAgICAgIC8vIExhdGVyIGFuZCBlcXVhbGx5IHNwZWNpZmljIHJ1bGVzIGdpdmUgS0XFoCBwcmVjZWRlbmNlIG92ZXIgaGF0Y2ggYmFja2dyb3VuZCwga2VlcGluZyBpdHMgcGF0dGVybi4KICAgICAgY3NzKz1gLmZjIC5mYy1ldmVudC5meXppb24tcGx1cy1jYXNoLWV2ZW50e2JhY2tncm91bmQtY29sb3I6JHtzZXR0aW5ncy5jYXNoQ29sb3J9IWltcG9ydGFudDtib3JkZXItY29sb3I6JHtzZXR0aW5ncy5jYXNoQ29sb3J9IWltcG9ydGFudH0uZmMgLmZjLWV2ZW50LmZ5emlvbi1wbHVzLWNhc2gtZXZlbnQgLmZjLWV2ZW50LW1haW57Y29sb3I6JHtpbmt9IWltcG9ydGFudH1cbmA7CiAgICB9CiAgICBpZihwYXRoLnN0YXJ0c1dpdGgoJy9wYXRpZW50cycpJiZzZXR0aW5ncy5oaWRlVmlzaXRTdGF0dXMpIGNzcys9Jy52aXNpdC1zdGF0dXMtc2VsZWN0b3Itd3JhcHtkaXNwbGF5Om5vbmUhaW1wb3J0YW50fVxuJzsKICAgIHJldHVybiBjc3M7CiAgfQoKICBmdW5jdGlvbiB3b3JraW5nUmVzb3VyY2VTdGF0dXMocmVzb3VyY2UsZXZlbnRzLG5vdz1EYXRlLm5vdygpLGJsb2NraW5nKXsKICAgIGNvbnN0IGRhdGU9cGFydHMobm93KS5kYXRlLGRheT1uZXcgRGF0ZShkYXRlKydUMTI6MDA6MDBaJykuZ2V0VVRDRGF5KCk7CiAgICBjb25zdCBmcm9tPWxvY2FsTXMoZGF0ZSwnMDA6MDA6MDAnKSx0bz1sb2NhbE1z",
      "KG5leHREYXkoZGF0ZSksJzAwOjAwOjAwJyk7CiAgICAvLyBQcm9iw61oYWrDrWPDrSBuw6F2xaF0xJt2YSBqZSBkxa92b2RlbSBrIHpvYnJhemVuw60gaSBtaW1vIHByYXZpZGVsbsO9IHJvenZyaC4KICAgIC8vIFNhbW90bsOpIHZvbG5vL3DFmWVzdMOhdmthIHNlIHphIHByw6FjaSBuZXBvdmHFvnVqZS4KICAgIGZvcihjb25zdCBldmVudCBvZiBldmVudHMpewogICAgICBpZihpc1VuYXZhaWxhYmxlRXZlbnQoZXZlbnQsYmxvY2tpbmcpfHxldmVudC5leHRlbmRlZFByb3BzPy5ldmVudF90eXBlPT09J0V4dHJhT2ZmaWNlSG91cnMnfHxldmVudC5leHRlbmRlZFByb3BzPy5ldmVudF90eXBlPT09J3RpbWVfb2ZmJ3x8ZXZlbnQuZGlzcGxheT09PSdiYWNrZ3JvdW5kJ3x8ZXZlbnQuZGlzcGxheT09PSdpbnZlcnNlLWJhY2tncm91bmQnKWNvbnRpbnVlOwogICAgICBjb25zdCBpZHM9QXJyYXkuaXNBcnJheShldmVudC5yZXNvdXJjZUlkcyk/ZXZlbnQucmVzb3VyY2VJZHM6W2V2ZW50LnJlc291cmNlSWR8fGV2ZW50LmV4dGVuZGVkUHJvcHM/LnVzZXJfaWRdOwogICAgICBpZighaWRzLmluY2x1ZGVzKHJlc291cmNlLmlkKSljb250aW51ZTsKICAgICAgY29uc3Qgc3RhcnQ9aW5zdGFudChldmVudC5zdGFydCksZW5kPWluc3RhbnQoZXZlbnQuZW5kKTsKICAgICAgaWYoc3RhcnQ+PWVuZCl0aHJvdyBFcnJvcignVWTDoWxvc3QgdGVyYXBldXRhIG3DoSBuZXBsYXRuw70gxI1hcy4nKTsKICAgICAgaWYoc3RhcnQ8PW5vdyYmbm93PGVuZClyZXR1cm57d29y",
      "a2luZzp0cnVlLHJlYXNvbjonUHLDoXbEmyBtw6EgcHJvYsOtaGFqw61jw60gdWTDoWxvc3QgKCcrcGFydHMoc3RhcnQpLnRpbWUuc2xpY2UoMCw1KSsn4oCTJytwYXJ0cyhlbmQpLnRpbWUuc2xpY2UoMCw1KSsnKSwgdsSNZXRuxJsgdWTDoWxvc3TDrSBtaW1vIHByYWNvdm7DrSBkb2J1Lid9OwogICAgfQogICAgY29uc3QgaG9saWRheT1jelB1YmxpY0hvbGlkYXkoZGF0ZSk7CiAgICBpZihob2xpZGF5KXJldHVybnt3b3JraW5nOmZhbHNlLHJlYXNvbjpob2xpZGF5Kycg4oCTIHN2w6F0ZWssIGJleiBwcsOhdsSbIHByb2LDrWhhasOtY8OtIG7DoXbFoXTEm3Z5Lid9OwogICAgY29uc3QgcnVsZXM9d29ya1J1bGVzKHJlc291cmNlKTsKICAgIHRyeXtmaW5kU2xvdHMoe3Jlc291cmNlOnsuLi5yZXNvdXJjZSxidXNpbmVzc0hvdXJzOnJ1bGVzfSxldmVudHM6W10sZnJvbSx0byxkdXJhdGlvbjoxLG5vdzpmcm9tLGxpbWl0OjF9KTt9CiAgICBjYXRjaChlKXt0aHJvdyBFcnJvcigocmVzb3VyY2UudGl0bGV8fHJlc291cmNlLmlkfHwnVGVyYXBldXQnKSsnOiAnK2UubWVzc2FnZSk7fQogICAgY29uc3QgdG9kYXk9cnVsZXMuZmlsdGVyKHI9PnIuZGF5c09mV2Vlay5pbmNsdWRlcyhkYXkpKTsKICAgIGNvbnN0IHBlcmlvZHM9bWVyZ2UoWy4uLnRvZGF5Lm1hcChyPT5bbG9jYWxNcyhkYXRlLHIuc3RhcnRUaW1lKSxsb2NhbE1zKGRhdGUsci5lbmRUaW1lKV0pLC4uLmV4dHJhT2ZmaWNlUGVyaW9kcyhyZXNvdXJjZSxldmVudHMsZnJvbSx0byxibG9ja2luZyld",
      "KTsKICAgIGNvbnN0IGhvdXJzPXBlcmlvZHMubWFwKChbYSxiXSk9PnBhcnRzKGEpLnRpbWUuc2xpY2UoMCw1KSsn4oCTJytwYXJ0cyhiKS50aW1lLnNsaWNlKDAsNSkpLmpvaW4oJywgJyk7CiAgICBpZighcGVyaW9kcy5sZW5ndGgpcmV0dXJue3dvcmtpbmc6ZmFsc2UscmVhc29uOidEbmVzIG5lbcOhIG5hc3RhdmVub3UgcHJhY292bsOtIGRvYnUuJ307CiAgICBpZighcGVyaW9kcy5zb21lKChbYSxiXSk9PmE8PW5vdyYmbm93PGIpKXJldHVybnt3b3JraW5nOmZhbHNlLHJlYXNvbjonTWltbyBkbmXFoW7DrSBwcmFjb3Zuw60gZG9idSAoJytob3VycysnKS4nfTsKICAgIGZvcihjb25zdCBlIG9mIGV2ZW50cyl7CiAgICAgIGlmKGUuZXh0ZW5kZWRQcm9wcz8uZXZlbnRfdHlwZSE9PSd0aW1lX29mZicmJiFpc1VuYXZhaWxhYmxlRXZlbnQoZSxibG9ja2luZykpY29udGludWU7CiAgICAgIGNvbnN0IGlkcz1BcnJheS5pc0FycmF5KGUucmVzb3VyY2VJZHMpP2UucmVzb3VyY2VJZHM6W2UucmVzb3VyY2VJZHx8ZS5leHRlbmRlZFByb3BzPy51c2VyX2lkXTsKICAgICAgaWYoIWlkcy5sZW5ndGh8fGlkcy5zb21lKGlkPT50eXBlb2YgaWQhPT0nc3RyaW5nJ3x8IWlkKSl0aHJvdyBFcnJvcignQmxva2FjaSB2b2xuYSBuZWx6ZSBwxZlpxZlhZGl0IHRlcmFwZXV0b3ZpLicpOwogICAgICBpZighaWRzLmluY2x1ZGVzKHJlc291cmNlLmlkKSljb250aW51ZTsKICAgICAgY29uc3Qgc3RhcnQ9aW5zdGFudChlLnN0YXJ0KSxlbmQ9aW5zdGFudChlLmVuZCk7CiAg",
      "ICAgIGlmKHN0YXJ0Pj1lbmQpdGhyb3cgRXJyb3IoJ0Jsb2thY2Ugdm9sbmEgbcOhIG5lcGxhdG7DvSDEjWFzLicpOwogICAgICBpZihzdGFydDw9bm93JiZub3c8ZW5kKXJldHVybnt3b3JraW5nOmZhbHNlLHJlYXNvbjonUHLDoXbEmyBtw6Egdm9sbm8gbmVibyBwxZllc3TDoXZrdSAoJytwYXJ0cyhzdGFydCkudGltZS5zbGljZSgwLDUpKyfigJMnK3BhcnRzKGVuZCkudGltZS5zbGljZSgwLDUpKycpLid9OwogICAgfQogICAgcmV0dXJue3dvcmtpbmc6dHJ1ZSxyZWFzb246J1Byw6F2xJsgcHJhY3VqZSAoJytob3VycysnKS4nfTsKICB9CiAgZnVuY3Rpb24gd29ya2luZ1Jlc291cmNlcyhyZXNvdXJjZXMsZXZlbnRzLG5vdz1EYXRlLm5vdygpLGJsb2NraW5nKXsKICAgIHJldHVybiByZXNvdXJjZXMuZmlsdGVyKHJlc291cmNlPT53b3JraW5nUmVzb3VyY2VTdGF0dXMocmVzb3VyY2UsZXZlbnRzLG5vdyxibG9ja2luZykud29ya2luZyk7CiAgfQogIGZ1bmN0aW9uIHRvZGF5RXZlbnRTdGF0dXMocmVzb3VyY2UsZXZlbnRzLG5vdz1EYXRlLm5vdygpKXsKICAgIGNvbnN0IGRhdGU9cGFydHMobm93KS5kYXRlLGZyb209bG9jYWxNcyhkYXRlLCcwMDowMDowMCcpLHRvPWxvY2FsTXMobmV4dERheShkYXRlKSwnMDA6MDA6MDAnKTsKICAgIGxldCBjb3VudD0wOwogICAgZm9yKGNvbnN0IGV2ZW50IG9mIGV2ZW50cyl7CiAgICAgIGNvbnN0IGlkcz1BcnJheS5pc0FycmF5KGV2ZW50LnJlc291cmNlSWRzKT9ldmVudC5yZXNvdXJjZUlkczpbZXZlbnQucmVz",
      "b3VyY2VJZHx8ZXZlbnQuZXh0ZW5kZWRQcm9wcz8udXNlcl9pZF07CiAgICAgIGlmKCFpZHMubGVuZ3RofHxpZHMuc29tZShpZD0+dHlwZW9mIGlkIT09J3N0cmluZyd8fCFpZCkpdGhyb3cgRXJyb3IoJ1Vkw6Fsb3N0IG5lbHplIHDFmWnFmWFkaXQgdGVyYXBldXRvdmkuJyk7CiAgICAgIGlmKCFpZHMuaW5jbHVkZXMocmVzb3VyY2UuaWQpKWNvbnRpbnVlOwogICAgICBjb25zdCBzdGFydD1pbnN0YW50KGV2ZW50LnN0YXJ0KSxlbmQ9aW5zdGFudChldmVudC5lbmQpOwogICAgICBpZihzdGFydD49ZW5kKXRocm93IEVycm9yKCdVZMOhbG9zdCB0ZXJhcGV1dGEgbcOhIG5lcGxhdG7DvSDEjWFzLicpOwogICAgICBpZihzdGFydDx0byYmZW5kPmZyb20pY291bnQrKzsKICAgIH0KICAgIHJldHVybnt3b3JraW5nOmNvdW50PjAscmVhc29uOmNvdW50P2BEbmVzIG3DoSAke2NvdW50fSB1ZMOhbG9zdMOtIChtaW51bMO9Y2gsIGFrdHXDoWxuw61jaCBuZWJvIGJ1ZG91Y8OtY2gpLmA6J0RuZXMgbmVtw6Egxb7DoWRub3UgdWTDoWxvc3QuJ307CiAgfQogIGZ1bmN0aW9uIHNlcmllc1NlcGFyYXRlZChlYXJsaWVyLGxhdGVyKXsKICAgIHJldHVybiBsYXRlci5zdGFydD49ZWFybGllci5lbmQmJnBhcnRzKGxhdGVyLnN0YXJ0KS5kYXRlPj1hZGREYXlzKHBhcnRzKGVhcmxpZXIuZW5kLTEpLmRhdGUsMik7CiAgfQogIGZ1bmN0aW9uIHBsYW5TZXJpZXMoc2xvdHMsY291bnQsc2luZ2xlVGhlcmFwaXN0LGZpcnN0QmVmb3JlPUluZmluaXR5KSB7CiAgICBpZighTnVt",
      "YmVyLmlzSW50ZWdlcihjb3VudCl8fGNvdW50PDF8fGNvdW50PjMwKXRocm93IEVycm9yKCdQb8SNZXQgdGVybcOtbsWvIG11c8OtIGLDvXQgMeKAkzMwLicpOwogICAgaWYodHlwZW9mIHNpbmdsZVRoZXJhcGlzdCE9PSdib29sZWFuJyl0aHJvdyBFcnJvcignTmVwbGF0bsOhIHZvbGJhIHRlcmFwZXV0YSBwcm8gc8OpcmlpLicpOwogICAgaWYoZmlyc3RCZWZvcmUhPT1JbmZpbml0eSYmIU51bWJlci5pc0Zpbml0ZShmaXJzdEJlZm9yZSkpdGhyb3cgRXJyb3IoJ05lcGxhdG7DvSBsaW1pdCBwcnZuw60gbsOhdsWhdMSbdnkuJyk7CiAgICBjb25zdCBzb3J0ZWQ9Wy4uLnNsb3RzXS5zb3J0KChhLGIpPT5hLnN0YXJ0LWIuc3RhcnR8fFN0cmluZyhhLnRpdGxlKS5sb2NhbGVDb21wYXJlKFN0cmluZyhiLnRpdGxlKSwnY3MnKXx8U3RyaW5nKGEucmVzb3VyY2VJZCkubG9jYWxlQ29tcGFyZShTdHJpbmcoYi5yZXNvdXJjZUlkKSkpOwogICAgY29uc3QgZ3JvdXBzPW5ldyBNYXAoKTsKICAgIGZvcihjb25zdCBzbG90IG9mIHNvcnRlZCl7CiAgICAgIGlmKCFOdW1iZXIuaXNGaW5pdGUoc2xvdC5zdGFydCl8fCFOdW1iZXIuaXNGaW5pdGUoc2xvdC5lbmQpfHxzbG90LmVuZDw9c2xvdC5zdGFydHx8dHlwZW9mIHNsb3QucmVzb3VyY2VJZCE9PSdzdHJpbmcnfHwhc2xvdC5yZXNvdXJjZUlkKQogICAgICAgIHRocm93IEVycm9yKCdTw6lyaWUgb2JzYWh1amUgbmVwbGF0bsO9IHRlcm3DrW4uJyk7CiAgICAgIGNvbnN0IGtleT1zaW5nbGVUaGVyYXBpc3Q/c2xvdC5y",
      "ZXNvdXJjZUlkOidjb21iaW5lZCc7CiAgICAgIGlmKCFncm91cHMuaGFzKGtleSkpZ3JvdXBzLnNldChrZXksW10pOwogICAgICBncm91cHMuZ2V0KGtleSkucHVzaChzbG90KTsKICAgIH0KICAgIGNvbnN0IHBsYW5zPVtdLHBhcnRpYWxDYW5kaWRhdGVzPVtdO2xldCBhdmFpbGFibGVDb3VudD0wOwogICAgY29uc3QgcmVjb3JkPXNlbGVjdGVkPT57CiAgICAgIGF2YWlsYWJsZUNvdW50PU1hdGgubWF4KGF2YWlsYWJsZUNvdW50LHNlbGVjdGVkLmxlbmd0aCk7CiAgICAgIGlmKHNlbGVjdGVkLmxlbmd0aD09PWNvdW50KXtwbGFucy5wdXNoKHNlbGVjdGVkKTtyZXR1cm4gdHJ1ZTt9CiAgICAgIGlmKHNlbGVjdGVkLmxlbmd0aClwYXJ0aWFsQ2FuZGlkYXRlcy5wdXNoKHNlbGVjdGVkKTsKICAgICAgcmV0dXJuIGZhbHNlOwogICAgfTsKICAgIGZvcihjb25zdCBjYW5kaWRhdGVzIG9mIGdyb3Vwcy52YWx1ZXMoKSl7CiAgICAgIGNvbnN0IGRheXM9bmV3IFNldCgpLHNlbGVjdGVkPVtdOwogICAgICBmb3IoY29uc3Qgc2xvdCBvZiBjYW5kaWRhdGVzKXsKICAgICAgICBpZighc2VsZWN0ZWQubGVuZ3RoJiZzbG90LnN0YXJ0Pj1maXJzdEJlZm9yZSlicmVhazsKICAgICAgICBjb25zdCBkYXRlPXBhcnRzKHNsb3Quc3RhcnQpLmRhdGU7CiAgICAgICAgaWYoZGF5cy5oYXMoZGF0ZSkpY29udGludWU7CiAgICAgICAgaWYoc2VsZWN0ZWQubGVuZ3RoJiYhc2VyaWVzU2VwYXJhdGVkKHNlbGVjdGVkW3NlbGVjdGVkLmxlbmd0aC0xXSxzbG90KSljb250aW51ZTsK",
      "ICAgICAgICBzZWxlY3RlZC5wdXNoKHsuLi5zbG90LHNlcmllc1Bvc2l0aW9uOnNlbGVjdGVkLmxlbmd0aCsxfSk7ZGF5cy5hZGQoZGF0ZSk7CiAgICAgICAgaWYoc2VsZWN0ZWQubGVuZ3RoPT09Y291bnQpYnJlYWs7CiAgICAgIH0KICAgICAgcmVjb3JkKHNlbGVjdGVkKTsKICAgIH0KICAgIHBsYW5zLnNvcnQoKGEsYik9PmFbYS5sZW5ndGgtMV0uZW5kLWJbYi5sZW5ndGgtMV0uZW5kfHxhWzBdLnN0YXJ0LWJbMF0uc3RhcnR8fFN0cmluZyhhWzBdLnRpdGxlKS5sb2NhbGVDb21wYXJlKFN0cmluZyhiWzBdLnRpdGxlKSwnY3MnKSk7CiAgICBwYXJ0aWFsQ2FuZGlkYXRlcy5zb3J0KChhLGIpPT5iLmxlbmd0aC1hLmxlbmd0aHx8YVthLmxlbmd0aC0xXS5lbmQtYltiLmxlbmd0aC0xXS5lbmR8fGFbMF0uc3RhcnQtYlswXS5zdGFydCk7CiAgICBjb25zdCBzZWVuPW5ldyBTZXQoKSxwZXJSZXNvdXJjZT1uZXcgTWFwKCkscGFydGlhbFBsYW5zPVtdOwogICAgZm9yKGNvbnN0IHBsYW4gb2YgcGFydGlhbENhbmRpZGF0ZXMpewogICAgICBjb25zdCBzaWduYXR1cmU9cGxhbi5tYXAocz0+YCR7cy5yZXNvdXJjZUlkfToke3Muc3RhcnR9YCkuam9pbignfCcpLGtleT1zaW5nbGVUaGVyYXBpc3Q/cGxhblswXS5yZXNvdXJjZUlkOidjb21iaW5lZCc7CiAgICAgIGlmKHNlZW4uaGFzKHNpZ25hdHVyZSl8fChwZXJSZXNvdXJjZS5nZXQoa2V5KXx8MCk+PShzaW5nbGVUaGVyYXBpc3Q/Mzo1KSljb250aW51ZTsKICAgICAgc2Vlbi5hZGQoc2lnbmF0dXJlKTtwZXJS",
      "ZXNvdXJjZS5zZXQoa2V5LChwZXJSZXNvdXJjZS5nZXQoa2V5KXx8MCkrMSk7cGFydGlhbFBsYW5zLnB1c2gocGxhbik7CiAgICAgIGlmKHBhcnRpYWxQbGFucy5sZW5ndGg9PT0xMClicmVhazsKICAgIH0KICAgIHJldHVybntwbGFucyxwYXJ0aWFsUGxhbnMsYXZhaWxhYmxlQ291bnR9OwogIH0KICBmdW5jdGlvbiBncm91cFNsb3RzQnlEYXkoc2xvdHMpIHsKICAgIGNvbnN0IGdyb3Vwcz1uZXcgTWFwKCk7CiAgICBmb3IoY29uc3Qgc2xvdCBvZiBbLi4uc2xvdHNdLnNvcnQoKGEsYik9PmEuc3RhcnQtYi5zdGFydHx8U3RyaW5nKGEudGl0bGUpLmxvY2FsZUNvbXBhcmUoU3RyaW5nKGIudGl0bGUpLCdjcycpKSl7CiAgICAgIGNvbnN0IGRhdGU9cGFydHMoc2xvdC5zdGFydCkuZGF0ZTsKICAgICAgaWYoIWdyb3Vwcy5oYXMoZGF0ZSkpZ3JvdXBzLnNldChkYXRlLHtkYXRlLHNsb3RzOltdLHRpbWVzOm5ldyBNYXAoKSx0aGVyYXBpc3RzOm5ldyBTZXQoKX0pOwogICAgICBjb25zdCBncm91cD1ncm91cHMuZ2V0KGRhdGUpO2dyb3VwLnNsb3RzLnB1c2goc2xvdCk7Z3JvdXAudGltZXMuc2V0KHBhcnRzKHNsb3Quc3RhcnQpLnRpbWUsc2xvdC5zdGFydCk7Z3JvdXAudGhlcmFwaXN0cy5hZGQoc2xvdC5yZXNvdXJjZUlkKTsKICAgIH0KICAgIHJldHVybiBbLi4uZ3JvdXBzLnZhbHVlcygpXS5tYXAoZz0+KHtkYXRlOmcuZGF0ZSxzbG90czpnLnNsb3RzLHByZXZpZXc6Wy4uLmcudGltZXMudmFsdWVzKCldLnNsaWNlKDAsMyksbW9yZVRpbWVzOk1hdGgubWF4",
      "KDAsZy50aW1lcy5zaXplLTMpLHRoZXJhcGlzdENvdW50OmcudGhlcmFwaXN0cy5zaXplfSkpOwogIH0KICBmdW5jdGlvbiBzZXJpZXNTdGF0dXMocGxhbixjb3VudCxmaXJzdEJlZm9yZT1JbmZpbml0eSl7CiAgICBjb25zdCBwb3NpdGlvbnM9cGxhbi5tYXAocz0+cy5zZXJpZXNQb3NpdGlvbik7CiAgICBjb25zdCB2YWxpZFBvc2l0aW9ucz1wb3NpdGlvbnMuZXZlcnkoKHAsaSk9Pk51bWJlci5pc0ludGVnZXIocCkmJnA+PTEmJnA8PWNvdW50JiYoaT09PTB8fHA+cG9zaXRpb25zW2ktMV0pKTsKICAgIGNvbnN0IHZhbGlkT3JkZXI9cGxhbi5ldmVyeSgocyxpKT0+TnVtYmVyLmlzRmluaXRlKHMuc3RhcnQpJiZOdW1iZXIuaXNGaW5pdGUocy5lbmQpJiZzLmVuZD5zLnN0YXJ0JiYoaT09PTB8fHNlcmllc1NlcGFyYXRlZChwbGFuW2ktMV0scykpKTsKICAgIGNvbnN0IGZpcnN0TGF0ZT0hIXBsYW4ubGVuZ3RoJiZwbGFuWzBdLnN0YXJ0Pj1maXJzdEJlZm9yZTsKICAgIHJldHVybntjb21wbGV0ZTpwbGFuLmxlbmd0aD09PWNvdW50JiZ2YWxpZFBvc2l0aW9ucyYmdmFsaWRPcmRlciYmIWZpcnN0TGF0ZSxmaXJzdExhdGV9OwogIH0KICBmdW5jdGlvbiBzZXJpZXNBZGRpdGlvbnMoc2xvdHMscGxhbixjb3VudCxmaXJzdEJlZm9yZT1JbmZpbml0eSl7CiAgICBpZihwbGFuLmxlbmd0aD49Y291bnQpcmV0dXJuW107CiAgICBjb25zdCBsYXN0PXBsYW4ucmVkdWNlKChsYXRlc3Qsc2xvdCk9PiFsYXRlc3R8fHNsb3Quc3RhcnQ+bGF0ZXN0LnN0YXJ0P3Nsb3Q6",
      "bGF0ZXN0LG51bGwpOwogICAgY29uc3QgZm91bmQ9W107CiAgICBmb3IoY29uc3QgY2FuZGlkYXRlIG9mIHNsb3RzKXsKICAgICAgaWYobGFzdCYmKGNhbmRpZGF0ZS5zdGFydDw9bGFzdC5zdGFydHx8IXNlcmllc1NlcGFyYXRlZChsYXN0LGNhbmRpZGF0ZSkpKWNvbnRpbnVlOwogICAgICBpZighbGFzdCYmY2FuZGlkYXRlLnN0YXJ0Pj1maXJzdEJlZm9yZSljb250aW51ZTsKICAgICAgaWYocGxhbi5zb21lKHM9PnBhcnRzKHMuc3RhcnQpLmRhdGU9PT1wYXJ0cyhjYW5kaWRhdGUuc3RhcnQpLmRhdGV8fGNhbmRpZGF0ZS5zdGFydDxzLmVuZCYmY2FuZGlkYXRlLmVuZD5zLnN0YXJ0KSljb250aW51ZTsKICAgICAgZm91bmQucHVzaCh7Li4uY2FuZGlkYXRlLHNlcmllc1Bvc2l0aW9uOnBsYW4ubGVuZ3RoKzF9KTsKICAgIH0KICAgIHJldHVybiBmb3VuZC5zb3J0KChhLGIpPT5hLnN0YXJ0LWIuc3RhcnR8fFN0cmluZyhhLnRpdGxlKS5sb2NhbGVDb21wYXJlKFN0cmluZyhiLnRpdGxlKSwnY3MnKSk7CiAgfQogIGZ1bmN0aW9uIGFsdGVybmF0aXZlQWxsb3dlZChjYW5kaWRhdGUsY3VycmVudCxwbGFuLGluZGV4LGZpcnN0QmVmb3JlPUluZmluaXR5LG1vZGU9bnVsbCkgewogICAgaWYoY2FuZGlkYXRlLnJlc291cmNlSWQ9PT1jdXJyZW50LnJlc291cmNlSWQmJmNhbmRpZGF0ZS5zdGFydD09PWN1cnJlbnQuc3RhcnQmJmNhbmRpZGF0ZS5lbmQ9PT1jdXJyZW50LmVuZClyZXR1cm4gZmFsc2U7CiAgICBjb25zdCBzYW1lRGF5PXBhcnRzKGNhbmRpZGF0ZS5z",
      "dGFydCkuZGF0ZT09PXBhcnRzKGN1cnJlbnQuc3RhcnQpLmRhdGU7CiAgICBpZihtb2RlPT09J3RpbWUnJiYoIXNhbWVEYXl8fGNhbmRpZGF0ZS5zdGFydD09PWN1cnJlbnQuc3RhcnQpKXJldHVybiBmYWxzZTsKICAgIGlmKG1vZGU9PT0nZGF5JyYmc2FtZURheSlyZXR1cm4gZmFsc2U7CiAgICBpZighcGxhbilyZXR1cm4gY2FuZGlkYXRlLnN0YXJ0PGZpcnN0QmVmb3JlOwogICAgaWYoaW5kZXg9PT0wJiZjYW5kaWRhdGUuc3RhcnQ+PWZpcnN0QmVmb3JlKXJldHVybiBmYWxzZTsKICAgIGNvbnN0IGRhdGU9cGFydHMoY2FuZGlkYXRlLnN0YXJ0KS5kYXRlOwogICAgZm9yKGxldCBpPTA7aTxwbGFuLmxlbmd0aDtpKyspaWYoaSE9PWluZGV4KXsKICAgICAgaWYocGFydHMocGxhbltpXS5zdGFydCkuZGF0ZT09PWRhdGUpcmV0dXJuIGZhbHNlOwogICAgICBpZihjYW5kaWRhdGUuc3RhcnQ8cGxhbltpXS5lbmQmJmNhbmRpZGF0ZS5lbmQ+cGxhbltpXS5zdGFydClyZXR1cm4gZmFsc2U7CiAgICB9CiAgICBpZihpbmRleD4wJiYhc2VyaWVzU2VwYXJhdGVkKHBsYW5baW5kZXgtMV0sY2FuZGlkYXRlKSlyZXR1cm4gZmFsc2U7CiAgICBpZihpbmRleCsxPHBsYW4ubGVuZ3RoJiYhc2VyaWVzU2VwYXJhdGVkKGNhbmRpZGF0ZSxwbGFuW2luZGV4KzFdKSlyZXR1cm4gZmFsc2U7CiAgICByZXR1cm4gdHJ1ZTsKICB9CiAgZnVuY3Rpb24gcGF0aWVudENhcmRLZXkocGF0aG5hbWUpIHsKICAgIGNvbnN0IG1hdGNoID0gL15cL3BhdGllbnRzXC8oPzpkZXRhaWxcLyk/",
      "KFswLTldK3xbMC05YS1mXXs4fS1bMC05YS1mXXs0fS1bMC05YS1mXXs0fS1bMC05YS1mXXs0fS1bMC05YS1mXXsxMn0pKD86XC98JCkvaS5leGVjKHBhdGhuYW1lKTsKICAgIHJldHVybiBtYXRjaCA/IG1hdGNoWzFdIDogbnVsbDsKICB9CiAgZnVuY3Rpb24gcHJldmlld01vZGVsKHNsb3QsIHJlc291cmNlLCBldmVudHMsIG5vdyA9IERhdGUubm93KCksIGluY2x1ZGVPdmVydGltZT10cnVlLCBibG9ja2luZykgewogICAgaWYgKCFzbG90IHx8IHNsb3QucmVzb3VyY2VJZCAhPT0gcmVzb3VyY2UuaWQgfHwgIU51bWJlci5pc0Zpbml0ZShzbG90LnN0YXJ0KSB8fCAhTnVtYmVyLmlzRmluaXRlKHNsb3QuZW5kKSB8fCBzbG90LmVuZCA8PSBzbG90LnN0YXJ0KQogICAgICB0aHJvdyBFcnJvcignTmVwbGF0bsO9IHRlcm3DrW4gbsOhaGxlZHUuJyk7CiAgICBjb25zdCBkYXRlID0gcGFydHMoc2xvdC5zdGFydCkuZGF0ZTsKICAgIGNvbnN0IGZyb20gPSBsb2NhbE1zKGRhdGUsICcwMDowMDowMCcpLCB0byA9IGxvY2FsTXMobmV4dERheShkYXRlKSwgJzAwOjAwOjAwJyk7CiAgICBjb25zdCBkdXJhdGlvbiA9IChzbG90LmVuZCAtIHNsb3Quc3RhcnQpIC8gTUlOOwogICAgY29uc3QgcmVzdWx0ID0gZmluZFNsb3RzKHsgcmVzb3VyY2UsIGV2ZW50cywgZnJvbTogc2xvdC5zdGFydCwgdG86IHNsb3QuZW5kLCBkdXJhdGlvbiwgbm93LCBsaW1pdDogMiwgaW5jbHVkZU92ZXJ0aW1lLCBibG9ja2luZyB9KTsKICAgIGNvbnN0IGZyZWUgPSByZXN1bHQuc2xvdHMu",
      "c29tZShzID0+IHMuc3RhcnQgPT09IHNsb3Quc3RhcnQgJiYgcy5lbmQgPT09IHNsb3QuZW5kKTsKICAgIGNvbnN0IGJ1c3kgPSBldmVudHMuZmlsdGVyKGUgPT4gKGUuZXh0ZW5kZWRQcm9wcz8uZXZlbnRfdHlwZSE9PSdFeHRyYU9mZmljZUhvdXJzJ3x8aXNVbmF2YWlsYWJsZUV2ZW50KGUsYmxvY2tpbmcpKSAmJiAoQXJyYXkuaXNBcnJheShlLnJlc291cmNlSWRzKSA/IGUucmVzb3VyY2VJZHMgOiBbZS5yZXNvdXJjZUlkIHx8IGUuZXh0ZW5kZWRQcm9wcz8udXNlcl9pZF0pLmluY2x1ZGVzKHJlc291cmNlLmlkKSkKICAgICAgLm1hcChlID0+ICh7IHN0YXJ0OiBpbnN0YW50KGUuc3RhcnQpLCBlbmQ6IGluc3RhbnQoZS5lbmQpLGlzTHVuY2g6aXNMdW5jaEV2ZW50KGUpIH0pKQogICAgICAuZmlsdGVyKGUgPT4gZS5zdGFydCA8IHRvICYmIGUuZW5kID4gZnJvbSkubWFwKGUgPT4gKHtzdGFydDogTWF0aC5tYXgoZnJvbSxlLnN0YXJ0KSxlbmQ6IE1hdGgubWluKHRvLGUuZW5kKSxpc0x1bmNoOmUuaXNMdW5jaH0pKTsKICAgIGlmKGN6UHVibGljSG9saWRheShkYXRlKSlidXN5LnB1c2goe3N0YXJ0OmZyb20sZW5kOnRvLGlzTHVuY2g6ZmFsc2V9KTsKICAgIGZvcihjb25zdCBibG9jayBvZiBtZWV0aW5nQnVzeShyZXNvdXJjZS5pZCxmcm9tLHRvLG1lZXRpbmdSdWxlcyhibG9ja2luZykpKWJ1c3kucHVzaCh7c3RhcnQ6TWF0aC5tYXgoZnJvbSxibG9jay5mcm9tKSxlbmQ6TWF0aC5taW4odG8sYmxvY2sudG8pLGlzTHVuY2g6ZmFsc2UsbWVldGluZ1Rp",
      "dGxlOmJsb2NrLnRpdGxlfSk7CiAgICBjb25zdCB3ZWVrZGF5PW5ldyBEYXRlKGRhdGUrJ1QxMjowMDowMFonKS5nZXRVVENEYXkoKTsKICAgIGNvbnN0IHdvcmtpbmc9Y3pQdWJsaWNIb2xpZGF5KGRhdGUpP1tdOm1lcmdlKFsuLi4oaW5jbHVkZU92ZXJ0aW1lP2V4dHJhT2ZmaWNlUGVyaW9kcyhyZXNvdXJjZSxldmVudHMsZnJvbSx0byxibG9ja2luZyk6W10pLC4uLndvcmtSdWxlcyhyZXNvdXJjZSkuZmlsdGVyKHJ1bGU9PnJ1bGUuZGF5c09mV2Vlay5pbmNsdWRlcyh3ZWVrZGF5KSkKICAgICAgLm1hcChydWxlPT5bTWF0aC5tYXgoZnJvbSxsb2NhbE1zKGRhdGUscnVsZS5zdGFydFRpbWUpKSxNYXRoLm1pbih0byxsb2NhbE1zKGRhdGUscnVsZS5lbmRUaW1lKSldKQogICAgICAuZmlsdGVyKChbc3RhcnQsZW5kXSk9PnN0YXJ0PGVuZCldKS5tYXAoKFtzdGFydCxlbmRdKT0+KHtzdGFydCxlbmR9KSk7CiAgICByZXR1cm4geyBkYXRlLCBmcm9tLCB0bywgZnJlZSwgYnVzeSwgd29ya2luZyB9OwogIH0KICBpZiAodHlwZW9mIHdpbmRvdyA9PT0gJ3VuZGVmaW5lZCcpIHsKICAgIGlmICh0eXBlb2YgbW9kdWxlICE9PSAndW5kZWZpbmVkJykgbW9kdWxlLmV4cG9ydHMgPSB7IG5hdGl2ZU1lZXRpbmdFdmVudE1hdGNoZXMsbGVhcm5OYXRpdmVNZWV0aW5nUHJvZmlsZSxuYXRpdmVNZWV0aW5nUmVxdWVzdCxuYXRpdmVQcm9maWxlU2NvcGUsc3luY2hyb25pemVOYXRpdmVNZWV0aW5nLHNlcnZpY2VGb3JEdXJhdGlvbiwgc2VydmljZU5hbWVNYXRjaGVzLCBz",
      "ZXJ2aWNlT3B0aW9uTWF0Y2hlcywgcmV0cnlWaXNpdFByZXBhcmF0aW9uLCByZWNvdmVyU3RvcmVkUHJlZmVyZW5jZXMsIHZhbGlkYXRlTW9kdWxlU2V0dGluZ3MsIHJlYWRNb2R1bGVTZXR0aW5ncywgbW9kdWxlU2V0dGluZ0VudHJpZXMsIHdyaXRlU2V0dGluZ3NBdG9taWNhbGx5LCBhdmFpbGFiaWxpdHlPbmx5LCBub3JtYWxpemVTdHJpY3RBdmFpbGFiaWxpdHksIHZvdWNoZXJGaXJzdEJlZm9yZSwgdmFsaWRhdGVNZWV0aW5nQmxvY2tzLCBtZWV0aW5nQnVzeSwgbWVldGluZ0NvbmZsaWN0LCBtZWV0aW5nTWVzc2FnZSwgY3pQdWJsaWNIb2xpZGF5LCBjekhvbGlkYXlCdXN5LCBob2xpZGF5SW5JbnRlcnZhbCwgcGFyc2VWaXNpdERhdGUsIHZpc2l0Um93VGltZSwgbmVhcmVzdFZpc2l0Um93LCBpbnN1cmFuY2VDb2RlLCBzeW5jSW5zdXJhbmNlQ29kZXMsIGhhc0Nhc2hUYWcsIHN5bmNDYXNoRXZlbnRzLCB2b3VjaGVyVmlzaXRTdGF0dXMsIGNhbGVuZGFyV2Vla0xhYmVsLCB0b2RheUV2ZW50U3RhdHVzLCBwYXRpZW50Q2FyZEtleSwgcHJldmlld01vZGVsLCBzZXJpZXNTZXBhcmF0ZWQsIHdvcmtpbmdSZXNvdXJjZVN0YXR1cywgc2VyaWVzU3RhdHVzLCBzZXJpZXNBZGRpdGlvbnMsIHZhbGlkYXRlUGF0aWVudFByZWZlcmVuY2VzLCBwYXRpZW50QWxsb3dzLCBhbHRlcm5hdGl2ZUFsbG93ZWQsIGdyb3VwU2xvdHNCeURheSwgcGxhblNlcmllcywgd29ya2luZ1Jlc291cmNlcywgdmFsaWRhdGVQcmVmZXJlbmNlcywgdmFsaWRhdGVCdW5kbGUsIG1ha2VB",
      "cHBlYXJhbmNlLCBQTFVTX0RFRkFVTFRTLCBmaW5kU2xvdHMsIGZpbmRBbGxTbG90cywgbG9jYWxNcywgYXJyYXlPZiwgcGFydHMsIHJhbmdlQ2h1bmtzLCBsb2FkUmFuZ2UsIHBpY2tlclBlcmlvZCwgY2hvb3NlUGlja2VyRGF0ZSB9OwogICAgcmV0dXJuOwogIH0KICBpZiAod2luZG93Ll9fZnl6aW9uRnJlZVNsb3RzSW5zdGFsbGVkKSByZXR1cm47CiAgd2luZG93Ll9fZnl6aW9uRnJlZVNsb3RzSW5zdGFsbGVkID0gdHJ1ZTsKICB0cnkge2FjdGl2ZU1lZXRpbmdCbG9ja3M9dmFsaWRhdGVNZWV0aW5nQmxvY2tzKEpTT04ucGFyc2UobG9jYWxTdG9yYWdlLmdldEl0ZW0oUExVU19LRVkpfHwne30nKS5tZWV0aW5nQmxvY2tzfHxbXSk7fWNhdGNoKF8pe30KICBsZXQgcmVkcmF3TWVldGluZ0Jsb2Nrcz0oKT0+e307CiAgZnVuY3Rpb24gdXBkYXRlQWN0aXZlTWVldGluZ3MoYmxvY2tzKXthY3RpdmVNZWV0aW5nQmxvY2tzPWJsb2NrcztyZWRyYXdNZWV0aW5nQmxvY2tzKCk7fQoKICAvLyBMb2NhbCBjYWxlbmRhciBhbmQgdmlzaXQtZm9ybSBwcm90ZWN0aW9uOyBubyBuZXR3b3JrIHdyaXRlcy4KICBmdW5jdGlvbiBpbnN0YWxsQ3pIb2xpZGF5Q2FsZW5kYXJHdWFyZCgpIHsKICAgIGNvbnN0IGNvbHVtbnM9Jy5mYy10aW1lZ3JpZC1jb2xbZGF0YS1kYXRlXSwuZmMtZGF5Z3JpZC1kYXlbZGF0YS1kYXRlXSc7CiAgICBjb25zdCBoZWFkZXJzPScuZmMtY29sLWhlYWRlci1jZWxsW2RhdGEtZGF0ZV0nOwogICAgY29uc3Qgc2VsZWN0b3I9Y29sdW1ucysnLCcr",
      "aGVhZGVyczsKICAgIGNvbnN0IHN0eWxlPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3N0eWxlJyk7CiAgICBzdHlsZS50ZXh0Q29udGVudD0nW2RhdGEtZnl6aW9uLWN6LWhvbGlkYXldLmZjLXRpbWVncmlkLWNvbCxbZGF0YS1meXppb24tY3otaG9saWRheV0uZmMtZGF5Z3JpZC1kYXl7YmFja2dyb3VuZC1jb2xvcjpyZ2JhKDE4NSw2NSw2NSwuMTQpIWltcG9ydGFudDt9W2RhdGEtZnl6aW9uLWN6LWhvbGlkYXldLmZjLWNvbC1oZWFkZXItY2VsbHtiYWNrZ3JvdW5kLWNvbG9yOnJnYmEoMTg1LDY1LDY1LC4yMikhaW1wb3J0YW50O30gLmZ5emlvbi1jei1ob2xpZGF5LWxhYmVse2Rpc3BsYXk6YmxvY2s7Y29sb3I6I2E1MmEzNTtmb250LXNpemU6MTJweDtmb250LXdlaWdodDo3MDA7d2hpdGUtc3BhY2U6bm9ybWFsO3RleHQtYWxpZ246Y2VudGVyO30nOwogICAgZnVuY3Rpb24gcmVmcmVzaCgpewogICAgICBpZighc3R5bGUuaXNDb25uZWN0ZWQgJiYgZG9jdW1lbnQuZG9jdW1lbnRFbGVtZW50KWRvY3VtZW50LmRvY3VtZW50RWxlbWVudC5hcHBlbmQoc3R5bGUpOwogICAgICBjb25zdCBjYWxlbmRhcj0vXlwvY2FsZW5kYXIoPzpcL3wkKS8udGVzdChsb2NhdGlvbi5wYXRobmFtZSk7CiAgICAgIGZvcihjb25zdCBub2RlIG9mIGRvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGwoc2VsZWN0b3IrJyxbZGF0YS1meXppb24tY3otaG9saWRheV0nKSl7CiAgICAgICAgY29uc3QgbmFtZT1jYWxlbmRhciYmbm9kZS5tYXRjaGVzKHNlbGVjdG9yKT9jelB1YmxpY0hv",
      "bGlkYXkobm9kZS5kYXRhc2V0LmRhdGV8fCcnKTonJzsKICAgICAgICBpZihuYW1lKXsKICAgICAgICAgIGlmKG5vZGUuZGF0YXNldC5meXppb25DekhvbGlkYXkhPT1uYW1lKW5vZGUuZGF0YXNldC5meXppb25DekhvbGlkYXk9bmFtZTsKICAgICAgICAgIGlmKG5vZGUubWF0Y2hlcyhoZWFkZXJzKSYmIW5vZGUucXVlcnlTZWxlY3RvcignLmZ5emlvbi1jei1ob2xpZGF5LWxhYmVsJykpewogICAgICAgICAgICBjb25zdCBsYWJlbD1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdzcGFuJyk7bGFiZWwuY2xhc3NOYW1lPSdmeXppb24tY3otaG9saWRheS1sYWJlbCc7bGFiZWwudGV4dENvbnRlbnQ9J/CflJIgJytuYW1lO25vZGUuYXBwZW5kKGxhYmVsKTsKICAgICAgICAgIH0gZWxzZSBpZihub2RlLm1hdGNoZXMoaGVhZGVycykpewogICAgICAgICAgICBjb25zdCBsYWJlbD1ub2RlLnF1ZXJ5U2VsZWN0b3IoJy5meXppb24tY3otaG9saWRheS1sYWJlbCcpO2lmKGxhYmVsJiZsYWJlbC50ZXh0Q29udGVudCE9PSfwn5SSICcrbmFtZSlsYWJlbC50ZXh0Q29udGVudD0n8J+UkiAnK25hbWU7CiAgICAgICAgICB9CiAgICAgICAgfWVsc2UgaWYobm9kZS5oYXNBdHRyaWJ1dGUoJ2RhdGEtZnl6aW9uLWN6LWhvbGlkYXknKSl7CiAgICAgICAgICBub2RlLnJlbW92ZUF0dHJpYnV0ZSgnZGF0YS1meXppb24tY3otaG9saWRheScpO25vZGUucXVlcnlTZWxlY3RvcignLmZ5emlvbi1jei1ob2xpZGF5LWxhYmVsJyk/LnJlbW92ZSgpOwogICAgICAgIH0KICAgICAgfQog",
      "ICAgfQogICAgbGV0IHF1ZXVlZD1mYWxzZTsKICAgIGZ1bmN0aW9uIHNjaGVkdWxlKCl7aWYoIXF1ZXVlZCl7cXVldWVkPXRydWU7cmVxdWVzdEFuaW1hdGlvbkZyYW1lKCgpPT57cXVldWVkPWZhbHNlO3JlZnJlc2goKTt9KTt9fQogICAgY29uc3Qgb2JzZXJ2ZXI9bmV3IE11dGF0aW9uT2JzZXJ2ZXIoc2NoZWR1bGUpOwogICAgZnVuY3Rpb24gc3RhcnQoKXtpZighZG9jdW1lbnQuZG9jdW1lbnRFbGVtZW50KXtzZXRUaW1lb3V0KHN0YXJ0LDMwKTtyZXR1cm47fW9ic2VydmVyLm9ic2VydmUoZG9jdW1lbnQuZG9jdW1lbnRFbGVtZW50LHtzdWJ0cmVlOnRydWUsY2hpbGRMaXN0OnRydWUsYXR0cmlidXRlczp0cnVlLGF0dHJpYnV0ZUZpbHRlcjpbJ2RhdGEtZGF0ZSddfSk7c2NoZWR1bGUoKTt9CiAgICBzdGFydCgpOwogICAgbGV0IGxhc3RBbGVydD0wOwogICAgZnVuY3Rpb24gc3RvcChldmVudCxuYW1lKXtldmVudC5wcmV2ZW50RGVmYXVsdCgpO2V2ZW50LnN0b3BJbW1lZGlhdGVQcm9wYWdhdGlvbigpO2lmKERhdGUubm93KCktbGFzdEFsZXJ0PjcwMCl7bGFzdEFsZXJ0PURhdGUubm93KCk7YWxlcnQobmFtZSsnIOKAkyByZXplcnZhY2UgamUgdmUgRnl6aW9uKyB6YWJsb2tvdsOhbmEuJyk7fX0KICAgIGZ1bmN0aW9uIGNhbGVuZGFyR3VhcmQoZXZlbnQpewogICAgICBpZighL15cL2NhbGVuZGFyKD86XC98JCkvLnRlc3QobG9jYXRpb24ucGF0aG5hbWUpfHwhKGV2ZW50LnRhcmdldCBpbnN0YW5jZW9mIEVsZW1lbnQpKXJldHVybjsKICAgICAgaWYo",
      "ZXZlbnQudGFyZ2V0LmNsb3Nlc3QoJy5mYy1ldmVudCwuZmMtbW9yZS1saW5rLGJ1dHRvbixpbnB1dCxhLFtyb2xlPSJidXR0b24iXScpKXJldHVybjsKICAgICAgbGV0IGNvbD1ldmVudC50YXJnZXQuY2xvc2VzdChjb2x1bW5zKTsKICAgICAgaWYoIWNvbCYmZXZlbnQudGFyZ2V0LmNsb3Nlc3QoJy5mYy10aW1lZ3JpZC1ib2R5JykmJk51bWJlci5pc0Zpbml0ZShldmVudC5jbGllbnRYKSl7CiAgICAgICAgY29sPVsuLi5kb2N1bWVudC5xdWVyeVNlbGVjdG9yQWxsKGNvbHVtbnMpXS5maW5kKG5vZGU9Pntjb25zdCByPW5vZGUuZ2V0Qm91bmRpbmdDbGllbnRSZWN0KCk7cmV0dXJuIHIud2lkdGg+MCYmci5oZWlnaHQ+MCYmZXZlbnQuY2xpZW50WD49ci5sZWZ0JiZldmVudC5jbGllbnRYPHIucmlnaHQmJmV2ZW50LmNsaWVudFk+PXIudG9wJiZldmVudC5jbGllbnRZPHIuYm90dG9tO30pOwogICAgICB9CiAgICAgIGNvbnN0IG5hbWU9Y29sJiZjelB1YmxpY0hvbGlkYXkoY29sLmRhdGFzZXQuZGF0ZXx8JycpO2lmKG5hbWUpc3RvcChldmVudCxuYW1lKTsKICAgIH0KICAgIGZvcihjb25zdCB0eXBlIG9mIFsncG9pbnRlcmRvd24nLCdtb3VzZWRvd24nLCdjbGljaycsJ3RvdWNoc3RhcnQnXSlkb2N1bWVudC5hZGRFdmVudExpc3RlbmVyKHR5cGUsY2FsZW5kYXJHdWFyZCx7Y2FwdHVyZTp0cnVlLHBhc3NpdmU6ZmFsc2V9KTsKICAgIGZ1bmN0aW9uIGZvcm1Ib2xpZGF5KGZvcm0pe3JldHVybiBmb3JtSG9saWRheUNvbmZsaWN0KGZvcm0pO30KICAgIGRv",
      "Y3VtZW50LmFkZEV2ZW50TGlzdGVuZXIoJ3N1Ym1pdCcsZXZlbnQ9Pntjb25zdCBuYW1lPWZvcm1Ib2xpZGF5KGV2ZW50LnRhcmdldCk7aWYobmFtZSlzdG9wKGV2ZW50LG5hbWUpO30sdHJ1ZSk7CiAgICBkb2N1bWVudC5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsZXZlbnQ9Pntjb25zdCBidXR0b249ZXZlbnQudGFyZ2V0IGluc3RhbmNlb2YgRWxlbWVudD9ldmVudC50YXJnZXQuY2xvc2VzdCgnYnV0dG9uLFtyb2xlPSJidXR0b24iXScpOm51bGw7aWYoIWJ1dHRvbilyZXR1cm47CiAgICAgIGlmKGJ1dHRvbi5nZXRBdHRyaWJ1dGUoJ3R5cGUnKSE9PSdzdWJtaXQnJiYhL151bG/Fvml0KD86XHN8JCkvaS50ZXN0KGJ1dHRvbi50ZXh0Q29udGVudC50cmltKCkpKXJldHVybjsKICAgICAgY29uc3QgbmFtZT1mb3JtSG9saWRheShidXR0b24uZm9ybXx8YnV0dG9uLmNsb3Nlc3QoJ2Zvcm0ucS1mb3JtJykpO2lmKG5hbWUpc3RvcChldmVudCxuYW1lKTsKICAgIH0sdHJ1ZSk7CiAgfQogIGluc3RhbGxDekhvbGlkYXlDYWxlbmRhckd1YXJkKCk7CgogIGZ1bmN0aW9uIGZvcm1Ib2xpZGF5Q29uZmxpY3QoZm9ybSl7CiAgICBpZighZm9ybT8ubWF0Y2hlcygnZm9ybS5xLWZvcm0nKXx8IVsuLi5mb3JtLnF1ZXJ5U2VsZWN0b3JBbGwoJy5xLWZpZWxkX19iZWZvcmUgcCcpXS5zb21lKHA9Pm5vcm1hbGl6ZShwLnRleHRDb250ZW50KS5yZXBsYWNlKC9cKi9nLCcnKS50cmltKCk9PT0na2xpZW50JykpcmV0dXJuICcnOwogICAgY29uc3QgZ3JvdXA9Zm9ybS5xdWVy",
      "eVNlbGVjdG9yKCcuZGF0ZS10aW1lX19pbnB1dC1ncm91cCcpO2lmKCFncm91cClyZXR1cm4gJyc7CiAgICBjb25zdCBpbnB1dHM9Wy4uLmdyb3VwLnF1ZXJ5U2VsZWN0b3JBbGwoJ2lucHV0Om5vdChbdHlwZT0iaGlkZGVuIl0pJyldOwogICAgY29uc3QgZGF0ZXM9Wy4uLm5ldyBTZXQoaW5wdXRzLm1hcChpPT5wYXJzZVZpc2l0RGF0ZShpLnZhbHVlKSkuZmlsdGVyKHY9Pi9eXGR7NH0tXGR7Mn0tXGR7Mn0kLy50ZXN0KHYpJiZjYWxlbmRhcldlZWtMYWJlbChbdl0pKSldOwogICAgaWYoZGF0ZXMubGVuZ3RoIT09MSlyZXR1cm4gJyc7CiAgICBjb25zdCBkYXRlPWRhdGVzWzBdLGhvbGlkYXk9Y3pQdWJsaWNIb2xpZGF5KGRhdGUpO2lmKGhvbGlkYXkpcmV0dXJuIGhvbGlkYXk7CiAgICBjb25zdCBzdGFydFZhbHVlcz1bLi4ubmV3IFNldChpbnB1dHMubWFwKGk9PnRpbWVNaW51dGUoaS52YWx1ZSkpLmZpbHRlcihuPT5OdW1iZXIuaXNGaW5pdGUobikmJm48MTQ0MCkpXTsKICAgIGlmKHN0YXJ0VmFsdWVzLmxlbmd0aCE9PTEpcmV0dXJuICcnOwogICAgbGV0IGR1cmF0aW9uOwogICAgdHJ5e2R1cmF0aW9uPU51bWJlcih2aXNpdEZpZWxkKGZvcm0sJ0TDqWxrYSAobWluLiknKS5xdWVyeVNlbGVjdG9yKCdpbnB1dCxzZWxlY3QnKT8udmFsdWUpO31jYXRjaChfKXt9CiAgICBpZighTnVtYmVyLmlzSW50ZWdlcihkdXJhdGlvbil8fGR1cmF0aW9uPDF8fGR1cmF0aW9uPjE0NDApcmV0dXJuICcnOwogICAgY29uc3QgbWlucz1zdGFydFZhbHVlc1swXSx0aW1l",
      "PVN0cmluZyhNYXRoLmZsb29yKG1pbnMvNjApKS5wYWRTdGFydCgyLCcwJykrJzonK1N0cmluZyhtaW5zJTYwKS5wYWRTdGFydCgyLCcwJykrJzowMCc7CiAgICB0cnl7Y29uc3QgZnJvbT1sb2NhbE1zKGRhdGUsdGltZSk7cmV0dXJuIGhvbGlkYXlJbkludGVydmFsKGZyb20sZnJvbStkdXJhdGlvbipNSU4pO31jYXRjaChfKXtyZXR1cm4gJyc7fQogIH0KICBmdW5jdGlvbiB0aW1lTWludXRlKHJhdyl7CiAgICBjb25zdCBtPS9eKFxkezEsMn0pOihbMC01XVxkKSg/OjpbMC01XVxkKT8kLy5leGVjKFN0cmluZyhyYXd8fCcnKS50cmltKCkpOwogICAgaWYoIW18fE51bWJlcihtWzFdKT4yNHx8TnVtYmVyKG1bMV0pPT09MjQmJm1bMl0hPT0nMDAnKXJldHVybiBOYU47CiAgICByZXR1cm4gTnVtYmVyKG1bMV0pKjYwK051bWJlcihtWzJdKTsKICB9CiAgZnVuY3Rpb24gdmlzaXRUaGVyYXBpc3RJZChmb3JtLHJlc291cmNlcyl7CiAgICBsZXQgZmllbGQ7CiAgICB0cnl7ZmllbGQ9dmlzaXRGaWVsZChmb3JtLCdUZXJhcGV1dCcpO31jYXRjaChfKXtyZXR1cm4gbnVsbDt9CiAgICBjb25zdCBjYW5kaWRhdGVzPVsuLi5maWVsZC5xdWVyeVNlbGVjdG9yQWxsKCdpbnB1dCxzZWxlY3QnKV0ubWFwKGU9PmUudmFsdWUpLmZpbHRlcihCb29sZWFuKTsKICAgIGNvbnN0IGJ5SWQ9cmVzb3VyY2VzLmZpbHRlcihyPT5jYW5kaWRhdGVzLmluY2x1ZGVzKHIuaWQpKTsKICAgIGlmKGJ5SWQubGVuZ3RoPT09MSlyZXR1cm4gYnlJZFswXS5pZDsKICAgIGNvbnN0IG5hbWVz",
      "PVsuLi5maWVsZC5xdWVyeVNlbGVjdG9yQWxsKCcucS1maWVsZF9fbmF0aXZlIC5lbGxpcHNpcywucS1jaGlwX19jb250ZW50LC5xLWZpZWxkX19uYXRpdmUgPiBzcGFuJyldLm1hcChlPT5ub3JtYWxpemUoZS50ZXh0Q29udGVudCkucmVwbGFjZSgvXHMrL2csJyAnKSk7CiAgICBuYW1lcy5wdXNoKC4uLmNhbmRpZGF0ZXMubWFwKHg9Pm5vcm1hbGl6ZSh4KS5yZXBsYWNlKC9ccysvZywnICcpKSk7CiAgICBjb25zdCBieU5hbWU9cmVzb3VyY2VzLmZpbHRlcihyPT5uYW1lcy5pbmNsdWRlcyhub3JtYWxpemUoci50aXRsZSkucmVwbGFjZSgvXHMrL2csJyAnKSkpOwogICAgcmV0dXJuIGJ5TmFtZS5sZW5ndGg9PT0xP2J5TmFtZVswXS5pZDpudWxsOwogIH0KICBmdW5jdGlvbiBmb3JtTWVldGluZ0NvbmZsaWN0KGZvcm0scmVzb3VyY2VzLGJsb2Nrcz1hY3RpdmVNZWV0aW5nQmxvY2tzKXsKICAgIGlmKCFibG9ja3MubGVuZ3RofHwhZm9ybT8ubWF0Y2hlcygnZm9ybS5xLWZvcm0nKXx8IVsuLi5mb3JtLnF1ZXJ5U2VsZWN0b3JBbGwoJy5xLWZpZWxkX19iZWZvcmUgcCcpXS5zb21lKHA9Pm5vcm1hbGl6ZShwLnRleHRDb250ZW50KS5yZXBsYWNlKC9cKi9nLCcnKS50cmltKCk9PT0na2xpZW50JykpcmV0dXJuICcnOwogICAgY29uc3QgZ3JvdXA9Zm9ybS5xdWVyeVNlbGVjdG9yKCcuZGF0ZS10aW1lX19pbnB1dC1ncm91cCcpO2lmKCFncm91cClyZXR1cm4gJyc7CiAgICBjb25zdCBpbnB1dHM9Wy4uLmdyb3VwLnF1ZXJ5U2VsZWN0b3JBbGwoJ2lucHV0Om5v",
      "dChbdHlwZT0iaGlkZGVuIl0pJyldOwogICAgY29uc3QgZGF0ZXM9Wy4uLm5ldyBTZXQoaW5wdXRzLm1hcChpPT5wYXJzZVZpc2l0RGF0ZShpLnZhbHVlKSkuZmlsdGVyKHY9Pi9eXGR7NH0tXGR7Mn0tXGR7Mn0kLy50ZXN0KHYpJiZjYWxlbmRhcldlZWtMYWJlbChbdl0pKSldOwogICAgaWYoZGF0ZXMubGVuZ3RoIT09MSlyZXR1cm4gJyc7CiAgICBjb25zdCBkYXRlPWRhdGVzWzBdLHJlc291cmNlSWQ9dmlzaXRUaGVyYXBpc3RJZChmb3JtLHJlc291cmNlc3x8W10pOwogICAgY29uc3QgcmVsZXZhbnQ9YmxvY2tzLmZpbHRlcihiPT5iLnRoZXJhcGlzdElkcz09PW51bGx8fCFyZXNvdXJjZUlkfHxiLnRoZXJhcGlzdElkcy5pbmNsdWRlcyhyZXNvdXJjZUlkKSk7CiAgICBpZighcmVsZXZhbnQubGVuZ3RoKXJldHVybiAnJzsKICAgIGNvbnN0IHVua25vd249KCFyZXNvdXJjZUlkPycgVGVyYXBldXRhIG5lbHplIGplZG5vem5hxI1uxJsgb3bEm8WZaXQ7IHZ5YmVydGUgamVqIHZlIGZvcm11bMOhxZlpLic6JycpOwogICAgY29uc3QgbWludXRlVmFsdWVzPVsuLi5uZXcgU2V0KGlucHV0cy5tYXAoaT0+dGltZU1pbnV0ZShpLnZhbHVlKSkuZmlsdGVyKG49Pk51bWJlci5pc0Zpbml0ZShuKSYmbjwxNDQwKSldOwogICAgaWYobWludXRlVmFsdWVzLmxlbmd0aCE9PTEpewogICAgICByZXR1cm4gcmVsZXZhbnQuc29tZShiPT5iLmRhdGU9PT1kYXRlKT8nTmEgdG90byBkYXR1bSBqZSBuYXBsw6Fub3bDoW5hIHBvcmFkYS4gTmVsemUgb3bEm8WZaXQgxI1hcyBu",
      "w6F2xaF0xJt2eS4nK3Vua25vd246Jyc7CiAgICB9CiAgICBjb25zdCBtaW5zPW1pbnV0ZVZhbHVlc1swXSxjbG9jaz1TdHJpbmcoTWF0aC5mbG9vcihtaW5zLzYwKSkucGFkU3RhcnQoMiwnMCcpKyc6JytTdHJpbmcobWlucyU2MCkucGFkU3RhcnQoMiwnMCcpKyc6MDAnOwogICAgbGV0IGZyb207CiAgICB0cnl7ZnJvbT1sb2NhbE1zKGRhdGUsY2xvY2spO31jYXRjaChfKXtyZXR1cm4gcmVsZXZhbnQuc29tZShiPT5iLmRhdGU9PT1kYXRlKT8nxIxhcyBuZWx6ZSBqZWRub3puYcSNbsSbIG92xJvFmWl0IGt2xa9saSBwb3JhZMSbIG5hIHRlbnRvIGRlbi4nOicnO30KICAgIGxldCBkdXJhdGlvbjsKICAgIHRyeXtkdXJhdGlvbj1OdW1iZXIodmlzaXRGaWVsZChmb3JtLCdEw6lsa2EgKG1pbi4pJykucXVlcnlTZWxlY3RvcignaW5wdXQsc2VsZWN0Jyk/LnZhbHVlKTt9Y2F0Y2goXyl7fQogICAgaWYoIU51bWJlci5pc0ludGVnZXIoZHVyYXRpb24pfHxkdXJhdGlvbjwxfHxkdXJhdGlvbj4xNDQwKXsKICAgICAgY29uc3QgcG9zc2libGU9cmVsZXZhbnQuZmluZChiPT5iLmRhdGU9PT1kYXRlJiZ0aW1lTWludXRlKGIuZW5kKT5taW5zKTsKICAgICAgcmV0dXJuIHBvc3NpYmxlPydOZWx6ZSBvdsSbxZlpdCBkw6lsa3UgbsOhdsWhdMSbdnkgcMWZZWQgYmxva2Fjw606ICcrbWVldGluZ01lc3NhZ2UocG9zc2libGUpK3Vua25vd246Jyc7CiAgICB9CiAgICBjb25zdCBjb25mbGljdD1tZWV0aW5nQ29uZmxpY3QocmVzb3VyY2VJZCxmcm9tLGZyb20rZHVyYXRp",
      "b24qTUlOLHJlbGV2YW50LHRydWUpOwogICAgcmV0dXJuIGNvbmZsaWN0P21lZXRpbmdNZXNzYWdlKGNvbmZsaWN0KSsoY29uZmxpY3QudGhlcmFwaXN0SWRzPT09bnVsbD8nJzp1bmtub3duKTonJzsKICB9CiAgZnVuY3Rpb24gaW5zdGFsbE1lZXRpbmdDYWxlbmRhckd1YXJkKCl7CiAgICBjb25zdCBjb2x1bW5TZWxlY3Rvcj0nLmZjLXRpbWVncmlkLWNvbFtkYXRhLWRhdGVdJzsKICAgIGNvbnN0IG92ZXJsYXlTZWxlY3Rvcj0nLmZ5emlvbi1tZWV0aW5nLW92ZXJsYXknOwogICAgY29uc3Qgc3R5bGU9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnc3R5bGUnKTtzdHlsZS5pZD0nZnl6aW9uLW1lZXRpbmctY2FsZW5kYXItc3R5bGUnOwogICAgc3R5bGUudGV4dENvbnRlbnQ9Jy5meXppb24tbWVldGluZy1vdmVybGF5e3Bvc2l0aW9uOmFic29sdXRlO2xlZnQ6MXB4O3JpZ2h0OjFweDt6LWluZGV4OjI7cG9pbnRlci1ldmVudHM6bm9uZTtvdmVyZmxvdzpoaWRkZW47Ym9yZGVyOjFweCBzb2xpZCAjOTI1NWFhOTk7Ym9yZGVyLWxlZnQ6M3B4IHNvbGlkICM4YjRlYWI7Ym9yZGVyLXJhZGl1czo0cHg7YmFja2dyb3VuZDpyZXBlYXRpbmctbGluZWFyLWdyYWRpZW50KDEzNWRlZywjZWRkYmY2NzcsI2VkZGJmNjc3IDhweCwjZjllZmZiNjYgOHB4LCNmOWVmZmI2NiAxNnB4KTtjb2xvcjojNTQyNDZlO2ZvbnQ6Ym9sZCAxMXB4LzEuMyBBcmlhbCxzYW5zLXNlcmlmO3BhZGRpbmc6M3B4IDRweDtib3gtc2l6aW5nOmJvcmRlci1ib3h9LmZjLXRpbWVncmlkLWNvbC1m",
      "cmFtZVtkYXRhLWZ5emlvbi1tZWV0aW5nLWZyYW1lXXtwb3NpdGlvbjpyZWxhdGl2ZX0nOwogICAgZnVuY3Rpb24gcm91dGVPSygpe3JldHVybiAvXlwvY2FsZW5kYXIoPzpcL3wkKS8udGVzdChsb2NhdGlvbi5wYXRobmFtZSk7fQogICAgZnVuY3Rpb24gY29sdW1ucygpe3JldHVybiBbLi4uZG9jdW1lbnQucXVlcnlTZWxlY3RvckFsbChjb2x1bW5TZWxlY3RvcildLmZpbHRlcihjPT5jLmdldENsaWVudFJlY3RzKCkubGVuZ3RoKTt9CiAgICBmdW5jdGlvbiByZXNvdXJjZUZvckNvbHVtbihjb2wpe3JldHVybiBjb2wuZGF0YXNldC5yZXNvdXJjZUlkfHxjb2wuY2xvc2VzdCgnW2RhdGEtcmVzb3VyY2UtaWRdJyk/LmRhdGFzZXQucmVzb3VyY2VJZHx8bnVsbDt9CiAgICBmdW5jdGlvbiByb3dzRm9yQ29sdW1uKGNvbCl7CiAgICAgIGNvbnN0IGdyaWQ9Y29sLmNsb3Nlc3QoJy5mYy10aW1lZ3JpZCcpfHxkb2N1bWVudDsKICAgICAgY29uc3Qgc2Vlbj1uZXcgU2V0KCkscm93cz1bXTsKICAgICAgZm9yKGNvbnN0IHJvdyBvZiBncmlkLnF1ZXJ5U2VsZWN0b3JBbGwoJy5mYy10aW1lZ3JpZC1zbG90LWxhbmVbZGF0YS10aW1lXSwuZmMtdGltZWdyaWQtc2xvdHMgdHJbZGF0YS10aW1lXScpKXsKICAgICAgICBjb25zdCB2YWx1ZT10aW1lTWludXRlKHJvdy5kYXRhc2V0LnRpbWUpLHI9cm93LmdldEJvdW5kaW5nQ2xpZW50UmVjdCgpOwogICAgICAgIGlmKCFOdW1iZXIuaXNGaW5pdGUodmFsdWUpfHxyLmhlaWdodDw9MHx8c2Vlbi5oYXModmFsdWUpKWNvbnRp",
      "bnVlOwogICAgICAgIHNlZW4uYWRkKHZhbHVlKTtyb3dzLnB1c2goe21pbnV0ZTp2YWx1ZSx0b3A6ci50b3AsYm90dG9tOnIuYm90dG9tfSk7CiAgICAgIH0KICAgICAgcmV0dXJuIHJvd3Muc29ydCgoYSxiKT0+YS5taW51dGUtYi5taW51dGUpOwogICAgfQogICAgZnVuY3Rpb24geUF0TWludXRlKHJvd3MsbWludXRlKXsKICAgICAgaWYoIXJvd3MubGVuZ3RoKXJldHVybiBudWxsOwogICAgICBjb25zdCBmaXJzdD1yb3dzWzBdLGxhc3Q9cm93c1tyb3dzLmxlbmd0aC0xXSxzdGVwPXJvd3MubGVuZ3RoPjE/cm93c1sxXS5taW51dGUtZmlyc3QubWludXRlOjE1OwogICAgICBpZihtaW51dGU8PWZpcnN0Lm1pbnV0ZSlyZXR1cm4gZmlyc3QudG9wOwogICAgICBpZihtaW51dGU+PWxhc3QubWludXRlK3N0ZXApcmV0dXJuIGxhc3QuYm90dG9tOwogICAgICBmb3IobGV0IGk9MDtpPHJvd3MubGVuZ3RoO2krKyl7CiAgICAgICAgY29uc3Qgcm93PXJvd3NbaV0sbmV4dD1yb3dzW2krMV0sZW5kPW5leHQ/Lm1pbnV0ZT8/cm93Lm1pbnV0ZStzdGVwOwogICAgICAgIGlmKG1pbnV0ZT49cm93Lm1pbnV0ZSYmbWludXRlPD1lbmQpcmV0dXJuIHJvdy50b3ArKHJvdy5ib3R0b20tcm93LnRvcCkqKG1pbnV0ZS1yb3cubWludXRlKS8oZW5kLXJvdy5taW51dGUpOwogICAgICB9CiAgICAgIHJldHVybiBudWxsOwogICAgfQogICAgZnVuY3Rpb24gcmVmcmVzaCgpewogICAgICBpZighZG9jdW1lbnQuZG9jdW1lbnRFbGVtZW50KXJldHVybjsKICAgICAgaWYoIXN0eWxl",
      "LmlzQ29ubmVjdGVkKWRvY3VtZW50LmRvY3VtZW50RWxlbWVudC5hcHBlbmQoc3R5bGUpOwogICAgICBjb25zdCB1c2VkPW5ldyBTZXQoKTsKICAgICAgaWYocm91dGVPSygpJiZhY3RpdmVNZWV0aW5nQmxvY2tzLmxlbmd0aCl7CiAgICAgICAgZm9yKGNvbnN0IGNvbCBvZiBjb2x1bW5zKCkpewogICAgICAgICAgY29uc3QgcmVzb3VyY2VJZD1yZXNvdXJjZUZvckNvbHVtbihjb2wpOwogICAgICAgICAgY29uc3QgbWF0Y2hlcz1hY3RpdmVNZWV0aW5nQmxvY2tzLmZpbHRlcihiPT5iLmRhdGU9PT1jb2wuZGF0YXNldC5kYXRlJiYoYi50aGVyYXBpc3RJZHM9PT1udWxsfHxyZXNvdXJjZUlkJiZiLnRoZXJhcGlzdElkcy5pbmNsdWRlcyhyZXNvdXJjZUlkKSkpOwogICAgICAgICAgaWYoIW1hdGNoZXMubGVuZ3RoKWNvbnRpbnVlOwogICAgICAgICAgY29uc3QgZnJhbWU9Y29sLnF1ZXJ5U2VsZWN0b3IoJy5mYy10aW1lZ3JpZC1jb2wtZnJhbWUnKTtpZighZnJhbWUpY29udGludWU7CiAgICAgICAgICBjb25zdCByb3dzPXJvd3NGb3JDb2x1bW4oY29sKTtpZighcm93cy5sZW5ndGgpY29udGludWU7CiAgICAgICAgICBjb25zdCByPWZyYW1lLmdldEJvdW5kaW5nQ2xpZW50UmVjdCgpOwogICAgICAgICAgZm9yKGNvbnN0IGIgb2YgbWF0Y2hlcyl7CiAgICAgICAgICAgIGNvbnN0IHkxPXlBdE1pbnV0ZShyb3dzLHRpbWVNaW51dGUoYi5zdGFydCkpLHkyPXlBdE1pbnV0ZShyb3dzLHRpbWVNaW51dGUoYi5lbmQpKTsKICAgICAgICAgICAgaWYoeTE9PT1udWxs",
      "fHx5Mj09PW51bGwpY29udGludWU7CiAgICAgICAgICAgIGNvbnN0IHRvcD1NYXRoLm1heCgwLHkxLXIudG9wKSxib3R0b209TWF0aC5taW4oci5oZWlnaHQseTItci50b3ApOwogICAgICAgICAgICBpZihib3R0b208PXRvcCljb250aW51ZTsKICAgICAgICAgICAgbGV0IG92ZXJsYXk9Wy4uLmZyYW1lLnF1ZXJ5U2VsZWN0b3JBbGwob3ZlcmxheVNlbGVjdG9yKV0uZmluZCh4PT54LmRhdGFzZXQubWVldGluZ0lkPT09Yi5pZCk7CiAgICAgICAgICAgIGlmKCFvdmVybGF5KXtvdmVybGF5PWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2RpdicpO292ZXJsYXkuY2xhc3NOYW1lPSdmeXppb24tbWVldGluZy1vdmVybGF5JztvdmVybGF5LmRhdGFzZXQubWVldGluZ0lkPWIuaWQ7b3ZlcmxheS5zZXRBdHRyaWJ1dGUoJ2FyaWEtaGlkZGVuJywndHJ1ZScpO2ZyYW1lLnNldEF0dHJpYnV0ZSgnZGF0YS1meXppb24tbWVldGluZy1mcmFtZScsJycpO2ZyYW1lLmFwcGVuZChvdmVybGF5KTt9CiAgICAgICAgICAgIGNvbnN0IGxhYmVsPWIudGl0bGUrJyDCtyAnK2Iuc3RhcnQrJ+KAkycrYi5lbmQrJyDCtyAnK2NhbGVuZGFyV2Vla0xhYmVsKFtiLmRhdGVdKTsKICAgICAgICAgICAgaWYob3ZlcmxheS50ZXh0Q29udGVudCE9PWxhYmVsKW92ZXJsYXkudGV4dENvbnRlbnQ9bGFiZWw7CiAgICAgICAgICAgIGlmKG92ZXJsYXkudGl0bGUhPT1sYWJlbClvdmVybGF5LnRpdGxlPWxhYmVsOwogICAgICAgICAgICBjb25zdCBwb3M9TWF0aC5yb3VuZCh0b3AqMTApLzEwKydw",
      "eCcsaGVpZ2h0PU1hdGgucm91bmQoKGJvdHRvbS10b3ApKjEwKS8xMCsncHgnOwogICAgICAgICAgICBpZihvdmVybGF5LnN0eWxlLnRvcCE9PXBvcylvdmVybGF5LnN0eWxlLnRvcD1wb3M7CiAgICAgICAgICAgIGlmKG92ZXJsYXkuc3R5bGUuaGVpZ2h0IT09aGVpZ2h0KW92ZXJsYXkuc3R5bGUuaGVpZ2h0PWhlaWdodDsKICAgICAgICAgICAgdXNlZC5hZGQob3ZlcmxheSk7CiAgICAgICAgICB9CiAgICAgICAgfQogICAgICB9CiAgICAgIGZvcihjb25zdCBub2RlIG9mIGRvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGwob3ZlcmxheVNlbGVjdG9yKSlpZighdXNlZC5oYXMobm9kZSkpe2NvbnN0IGZyYW1lPW5vZGUucGFyZW50RWxlbWVudDtub2RlLnJlbW92ZSgpO2lmKCFmcmFtZT8ucXVlcnlTZWxlY3RvcihvdmVybGF5U2VsZWN0b3IpKWZyYW1lPy5yZW1vdmVBdHRyaWJ1dGUoJ2RhdGEtZnl6aW9uLW1lZXRpbmctZnJhbWUnKTt9CiAgICB9CiAgICBsZXQgcXVldWVkPWZhbHNlOwogICAgZnVuY3Rpb24gc2NoZWR1bGUoKXtpZighcXVldWVkKXtxdWV1ZWQ9dHJ1ZTtyZXF1ZXN0QW5pbWF0aW9uRnJhbWUoKCk9PntxdWV1ZWQ9ZmFsc2U7cmVmcmVzaCgpO30pO319CiAgICByZWRyYXdNZWV0aW5nQmxvY2tzPXNjaGVkdWxlOwogICAgY29uc3Qgb2JzZXJ2ZXI9bmV3IE11dGF0aW9uT2JzZXJ2ZXIoc2NoZWR1bGUpOwogICAgZnVuY3Rpb24gc3RhcnQoKXtpZighZG9jdW1lbnQuZG9jdW1lbnRFbGVtZW50KXtzZXRUaW1lb3V0KHN0YXJ0LDMwKTtyZXR1cm47",
      "fW9ic2VydmVyLm9ic2VydmUoZG9jdW1lbnQuZG9jdW1lbnRFbGVtZW50LHtzdWJ0cmVlOnRydWUsY2hpbGRMaXN0OnRydWUsYXR0cmlidXRlczp0cnVlLGF0dHJpYnV0ZUZpbHRlcjpbJ2RhdGEtZGF0ZScsJ2RhdGEtcmVzb3VyY2UtaWQnLCdkYXRhLXRpbWUnXX0pO3NjaGVkdWxlKCk7fQogICAgc3RhcnQoKTt3aW5kb3cuYWRkRXZlbnRMaXN0ZW5lcigncmVzaXplJyxzY2hlZHVsZSk7d2luZG93LmFkZEV2ZW50TGlzdGVuZXIoJ3Njcm9sbCcsc2NoZWR1bGUsdHJ1ZSk7CiAgICAvLyBGeXppb24gY2FuIHN3YXAgdmlld3Mgd2l0aG91dCBjaGFuZ2luZyBvYnNlcnZlZCBkYXRlIGF0dHJpYnV0ZXMuCiAgICBzZXRJbnRlcnZhbChzY2hlZHVsZSwxNTAwKTsKICAgIGxldCBsYXN0QWxlcnQ9MDsKICAgIGZ1bmN0aW9uIHN0b3AoZXZlbnQsbWVzc2FnZSl7ZXZlbnQucHJldmVudERlZmF1bHQoKTtldmVudC5zdG9wSW1tZWRpYXRlUHJvcGFnYXRpb24oKTtpZihEYXRlLm5vdygpLWxhc3RBbGVydD43MDApe2xhc3RBbGVydD1EYXRlLm5vdygpO2FsZXJ0KG1lc3NhZ2UpO319CiAgICBmdW5jdGlvbiBjYWxlbmRhckd1YXJkKGV2ZW50KXsKICAgICAgaWYoIXJvdXRlT0soKXx8IWFjdGl2ZU1lZXRpbmdCbG9ja3MubGVuZ3RofHwhKGV2ZW50LnRhcmdldCBpbnN0YW5jZW9mIEVsZW1lbnQpKXJldHVybjsKICAgICAgaWYoZXZlbnQudGFyZ2V0LmNsb3Nlc3QoJy5mYy1ldmVudCwuZmMtbW9yZS1saW5rLGJ1dHRvbixpbnB1dCxhLFtyb2xlPSJidXR0b24iXSwuZmMt",
      "ZGF5Z3JpZC1kYXknKSlyZXR1cm47CiAgICAgIGNvbnN0IHA9ZXZlbnQudG91Y2hlcz8uWzBdfHxldmVudDtpZighTnVtYmVyLmlzRmluaXRlKHAuY2xpZW50WCl8fCFOdW1iZXIuaXNGaW5pdGUocC5jbGllbnRZKSlyZXR1cm47CiAgICAgIGxldCBjb2w9ZXZlbnQudGFyZ2V0LmNsb3Nlc3QoY29sdW1uU2VsZWN0b3IpOwogICAgICBpZighY29sJiZldmVudC50YXJnZXQuY2xvc2VzdCgnLmZjLXRpbWVncmlkLWJvZHknKSl7CiAgICAgICAgY29sPWNvbHVtbnMoKS5maW5kKGM9Pntjb25zdCByPWMuZ2V0Qm91bmRpbmdDbGllbnRSZWN0KCk7cmV0dXJuIHAuY2xpZW50WD49ci5sZWZ0JiZwLmNsaWVudFg8ci5yaWdodCYmcC5jbGllbnRZPj1yLnRvcCYmcC5jbGllbnRZPHIuYm90dG9tO30pOwogICAgICB9CiAgICAgIGlmKCFjb2wpcmV0dXJuOwogICAgICBjb25zdCByb3c9cm93c0ZvckNvbHVtbihjb2wpLmZpbmQocj0+cC5jbGllbnRZPj1yLnRvcCYmcC5jbGllbnRZPHIuYm90dG9tKTsKICAgICAgaWYoIXJvdylyZXR1cm47CiAgICAgIGNvbnN0IHJlc291cmNlSWQ9cmVzb3VyY2VGb3JDb2x1bW4oY29sKTsKICAgICAgLy8gVGhlIGZvcm0gdmVyaWZpZXMgdGhlIHdob2xlIHJlcXVlc3RlZCBkdXJhdGlvbiwgZXZlbiBpZiB0aGUgY2xpY2sgcHJlY2VkZXMgdGhlIGJsb2NrLgogICAgICBjb25zdCBibG9jaz1hY3RpdmVNZWV0aW5nQmxvY2tzLmZpbmQoYj0+Yi5kYXRlPT09Y29sLmRhdGFzZXQuZGF0ZSYmKGIudGhlcmFwaXN0SWRzPT09bnVsbHx8cmVz",
      "b3VyY2VJZCYmYi50aGVyYXBpc3RJZHMuaW5jbHVkZXMocmVzb3VyY2VJZCkpJiZyb3cubWludXRlPj10aW1lTWludXRlKGIuc3RhcnQpJiZyb3cubWludXRlPHRpbWVNaW51dGUoYi5lbmQpKTsKICAgICAgaWYoYmxvY2spc3RvcChldmVudCxtZWV0aW5nTWVzc2FnZShibG9jaykpOwogICAgfQogICAgZm9yKGNvbnN0IHR5cGUgb2YgWydwb2ludGVyZG93bicsJ21vdXNlZG93bicsJ3RvdWNoc3RhcnQnLCdjbGljayddKWRvY3VtZW50LmFkZEV2ZW50TGlzdGVuZXIodHlwZSxjYWxlbmRhckd1YXJkLHtjYXB0dXJlOnRydWUscGFzc2l2ZTpmYWxzZX0pOwogICAgZG9jdW1lbnQuYWRkRXZlbnRMaXN0ZW5lcignc3VibWl0JyxldmVudD0+e2NvbnN0IHJlYXNvbj1mb3JtTWVldGluZ0NvbmZsaWN0KGV2ZW50LnRhcmdldCxzdGF0ZS5yZXNvdXJjZXN8fFtdKTtpZihyZWFzb24pc3RvcChldmVudCxyZWFzb24pO30sdHJ1ZSk7CiAgICBkb2N1bWVudC5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsZXZlbnQ9PnsKICAgICAgY29uc3QgYnV0dG9uPWV2ZW50LnRhcmdldCBpbnN0YW5jZW9mIEVsZW1lbnQ/ZXZlbnQudGFyZ2V0LmNsb3Nlc3QoJ2J1dHRvbixbcm9sZT0iYnV0dG9uIl0nKTpudWxsOwogICAgICBpZighYnV0dG9ufHxidXR0b24uZ2V0QXR0cmlidXRlKCd0eXBlJykhPT0nc3VibWl0JyYmIS9edWxvxb5pdCg/OlxzfCQpL2kudGVzdChidXR0b24udGV4dENvbnRlbnQudHJpbSgpKSlyZXR1cm47CiAgICAgIGNvbnN0IHJlYXNvbj1mb3JtTWVldGluZ0Nv",
      "bmZsaWN0KGJ1dHRvbi5mb3JtfHxidXR0b24uY2xvc2VzdCgnZm9ybS5xLWZvcm0nKSxzdGF0ZS5yZXNvdXJjZXN8fFtdKTtpZihyZWFzb24pc3RvcChldmVudCxyZWFzb24pOwogICAgfSx0cnVlKTsKICB9CgogIGNvbnN0IFJFU09VUkNFX0NBQ0hFX0tFWT0nZnl6aW9uLXBsdXMtdGhlcmFwaXN0LWRpcmVjdG9yeS12MSc7CiAgZnVuY3Rpb24gcmVhZFRoZXJhcGlzdERpcmVjdG9yeSgpewogICAgdHJ5ewogICAgICBjb25zdCB2YWx1ZT1KU09OLnBhcnNlKGxvY2FsU3RvcmFnZS5nZXRJdGVtKFJFU09VUkNFX0NBQ0hFX0tFWSl8fCdudWxsJyk7CiAgICAgIGlmKCF2YWx1ZXx8IU51bWJlci5pc0Zpbml0ZSh2YWx1ZS5zYXZlZCl8fERhdGUubm93KCktdmFsdWUuc2F2ZWQ+Nyo4NjQwMDAwMHx8IUFycmF5LmlzQXJyYXkodmFsdWUucmVzb3VyY2VzKSlyZXR1cm4gbnVsbDsKICAgICAgaWYodmFsdWUucmVzb3VyY2VzLnNvbWUocj0+IXJ8fHR5cGVvZiByLmlkIT09J3N0cmluZyd8fHR5cGVvZiByLnRpdGxlIT09J3N0cmluZycpKXJldHVybiBudWxsOwogICAgICBpZihuZXcgU2V0KHZhbHVlLnJlc291cmNlcy5tYXAocj0+ci5pZCkpLnNpemUhPT12YWx1ZS5yZXNvdXJjZXMubGVuZ3RoKXJldHVybiBudWxsOwogICAgICByZXR1cm4gdmFsdWUucmVzb3VyY2VzLm1hcChyPT4oe2lkOnIuaWQsdGl0bGU6ci50aXRsZX0pKTsKICAgIH1jYXRjaChfKXtyZXR1cm4gbnVsbDt9CiAgfQogIGZ1bmN0aW9uIHNhdmVUaGVyYXBpc3REaXJlY3RvcnkocmVzb3VyY2Vz",
      "KXsKICAgIHRyeXtsb2NhbFN0b3JhZ2Uuc2V0SXRlbShSRVNPVVJDRV9DQUNIRV9LRVksSlNPTi5zdHJpbmdpZnkoe3NhdmVkOkRhdGUubm93KCkscmVzb3VyY2VzOnJlc291cmNlcy5tYXAocj0+KHtpZDpyLmlkLHRpdGxlOnIudGl0bGV9KSl9KSk7fWNhdGNoKF8pe30KICB9CiAgY29uc3Qgc3RhdGUgPSB7IHJlc291cmNlczogcmVhZFRoZXJhcGlzdERpcmVjdG9yeSgpLCBiYXRjaDogbnVsbCwgdHJhbnNwb3J0OiBudWxsLCBwZW5kaW5nOiBuZXcgU2V0KCksIGVycm9yOiAnJywgcmV2aXNpb246IDAsIGNoYW5nZXM6IDAsIHNlcTogMCwgbGF0ZXN0RXZlbnRzOiAwLCBsYXRlc3RSZXNvdXJjZXM6IDAgfTsKICBsZXQgcmVuZGVyID0gKCkgPT4ge307CiAgaW5zdGFsbE1lZXRpbmdDYWxlbmRhckd1YXJkKCk7CiAgZnVuY3Rpb24gY2xhc3NpZnkocmF3LCBtZXRob2QgPSAnR0VUJykgewogICAgdHJ5IHsKICAgICAgY29uc3QgdSA9IG5ldyBVUkwocmF3LCBsb2NhdGlvbi5ocmVmKTsKICAgICAgaWYgKHUub3JpZ2luICE9PSAnaHR0cHM6Ly9hcGkuZnl6aW9uLmN6JykgcmV0dXJuIG51bGw7CiAgICAgIGlmIChtZXRob2QudG9VcHBlckNhc2UoKSAhPT0gJ0dFVCcpIHsKICAgICAgICBzdGF0ZS5iYXRjaCA9IG51bGw7IHN0YXRlLnJldmlzaW9uKys7IHN0YXRlLmNoYW5nZXMrKzsgcmVuZGVyKCk7IHJldHVybiBudWxsOwogICAgICB9CiAgICAgIGlmICh1LnBhdGhuYW1lID09PSAnL3YxL2NhbGVuZGFyLXVzZXJzL3Jlc291cmNlcy8nKSByZXR1cm4geyB0",
      "eXBlOiAncmVzb3VyY2VzJywgdXJsOiB1IH07CiAgICAgIGlmICh1LnBhdGhuYW1lID09PSAnL3YxL2NhbGVuZGFyLXVzZXJzL2V2ZW50cy8nKSByZXR1cm4geyB0eXBlOiAnZXZlbnRzJywgdXJsOiB1IH07CiAgICB9IGNhdGNoIChfKSB7IC8qIE5lamRlIG8gc2xlZG92YW7DvSBwb8W+YWRhdmVrLiAqLyB9CiAgICByZXR1cm4gbnVsbDsKICB9CiAgZnVuY3Rpb24gYmVnaW4oaW5mbykgewogICAgY29uc3QgdG9rZW4gPSArK3N0YXRlLnNlcTsKICAgIHN0YXRlLnBlbmRpbmcuYWRkKHRva2VuKTsgc3RhdGUucmV2aXNpb24rKzsKICAgIGlmIChpbmZvLnR5cGUgPT09ICdldmVudHMnKSB7IHN0YXRlLmxhdGVzdEV2ZW50cyA9IHRva2VuOyBzdGF0ZS5iYXRjaCA9IG51bGw7IH0KICAgIGVsc2UgeyBzdGF0ZS5sYXRlc3RSZXNvdXJjZXMgPSB0b2tlbjsgfQogICAgc3RhdGUuZXJyb3IgPSAnJzsgcmVuZGVyKCk7IHJldHVybiB0b2tlbjsKICB9CiAgZnVuY3Rpb24gZmluaXNoKGluZm8sIHRva2VuLCBzdGF0dXMsIGJvZHkpIHsKICAgIHN0YXRlLnBlbmRpbmcuZGVsZXRlKHRva2VuKTsKICAgIGNvbnN0IGxhdGVzdCA9IGluZm8udHlwZSA9PT0gJ2V2ZW50cycgPyBzdGF0ZS5sYXRlc3RFdmVudHMgOiBzdGF0ZS5sYXRlc3RSZXNvdXJjZXM7CiAgICBpZiAodG9rZW4gIT09IGxhdGVzdCkgeyByZW5kZXIoKTsgcmV0dXJuOyB9CiAgICB0cnkgewogICAgICBpZiAoc3RhdHVzICE9PSAyMDApIHRocm93IEVycm9yKGBOYcSNdGVuw60gJHtpbmZvLnR5cGV9IHNl",
      "bGhhbG8gKCR7c3RhdHVzfSkuIE9ibm92dGUga2FsZW5kw6HFmS5gKTsKICAgICAgaWYgKGluZm8udHJhbnNwb3J0KSBzdGF0ZS50cmFuc3BvcnQgPSBpbmZvLnRyYW5zcG9ydDsKICAgICAgY29uc3QgdmFsdWVzID0gYXJyYXlPZihib2R5KTsKICAgICAgaWYgKGluZm8udHlwZSA9PT0gJ3Jlc291cmNlcycpIHsKICAgICAgICBjb25zdCBpZHMgPSBuZXcgU2V0KCk7CiAgICAgICAgc3RhdGUucmVzb3VyY2VzID0gdmFsdWVzLm1hcChyID0+IHsKICAgICAgICAgIGlmICghciB8fCB0eXBlb2Ygci5pZCAhPT0gJ3N0cmluZycgfHwgaWRzLmhhcyhyLmlkKSkgdGhyb3cgRXJyb3IoJ05lcGxhdG7DvSBzZXpuYW0gdGVyYXBldXTFry4nKTsKICAgICAgICAgIGlkcy5hZGQoci5pZCk7CiAgICAgICAgICByZXR1cm4geyBpZDogci5pZCwgdGl0bGU6IFN0cmluZyhyLnRpdGxlIHx8ICdUZXJhcGV1dCcpLCBidXNpbmVzc0hvdXJzOiByLmJ1c2luZXNzSG91cnMgfTsKICAgICAgICB9KTsKICAgICAgICBzYXZlVGhlcmFwaXN0RGlyZWN0b3J5KHN0YXRlLnJlc291cmNlcyk7CiAgICAgIH0gZWxzZSB7CiAgICAgICAgaWYgKFsuLi5pbmZvLnVybC5zZWFyY2hQYXJhbXMua2V5cygpXS5zb21lKGsgPT4gIVsnc3RhcnQnLCAnZW5kJywgJ3VzZXJfaWRzJ10uaW5jbHVkZXMoaykpKQogICAgICAgICAgdGhyb3cgRXJyb3IoJ1Bvxb5hZGF2ZWsgbcOhIG5lb3bEm8WZZW7DqSBmaWx0cnkuIMOacGxub3N0IHVkw6Fsb3N0w60gbmVsemUgcG90dnJkaXQuJyk7CiAgICAgICAg",
      "Y29uc3QgZnJvbSA9IGluc3RhbnQoaW5mby51cmwuc2VhcmNoUGFyYW1zLmdldCgnc3RhcnQnKSk7CiAgICAgICAgY29uc3QgdG8gPSBpbnN0YW50KGluZm8udXJsLnNlYXJjaFBhcmFtcy5nZXQoJ2VuZCcpKTsKICAgICAgICBjb25zdCBpZHMgPSBpbmZvLnVybC5zZWFyY2hQYXJhbXMuZ2V0QWxsKCd1c2VyX2lkcycpOwogICAgICAgIGlmICghaWRzLmxlbmd0aCB8fCAhKGZyb20gPCB0bykpIHRocm93IEVycm9yKCdQb8W+YWRhdmVrIG5ldXLEjXVqZSBvdsSbxZlpdGVsbsOpIG9iZG9iw60gYSB0ZXJhcGV1dHkuJyk7CiAgICAgICAgLy8gVWtsw6Fkw6FtZSBwb3V6ZSBkb3N0dXBub3N0LiBKbcOpbmEgcGFjaWVudMWvIGFuaSBwb3puw6Fta3kgbmVwxZllYsOtcsOhbWUuCiAgICAgICAgY29uc3QgZXZlbnRzID0gdmFsdWVzLm1hcChub3JtYWxpemVTdHJpY3RBdmFpbGFiaWxpdHkpLm1hcChlID0+ICh7IHN0YXJ0OiBlLnN0YXJ0LCBlbmQ6IGUuZW5kLCByZXNvdXJjZUlkOiBlLnJlc291cmNlSWQsCiAgICAgICAgICByZXNvdXJjZUlkczogZS5yZXNvdXJjZUlkcywgZGlzcGxheTogZS5kaXNwbGF5LCByZWN1cnJlbmNlX3NldHRpbmdzOiBlLnJlY3VycmVuY2Vfc2V0dGluZ3MsCiAgICAgICAgICBpc0x1bmNoOmlzTHVuY2hFdmVudChlKSxleHRlbmRlZFByb3BzOiB7IHVzZXJfaWQ6IGUuZXh0ZW5kZWRQcm9wcz8udXNlcl9pZCwgZXZlbnRfdHlwZTogZS5leHRlbmRlZFByb3BzPy5ldmVudF90eXBlIH0gfSkpOwogICAgICAgIHN0YXRlLmJhdGNoID0g",
      "eyBmcm9tLCB0bywgaWRzLCBldmVudHMsIGxvYWRlZDogRGF0ZS5ub3coKSB9OwogICAgICB9CiAgICB9IGNhdGNoIChlKSB7CiAgICAgIHN0YXRlLmVycm9yID0gZS5tZXNzYWdlOwogICAgICBpZiAoaW5mby50eXBlID09PSAnZXZlbnRzJykgc3RhdGUuYmF0Y2ggPSBudWxsOwogICAgfQogICAgc3RhdGUucmV2aXNpb24rKzsgcmVuZGVyKCk7CiAgfQogIGxldCBuYXRpdmVNZWV0aW5nVHJhaW5pbmc9bnVsbCxuYXRpdmVNZWV0aW5nUHJvZmlsZXM9W10sbmF0aXZlTWVldGluZ1RyYWluaW5nTWVzc2FnZT0nTmVqZMWZw612IGplZG5vdSBuYXXEjXRlIG5hdGl2bsOtIHrDoXBpcyBQb3JhZHkuJzsKICAvLyBQcmVzZXJ2ZSBvbmx5IHN0cnVjdHVyYWwgaW5mb3JtYXRpb24gYWJvdXQgYW4gZXhwbGljaXRseSBhcm1lZCBhdmFpbGFiaWxpdHkgYWN0aW9uLgogIGxldCBuYXRpdmVNZWV0aW5nRGlhZ25vc3RpYz1udWxsOwogIGZ1bmN0aW9uIG5hdGl2ZU1lZXRpbmdEaWFnbm9zdGljUGF0aChyYXcpewogICAgdHJ5ewogICAgICBjb25zdCB1PW5ldyBVUkwocmF3KTsKICAgICAgcmV0dXJuIHUucGF0aG5hbWUuc3BsaXQoJy8nKS5tYXAoKHAsaSk9PnsKICAgICAgICBpZighcHx8aT09PTEmJi9edlxkKyQvLnRlc3QocCkpcmV0dXJuIHA7CiAgICAgICAgcmV0dXJuIC9eKD86Y2FsZW5kYXJ8Y2FsZW5kYXItdXNlcnN8Y2FsZW5kYXItZXZlbnRzfHVzZXJzP3xldmVudHM/fGF2YWlsYWJpbGl0eXxhdmFpbGFiaWxpdGllc3x0aW1lWy1fXT9vZmZ8YWJzZW5jZXM/",
      "fGJsb2Nrcz98c2NoZWR1bGV8b2ZmaWNlLWhvdXJzfGhvbGlkYXlzP3x2YWNhdGlvbnM/fGxlYXZlfHRoZXJhcGlzdHM/fHBoeXNpb3RoZXJhcGlzdHM/fGNyZWF0ZXxlZGl0fHVwZGF0ZXxkZXRhaWx8bGlzdHxidWxrfGJhdGNofG11bHRpcGxlfG11bHRpfGFkbWlufGFkbWluaXN0cmF0aW9ufG9yZ2FuaXphdGlvbnM/fGNvbXBhbmllc3xjbGluaWNzP3xicmFuY2hlc3xhbGx8Y3JlYXRlLW1hbnl8YWRkfG1hc3N8Z3JvdXB8c3RhZmZ8ZW1wbG95ZWVzP3xyZXNvdXJjZXM/KSQvaS50ZXN0KHApP3A6JzppZCc7CiAgICAgIH0pLmpvaW4oJy8nKSsodS5zZWFyY2g/Jz9bc2tyeXRvXSc6JycpOwogICAgfWNhdGNoKF8pe3JldHVybiAnW25lem7DoW3DoSBjZXN0YV0nO30KICB9CiAgZnVuY3Rpb24gbmF0aXZlTWVldGluZ09iamVjdChwYXlsb2FkKXsKICAgIGlmKCFwYXlsb2FkfHxPYmplY3QuZ2V0UHJvdG90eXBlT2YocGF5bG9hZCkhPT1PYmplY3QucHJvdG90eXBlKXJldHVybiBudWxsOwogICAgY29uc3Qga2V5cz1PYmplY3Qua2V5cyhwYXlsb2FkKTsKICAgIGlmKGtleXMubGVuZ3RoPT09MSYmWydkYXRhJywnZXZlbnQnLCdjYWxlbmRhcl9ldmVudCcsJ2F2YWlsYWJpbGl0eScsJ3RpbWVfb2ZmJywndGltZU9mZiddLmluY2x1ZGVzKGtleXNbMF0pJiZwYXlsb2FkW2tleXNbMF1dJiZPYmplY3QuZ2V0UHJvdG90eXBlT2YocGF5bG9hZFtrZXlzWzBdXSk9PT1PYmplY3QucHJvdG90eXBlKXJldHVybiBwYXlsb2FkW2tleXNbMF1dOwogICAgcmV0dXJuIHBh",
      "eWxvYWQ7CiAgfQogIGZ1bmN0aW9uIG5hdGl2ZU1lZXRpbmdEaWFnbm9zdGljU3VtbWFyeShtZXRob2QsdXJsLHJhdyxzdGF0dXMsa2luZCxyZWFzb249JycpewogICAgbGV0IHBheWxvYWQ9bnVsbDt0cnl7aWYodHlwZW9mIHJhdz09PSdzdHJpbmcnJiZyYXcubGVuZ3RoPD0yMDAwMClwYXlsb2FkPUpTT04ucGFyc2UocmF3KTt9Y2F0Y2goXyl7fQogICAgY29uc3Qgb2JqPW5hdGl2ZU1lZXRpbmdPYmplY3QocGF5bG9hZCk7CiAgICBjb25zdCBzYWZlS2V5cz1PYmplY3QuZW50cmllcyhvYmp8fHt9KS5zbGljZSgwLDQ1KS5tYXAoKFtrLHZdKT0+KHtrZXk6L15bQS1aYS16X11bQS1aYS16MC05Xy1dezAsODB9JC8udGVzdChrKT9rOidbc2tyeXTDqSBwb2xlXScsdHlwZTp2PT09bnVsbD8nbnVsbCc6QXJyYXkuaXNBcnJheSh2KT8nYXJyYXknOnR5cGVvZiB2fSkpOwogICAgcmV0dXJuIHttZXRob2Q6U3RyaW5nKG1ldGhvZCkudG9VcHBlckNhc2UoKSxwYXRoOm5hdGl2ZU1lZXRpbmdEaWFnbm9zdGljUGF0aCh1cmwpLHN0YXR1cyxmb3JtYXQ6a2luZCxmaWVsZHM6c2FmZUtleXMscG9waXNQb3JhZGE6ISFvYmomJk9iamVjdC5lbnRyaWVzKG9iaikuc29tZSgoW2ssdl0pPT5uYXRpdmVLZXlzLnRpdGxlLmhhcyhrKSYmdHlwZW9mIHY9PT0nc3RyaW5nJyYmbm9ybWFsaXplKHYpPT09J3BvcmFkYScpLHJlYXNvbn07CiAgfQogIGZ1bmN0aW9uIG5hdGl2ZU1lZXRpbmdSZWNvcmREaWFnbm9zdGljKGluZm8scmVhc29uKXsKICAgIG5hdGl2ZU1lZXRpbmdEaWFn",
      "bm9zdGljPXt2ZXJzaW9uOicyLjEuNCcsLi4ubmF0aXZlTWVldGluZ0RpYWdub3N0aWNTdW1tYXJ5KGluZm8ubWV0aG9kLGluZm8udXJsLGluZm8ucmF3LGluZm8uc3RhdHVzLGluZm8ua2luZCxyZWFzb24pfTsKICAgIHJlZHJhd05hdGl2ZU1lZXRpbmdTdGF0ZSgpOwogIH0KCiAgdHJ5e2NvbnN0IHNhdmVkPUpTT04ucGFyc2UobG9jYWxTdG9yYWdlLmdldEl0ZW0oTkFUSVZFX01FRVRJTkdfS0VZKXx8J1tdJyk7bmF0aXZlTWVldGluZ1Byb2ZpbGVzPUFycmF5LmlzQXJyYXkoc2F2ZWQpP3NhdmVkLnNsaWNlKDAsMjApOnNhdmVkPy5zY2hlbWE9PT0xP1tzYXZlZF06W107fWNhdGNoKF8pe30KICBmdW5jdGlvbiBjdXJyZW50TmF0aXZlTWVldGluZ1Byb2ZpbGUoKXtjb25zdCBzY29wZT1uYXRpdmVQcm9maWxlU2NvcGUoc3RhdGUucmVzb3VyY2VzKTtyZXR1cm4gbmF0aXZlTWVldGluZ1Byb2ZpbGVzLmZpbmQocD0+cD8uc2NoZW1hPT09MSYmcC5zY29wZT09PXNjb3BlKXx8bnVsbDt9CiAgbGV0IHJlZHJhd05hdGl2ZU1lZXRpbmdTdGF0ZT0oKT0+e307CiAgZnVuY3Rpb24gc2V0TmF0aXZlTWVldGluZ01lc3NhZ2UobWVzc2FnZSl7bmF0aXZlTWVldGluZ1RyYWluaW5nTWVzc2FnZT1tZXNzYWdlO3JlZHJhd05hdGl2ZU1lZXRpbmdTdGF0ZSgpO30KICBmdW5jdGlvbiBuYXRpdmVNZWV0aW5nVHJhaW5pbmdBY3RpdmUoKXtyZXR1cm4gbmF0aXZlTWVldGluZ1RyYWluaW5nJiZEYXRlLm5vdygpPG5hdGl2ZU1lZXRpbmdUcmFpbmluZy5leHBpcmVzO30KICBm",
      "dW5jdGlvbiBjYW5kaWRhdGVOYXRpdmVNZWV0aW5nVVJMKHJhdyxtZXRob2QpewogICAgaWYoIW5hdGl2ZU1lZXRpbmdUcmFpbmluZ0FjdGl2ZSgpfHwhWydQT1NUJywnUFVUJywnUEFUQ0gnXS5pbmNsdWRlcyhTdHJpbmcobWV0aG9kKS50b1VwcGVyQ2FzZSgpKSlyZXR1cm4gbnVsbDsKICAgIHRyeXtjb25zdCB1PW5ldyBVUkwocmF3LGxvY2F0aW9uLmhyZWYpO3JldHVybiB1Lm9yaWdpbj09PSdodHRwczovL2FwaS5meXppb24uY3onJiZuYXRpdmVNZWV0aW5nUm91dGUodS5wYXRobmFtZSk/dS5ocmVmOm51bGw7fWNhdGNoKF8pe3JldHVybiBudWxsO30KICB9CiAgYXN5bmMgZnVuY3Rpb24gbmF0aXZlTWVldGluZ1JlYWQoYmxvY2ssaWRzKXsKICAgIGlmKCFzdGF0ZS50cmFuc3BvcnQpdGhyb3cgRXJyb3IoJ05lamTFmcOtdiBuYcSNdMSbdGUga2FsZW5kw6HFmSBGeXppb24uJyk7CiAgICBjb25zdCB1cmw9bmV3IFVSTCgnaHR0cHM6Ly9hcGkuZnl6aW9uLmN6L3YxL2NhbGVuZGFyLXVzZXJzL2V2ZW50cy8nKTsKICAgIHVybC5zZWFyY2hQYXJhbXMuc2V0KCdzdGFydCcsbmV3IERhdGUobG9jYWxNcyhibG9jay5kYXRlLCcwMDowMDowMCcpKS50b0lTT1N0cmluZygpKTsKICAgIHVybC5zZWFyY2hQYXJhbXMuc2V0KCdlbmQnLG5ldyBEYXRlKGxvY2FsTXMobmV4dERheShibG9jay5kYXRlKSwnMDA6MDA6MDAnKSkudG9JU09TdHJpbmcoKSk7CiAgICBmb3IoY29uc3QgaWQgb2YgaWRzKXVybC5zZWFyY2hQYXJhbXMuYXBwZW5kKCd1c2VyX2lkcycsaWQp",
      "OwogICAgcmV0dXJuIGFycmF5T2YoYXdhaXQgcmVhZEFwaSh1cmwsc3RhdGUudHJhbnNwb3J0LEFib3J0U2lnbmFsLnRpbWVvdXQoMjAwMDApKSk7CiAgfQogIGFzeW5jIGZ1bmN0aW9uIG9ic2VydmVOYXRpdmVNZWV0aW5nV3JpdGUodHJhaW5pbmcsdXJsLHJhdyxzdGF0dXMsbWV0aG9kPSdQT1NUJyxraW5kPSdKU09OJyl7CiAgICBpZihuYXRpdmVNZWV0aW5nVHJhaW5pbmchPT10cmFpbmluZ3x8IW5hdGl2ZU1lZXRpbmdUcmFpbmluZ0FjdGl2ZSgpfHx0cmFpbmluZy5wcm9jZXNzaW5nKXJldHVybjsKICAgIGNvbnN0IGluZm89e21ldGhvZCx1cmwscmF3LHN0YXR1cyxraW5kfTsKICAgIGxldCBwYXlsb2FkPW51bGw7CiAgICB0cnl7aWYodHlwZW9mIHJhdz09PSdzdHJpbmcnJiZyYXcubGVuZ3RoPD0yMDAwMClwYXlsb2FkPUpTT04ucGFyc2UocmF3KTt9Y2F0Y2goXyl7fQogICAgY29uc3QgdmFsdWU9bmF0aXZlTWVldGluZ09iamVjdChwYXlsb2FkKTsKICAgIGNvbnN0IG1hcmtlcj0hIXZhbHVlJiZPYmplY3QuZW50cmllcyh2YWx1ZSkuc29tZSgoW2ssdl0pPT5uYXRpdmVLZXlzLnRpdGxlLmhhcyhrKSYmdHlwZW9mIHY9PT0nc3RyaW5nJyYmbm9ybWFsaXplKHYpPT09J3BvcmFkYScpOwogICAgaWYoU3RyaW5nKG1ldGhvZCkudG9VcHBlckNhc2UoKSE9PSdQT1NUJyl7CiAgICAgIG5hdGl2ZU1lZXRpbmdSZWNvcmREaWFnbm9zdGljKGluZm8sJ8O6cHJhdmEgZXhpc3R1asOtY8OtIHVkw6Fsb3N0aTsgbmV2aG9kbsOhIHBybyBuYXXEjWVuw60nKTsK",
      "ICAgICAgc2V0TmF0aXZlTWVldGluZ01lc3NhZ2UoJ1phY2h5Y2Vuw6Egw7pwcmF2YSBleGlzdHVqw61jw61obyB2b2xuYSAoJyttZXRob2QrJykuIE5hdcSNZW7DrSBzdMOhbGUgYsSbxb7DrTogdnl0dm/FmXRlIMO6cGxuxJsgTk9Ww4kgVm9sbm8gcyB2eXBudXTDvW0gQ2Vsw70gZGVuIGEgcG9waXNlbSBQb3JhZGEuIFN0YXLDqSBWb2xubyBuZW1hxb50ZS4nKTsKICAgICAgcmV0dXJuOwogICAgfQogICAgaWYoIW1hcmtlcil7CiAgICAgIG5hdGl2ZU1lZXRpbmdSZWNvcmREaWFnbm9zdGljKGluZm8sIXZhbHVlPyd0xJtsbyBuZW7DrSByb3pwb3puYW7DvSBKU09OJzonbmVuYWxlemVuIHBvcGlzIFBvcmFkYScpOwogICAgICBzZXROYXRpdmVNZWV0aW5nTWVzc2FnZSghdmFsdWU/J1phY2h5Y2Vuw70gUE9TVCBuZW3DoSByb3pwb3puYW7DvSBmb3Jtw6F0IEpTT04uIFprb3DDrXJ1anRlIGRpYWdub3N0aWt1Lic6J1phY2h5Y2Vuw70gUE9TVCBuZW9ic2FodWplIHJvenBvem5hbsO9IHBvcGlzIFBvcmFkYS4gVnl0dm/FmXRlIG5vdsOpIFZvbG5vIHMgcMWZZXNuw71tIHBvcGlzZW0gUG9yYWRhIG5lYm8gemtvcMOtcnVqdGUgZGlhZ25vc3Rpa3UuJyk7CiAgICAgIHJldHVybjsKICAgIH0KICAgIGlmKHN0YXR1czwyMDB8fHN0YXR1cz49MzAwKXtuYXRpdmVNZWV0aW5nUmVjb3JkRGlhZ25vc3RpYyhpbmZvLCdQT1NUIG9kbcOtdG51dCcpO3NldE5hdGl2ZU1lZXRpbmdNZXNzYWdlKCdGeXppb24gb2Rtw610bCB6YWxvxb5lbsOtIFZvbG5hIChIVFRQICcr",
      "c3RhdHVzKycpLiBaa29udHJvbHVqdGUgZm9ybXVsw6HFmS4nKTtyZXR1cm47fQogICAgaWYobmV3IFVSTCh1cmwpLnNlYXJjaHx8bmV3IFVSTCh1cmwpLmhhc2gpe25hdGl2ZU1lZXRpbmdSZWNvcmREaWFnbm9zdGljKGluZm8sJ1BPU1QgbcOhIG5lb3bEm8WZZW7DqSBwYXJhbWV0cnkgVVJMJyk7c2V0TmF0aXZlTWVldGluZ01lc3NhZ2UoJ1Bvxb5hZGF2ZWsgbcOhIG5lb3bEm8WZZW7DqSBwYXJhbWV0cnkgVVJMLiBQb3JhZGEgbcWvxb5lIGLDvXQgdWxvxb5lbmEsIGFsZSBuZWx6ZSBiZXpwZcSNbsSbIG5hdcSNaXQgZGFsxaHDrSB6w6FwaXMuIFprb3DDrXJ1anRlIGRpYWdub3N0aWt1LicpO3JldHVybjt9CiAgICBjb25zdCBmdWxsRGF5PU9iamVjdC5lbnRyaWVzKHZhbHVlKS5zb21lKChba2V5LHZdKT0+L14oPzppc19mdWxsX2RheXxhbGxfZGF5fGFsbERheXxmdWxsX2RheXxpc19hbGxfZGF5fHdob2xlX2RheXxpc193aG9sZV9kYXl8aXNXaG9sZURheXx3aG9sZURheXxpc0FsbERheXxmdWxsRGF5KSQvLnRlc3Qoa2V5KSYmdj09PXRydWUpOwogICAgaWYoZnVsbERheSl7bmF0aXZlTWVldGluZ1JlY29yZERpYWdub3N0aWMoaW5mbywnY2Vsb2Rlbm7DrSB2em9yZWsnKTtzZXROYXRpdmVNZWV0aW5nTWVzc2FnZSgnWmFjaHljZW5vIGNlbG9kZW5uw60gVm9sbm8uIFBybyBiZXpwZcSNbsOpIG5hdcSNZW7DrSDEjWFzb3ZhbsO9Y2ggcG9yYWQgdnl0dm/FmXRlIG5vdsO9IHZ6b3JlayBzIHZ5cG51dMO9bSBDZWzDvSBkZW4gYSBzdGVqbsO9bSDEjWFz",
      "ZW0gamFrbyB2IFBvcmFkw6FjaC4nKTtyZXR1cm47fQogICAgdHJhaW5pbmcucHJvY2Vzc2luZz10cnVlO25hdGl2ZU1lZXRpbmdSZWNvcmREaWFnbm9zdGljKGluZm8sJ1BPU1QgemFjaHljZW47IG92xJvFmXVqaSBrYWxlbmTDocWZJyk7CiAgICBuYXRpdmVNZWV0aW5nRGlhZ25vc3RpYy5zdGFnZT0nb3bEm8WZZW7DrSBrYWxlbmTDocWZZSc7CiAgICBuYXRpdmVNZWV0aW5nRGlhZ25vc3RpYy50aW1lT2ZmPXsKICAgICAgZGF0ZUZvcm1hdDpuYXRpdmVNZWV0aW5nVGltZVRhZyh2YWx1ZS5kYXRlLHRyYWluaW5nLmJsb2NrLCdzdGFydCcpLAogICAgICBlbmREYXRlRm9ybWF0Om5hdGl2ZU1lZXRpbmdUaW1lVGFnKHZhbHVlLmVuZERhdGUsdHJhaW5pbmcuYmxvY2ssJ2VuZCcpLAogICAgICB1c2VySWRzQ291bnQ6QXJyYXkuaXNBcnJheSh2YWx1ZS51c2VySWRzKT92YWx1ZS51c2VySWRzLmxlbmd0aDpudWxsLAogICAgICB1c2VySWRzTWF0Y2g6QXJyYXkuaXNBcnJheSh2YWx1ZS51c2VySWRzKSYmdmFsdWUudXNlcklkcy5sZW5ndGg9PT0xJiZTdHJpbmcodmFsdWUudXNlcklkc1swXSk9PT1TdHJpbmcodHJhaW5pbmcuaWQpLAogICAgICByb29tRW1wdHk6dmFsdWUuZXh0cmFPZmZpY2VIb3Vyc1Jvb21JZD09bnVsbHx8dmFsdWUuZXh0cmFPZmZpY2VIb3Vyc1Jvb21JZD09PScnLAogICAgICByb29tS2luZDpuYXRpdmVNZWV0aW5nUm9vbUtpbmQodmFsdWUuZXh0cmFPZmZpY2VIb3Vyc1Jvb21JZCksCiAgICAgIHRpbWVPZmZUeXBlUHJlc2VudDp0eXBl",
      "b2YgdmFsdWUudGltZU9mZlR5cGU9PT0nc3RyaW5nJyYmISF2YWx1ZS50aW1lT2ZmVHlwZQogICAgfTsKICAgIHRyeXsKICAgICAgbGV0IG1hdGNoaW5nPVtdLGxhc3RFdmVudHM9W107CiAgICAgIGZvcihsZXQgYXR0ZW1wdD0wO2F0dGVtcHQ8MzthdHRlbXB0KyspewogICAgICAgIGlmKGF0dGVtcHQpYXdhaXQgbmV3IFByb21pc2UocmVzb2x2ZT0+c2V0VGltZW91dChyZXNvbHZlLDUwMCkpOwogICAgICAgIGlmKG5hdGl2ZU1lZXRpbmdUcmFpbmluZyE9PXRyYWluaW5nKXJldHVybjsKICAgICAgICBsYXN0RXZlbnRzPWF3YWl0IG5hdGl2ZU1lZXRpbmdSZWFkKHRyYWluaW5nLmJsb2NrLFt0cmFpbmluZy5pZF0pO21hdGNoaW5nPWxhc3RFdmVudHMuZmlsdGVyKGU9Pm5hdGl2ZU1lZXRpbmdFdmVudE1hdGNoZXMoZSx0cmFpbmluZy5ibG9jayx0cmFpbmluZy5pZCkpOwogICAgICAgIGlmKG1hdGNoaW5nLmxlbmd0aClicmVhazsKICAgICAgfQogICAgICBpZihuYXRpdmVNZWV0aW5nVHJhaW5pbmchPT10cmFpbmluZylyZXR1cm47CiAgICAgIGlmKG1hdGNoaW5nLmxlbmd0aCE9PTEpewogICAgICAgIC8vIE9ubHkgc3RydWN0dXJhbCBwcm9wZXJ0eSBuYW1lcyBhbmQgYm9vbGVhbiBjaGVja3M7IG5ldmVyIHN0b3JlIGNhbGVuZGFyIGV2ZW50IHZhbHVlcy4KICAgICAgICBjb25zdCBuZWFyPWxhc3RFdmVudHMuZmlsdGVyKGU9Pnt0cnl7cmV0dXJuIGluc3RhbnQoZS5zdGFydCk9PT1uYXRpdmVNZWV0aW5nTW9tZW50KHRyYWluaW5nLmJsb2NrLCdzdGFy",
      "dCcpJiZpbnN0YW50KGUuZW5kKT09PW5hdGl2ZU1lZXRpbmdNb21lbnQodHJhaW5pbmcuYmxvY2ssJ2VuZCcpO31jYXRjaChfKXtyZXR1cm4gZmFsc2U7fX0pOwogICAgICAgIG5hdGl2ZU1lZXRpbmdEaWFnbm9zdGljLmNhbGVuZGFyPXtvZHBvdmlkYWppY2lDYXM6bmVhci5sZW5ndGgsb2Rwb3ZpZGFqaWNpUG9yYWRhOm1hdGNoaW5nLmxlbmd0aCxmaWVsZHM6Wy4uLm5ldyBTZXQobmVhci5mbGF0TWFwKGU9Pk9iamVjdC5rZXlzKGUuZXh0ZW5kZWRQcm9wc3x8e30pKS5maWx0ZXIoaz0+L15bQS1aYS16X11bQS1aYS16MC05Xy1dezAsODB9JC8udGVzdChrKSkpXS5zbGljZSgwLDQ1KX07CiAgICAgICAgdGhyb3cgRXJyb3IoJ1Yga2FsZW5kw6HFmWkgbmVieWxvIG5hbGV6ZW5vIHByw6F2xJsgamVkbm8gVm9sbm8gcyBwb3Bpc2VtIFBvcmFkYSwgc3Rlam7DvW0gdGVyYXBldXRlbSBhIMSNYXNlbS4gWmtvcMOtcnVqdGUgZGlhZ25vc3Rpa3UuJyk7CiAgICAgIH0KICAgICAgbmF0aXZlTWVldGluZ0RpYWdub3N0aWMuc3RhZ2U9J21hcG92w6Fuw60gcG/FvmFkYXZrdSc7CiAgICAgIG5hdGl2ZU1lZXRpbmdEaWFnbm9zdGljLnRpbWVPZmYuY2FsZW5kYXJUeXBlVmVyaWZpZWRBc0xlYXZlPW5hdGl2ZU1lZXRpbmdWZXJpZmllZExlYXZlVHlwZShtYXRjaGluZ1swXS5leHRlbmRlZFByb3BzLmV2ZW50X3R5cGUpOwogICAgICBjb25zdCBwcm9maWxlPWxlYXJuTmF0aXZlTWVldGluZ1Byb2ZpbGUodXJsLHBheWxvYWQsdHJhaW5pbmcuYmxvY2ssdHJhaW5pbmcu",
      "aWQsdHJhaW5pbmcucmVzb3VyY2VzLG1hdGNoaW5nWzBdLmV4dGVuZGVkUHJvcHMuZXZlbnRfdHlwZSk7CiAgICAgIG5hdGl2ZU1lZXRpbmdEaWFnbm9zdGljLnN0YWdlPSdvdsSbxZllbsOtIGdlbmVyb3ZhbsOpaG8gcG/FvmFkYXZrdSc7CiAgICAgIG5hdGl2ZU1lZXRpbmdEaWFnbm9zdGljLnRpbWVPZmYucm9vbUNsZWFyZWQ9bmF0aXZlTWVldGluZ1Jvb21LaW5kKHZhbHVlLmV4dHJhT2ZmaWNlSG91cnNSb29tSWQpPT09J25vbmVtcHR5LWlkJyYmcHJvZmlsZS5maWVsZHMuZXh0cmFPZmZpY2VIb3Vyc1Jvb21JZD8udmFsdWU9PT0nJzsKICAgICAgbmF0aXZlTWVldGluZ1JlcXVlc3QocHJvZmlsZSx0cmFpbmluZy5ibG9jayx0cmFpbmluZy5pZCx0cmFpbmluZy5yZXNvdXJjZXMpOwogICAgICBpZihuYXRpdmVQcm9maWxlU2NvcGUoc3RhdGUucmVzb3VyY2VzKSE9PXByb2ZpbGUuc2NvcGUpdGhyb3cgRXJyb3IoJ1DFmWkgbmF1xI1lbsOtIHNlIHptxJtuaWxhIHBvYm/EjWthIG5lYm8gc2V6bmFtIHRlcmFwZXV0xa8uJyk7CiAgICAgIGNvbnN0IG5leHQ9W3Byb2ZpbGUsLi4ubmF0aXZlTWVldGluZ1Byb2ZpbGVzLmZpbHRlcihwPT5wPy5zY29wZSE9PXByb2ZpbGUuc2NvcGUpXS5zbGljZSgwLDIwKTtsb2NhbFN0b3JhZ2Uuc2V0SXRlbShOQVRJVkVfTUVFVElOR19LRVksSlNPTi5zdHJpbmdpZnkobmV4dCkpO25hdGl2ZU1lZXRpbmdQcm9maWxlcz1uZXh0OwogICAgICBuYXRpdmVNZWV0aW5nVHJhaW5pbmc9bnVsbDtuYXRpdmVNZWV0aW5nRGlhZ25v",
      "c3RpYy5yZWFzb249J25hdcSNZW5vIGEgb3bEm8WZZW5vJztuYXRpdmVNZWV0aW5nRGlhZ25vc3RpYy5zdGFnZT0naG90b3ZvJztzZXROYXRpdmVNZWV0aW5nTWVzc2FnZSgnTmF1xI1lbm8gYSBvdsSbxZllbm8gdiBrYWxlbmTDocWZaS4gRGFsxaHDrSBwb3JhZHkgbHplIHVrbMOhZGF0IHDFmcOtbW8gZG8gRnl6aW9udS4nKyhuYXRpdmVNZWV0aW5nRGlhZ25vc3RpYy50aW1lT2ZmLnJvb21DbGVhcmVkPycgTmVwb3TFmWVibsOpIElEIG3DrXN0bm9zdGkgYnVkZSBwxZlpIHrDoXBpc3UgbmFocmF6ZW5vIHByw6F6ZG5vdSBob2Rub3RvdS4nOicnKSsnIE5lanBydmUgb3bEm8WZdGUgesOhcGlzIHBybyBqZWRub2hvIHRlcmFwZXV0YS4nKTsKICAgIH1jYXRjaChlKXtpZihuYXRpdmVNZWV0aW5nVHJhaW5pbmc9PT10cmFpbmluZyl7bmF0aXZlTWVldGluZ1RyYWluaW5nPW51bGw7aWYobmF0aXZlTWVldGluZ0RpYWdub3N0aWMpewogICAgICAgIG5hdGl2ZU1lZXRpbmdEaWFnbm9zdGljLnJlYXNvbj0nbmF1xI1lbsOtIG9kbcOtdG51dG8gdmUgZsOhemk6ICcrKG5hdGl2ZU1lZXRpbmdEaWFnbm9zdGljLnN0YWdlfHwnbmV6bsOhbcOhJykrJzsgb3bEm8WZdGUgaGzDocWha3UgdiBwYW5lbHUnOwogICAgICAgIGNvbnN0IGZpZWxkPVsnZXh0cmFPZmZpY2VIb3Vyc1Jvb21JZCcsJ3RpbWVPZmZUeXBlJywndXNlcklkcycsJ2VuZERhdGUnLCdkYXRlJywnY29sb3InXS5maW5kKGs9Pm5ldyBSZWdFeHAoJyg/Ol58W15BLVphLXowLTlfXSknK2srJyg/OiR8W15B",
      "LVphLXowLTlfXSknKS50ZXN0KFN0cmluZyhlLm1lc3NhZ2V8fCcnKSkpOwogICAgICAgIGlmKGZpZWxkKW5hdGl2ZU1lZXRpbmdEaWFnbm9zdGljLnJlamVjdGVkRmllbGQ9ZmllbGQ7CiAgICAgIH1zZXROYXRpdmVNZWV0aW5nTWVzc2FnZSgnTmF1xI1lbsOtIG5lemRhxZlpbG86ICcrZS5tZXNzYWdlKycgTmF0aXZuw60gdWTDoWxvc3QgbW9obGEgYsO9dCB1bG/FvmVuYTsgemtvbnRyb2x1anRlIGthbGVuZMOhxZkuJyk7fX0KICB9CiAgZnVuY3Rpb24gbmF0aXZlTWVldGluZ0ZldGNoT2JzZXJ2YXRpb24oaW5wdXQsaW5pdCl7CiAgICB0cnl7CiAgICAgIGNvbnN0IHJhdz10eXBlb2YgaW5wdXQ9PT0nc3RyaW5nJ3x8aW5wdXQgaW5zdGFuY2VvZiBVUkw/U3RyaW5nKGlucHV0KTppbnB1dC51cmw7CiAgICAgIGNvbnN0IG1ldGhvZD1TdHJpbmcoaW5pdD8ubWV0aG9kfHxpbnB1dD8ubWV0aG9kfHwnR0VUJykudG9VcHBlckNhc2UoKSx1cmw9Y2FuZGlkYXRlTmF0aXZlTWVldGluZ1VSTChyYXcsbWV0aG9kKTsKICAgICAgaWYoIXVybClyZXR1cm4gbnVsbDsKICAgICAgY29uc3QgdHJhaW5pbmc9bmF0aXZlTWVldGluZ1RyYWluaW5nLHJlcT1uZXcgUmVxdWVzdChpbnB1dCBpbnN0YW5jZW9mIFJlcXVlc3Q/aW5wdXQuY2xvbmUoKTppbnB1dCxpbml0KTsKICAgICAgY29uc3QgY29udGVudFR5cGU9cmVxLmhlYWRlcnMuZ2V0KCdjb250ZW50LXR5cGUnKXx8Jyc7CiAgICAgIGNvbnN0IGtpbmQ9Y29udGVudFR5cGUuaW5jbHVkZXMoJ2pzb24nKT8nSlNPTic6",
      "Y29udGVudFR5cGUuaW5jbHVkZXMoJ2Zvcm0nKT8nZm9ybXVsw6HFmSc6J2ppbsO9JzsKICAgICAgcmV0dXJuIHt0cmFpbmluZyx1cmwsbWV0aG9kLGtpbmQsYm9keTpyZXEudGV4dCgpLmNhdGNoKCgpPT5udWxsKX07CiAgICB9Y2F0Y2goXyl7cmV0dXJuIG51bGw7fQogIH0KICBhc3luYyBmdW5jdGlvbiBuYXRpdmVNZWV0aW5nV3JpdGUocmVxdWVzdCl7CiAgICBpZighc3RhdGUudHJhbnNwb3J0KXRocm93IEVycm9yKCdDaHliw60gcMWZaWhsw6HFoWVuw60gayBGeXppb251LicpOwogICAgY29uc3QgdT1uZXcgVVJMKHJlcXVlc3QudXJsKTtpZih1Lm9yaWdpbiE9PSdodHRwczovL2FwaS5meXppb24uY3onfHwhbmF0aXZlTWVldGluZ1JvdXRlKHUucGF0aG5hbWUpfHx1LnNlYXJjaHx8dS5oYXNoKXRocm93IEVycm9yKCdOZXBvdm9sZW7DvSBjw61sIHrDoXBpc3UuJyk7CiAgICBjb25zdCBoZWFkZXJzPW5ldyBIZWFkZXJzKHN0YXRlLnRyYW5zcG9ydC5oZWFkZXJzKTtoZWFkZXJzLnNldCgnQ29udGVudC1UeXBlJywnYXBwbGljYXRpb24vanNvbicpOwogICAgY29uc3QgcmVzcG9uc2U9YXdhaXQgb3JpZ2luYWxGZXRjaC5jYWxsKHdpbmRvdyx1LmhyZWYse21ldGhvZDonUE9TVCcsaGVhZGVycyxjcmVkZW50aWFsczpzdGF0ZS50cmFuc3BvcnQuY3JlZGVudGlhbHMsYm9keTpKU09OLnN0cmluZ2lmeShyZXF1ZXN0LnBheWxvYWQpLHNpZ25hbDpBYm9ydFNpZ25hbC50aW1lb3V0KDIwMDAwKX0pOwogICAgc3RhdGUuYmF0Y2g9bnVsbDtzdGF0ZS5jaGFu",
      "Z2VzKys7c3RhdGUucmV2aXNpb24rKzsKICAgIGlmKCFyZXNwb25zZS5vayl0aHJvdyBFcnJvcignRnl6aW9uIG9kbcOtdGwgesOhcGlzIChIVFRQICcrcmVzcG9uc2Uuc3RhdHVzKycpLicpOwogIH0KICBjb25zdCBuYXRpdmVNZWV0aW5nWGhyPW5ldyBXZWFrTWFwKCk7CgogIGNvbnN0IG9yaWdpbmFsRmV0Y2ggPSB3aW5kb3cuZmV0Y2g7CiAgZnVuY3Rpb24gdHJhbnNwb3J0T2YocmVxdWVzdCkgewogICAgY29uc3QgaGVhZGVycyA9IG5ldyBIZWFkZXJzKHJlcXVlc3QuaGVhZGVycyk7CiAgICBmb3IgKGNvbnN0IG5hbWUgb2YgWydpZi1ub25lLW1hdGNoJywgJ2lmLW1vZGlmaWVkLXNpbmNlJywgJ3JhbmdlJywgJ2NvbnRlbnQtbGVuZ3RoJywgJ2NvbnRlbnQtdHlwZSddKSBoZWFkZXJzLmRlbGV0ZShuYW1lKTsKICAgIHJldHVybiB7IGhlYWRlcnMsIGNyZWRlbnRpYWxzOiByZXF1ZXN0LmNyZWRlbnRpYWxzIHx8ICdzYW1lLW9yaWdpbicgfTsKICB9CiAgd2luZG93LmZldGNoID0gZnVuY3Rpb24oaW5wdXQsIGluaXQpIHsKICAgIGNvbnN0IG9ic2VydmF0aW9uPW5hdGl2ZU1lZXRpbmdGZXRjaE9ic2VydmF0aW9uKGlucHV0LGluaXQpOwogICAgY29uc3QgaW5mbyA9IGNsYXNzaWZ5KHR5cGVvZiBpbnB1dCA9PT0gJ3N0cmluZycgfHwgaW5wdXQgaW5zdGFuY2VvZiBVUkwgPyBTdHJpbmcoaW5wdXQpIDogaW5wdXQudXJsLAogICAgICBpbml0Py5tZXRob2QgfHwgaW5wdXQ/Lm1ldGhvZCB8fCAnR0VUJyk7CiAgICBpZiAoIWluZm8pIHsKICAgICAgbGV0",
      "IGF1dGhSZXF1ZXN0OwogICAgICB0cnkge2NvbnN0IHJlcXVlc3Q9bmV3IFJlcXVlc3QoaW5wdXQsaW5pdCk7aWYobmV3IFVSTChyZXF1ZXN0LnVybCkub3JpZ2luPT09J2h0dHBzOi8vYXBpLmZ5emlvbi5jeicmJnJlcXVlc3QubWV0aG9kPT09J0dFVCcpYXV0aFJlcXVlc3Q9dHJhbnNwb3J0T2YocmVxdWVzdCk7fWNhdGNoKF8pe30KICAgICAgY29uc3QgcmVzdWx0PW9yaWdpbmFsRmV0Y2guYXBwbHkodGhpcyxhcmd1bWVudHMpOwogICAgICBpZihvYnNlcnZhdGlvbilyZXN1bHQudGhlbihyZXNwb25zZT0+b2JzZXJ2YXRpb24uYm9keS50aGVuKHJhdz0+b2JzZXJ2ZU5hdGl2ZU1lZXRpbmdXcml0ZShvYnNlcnZhdGlvbi50cmFpbmluZyxvYnNlcnZhdGlvbi51cmwscmF3LHJlc3BvbnNlLnN0YXR1cyxvYnNlcnZhdGlvbi5tZXRob2Qsb2JzZXJ2YXRpb24ua2luZCkpLCgpPT57fSkuY2F0Y2goKCk9Pnt9KTsKICAgICAgaWYoYXV0aFJlcXVlc3QpcmVzdWx0LnRoZW4ocmVzcG9uc2U9PntpZihyZXNwb25zZS5vayl7c3RhdGUudHJhbnNwb3J0PWF1dGhSZXF1ZXN0O3JlbmRlcigpO319LCgpPT57fSk7CiAgICAgIHJldHVybiByZXN1bHQ7CiAgICB9CiAgICB0cnkgeyBpbmZvLnRyYW5zcG9ydCA9IHRyYW5zcG9ydE9mKG5ldyBSZXF1ZXN0KGlucHV0LCBpbml0KSk7IH0gY2F0Y2ggKF8pIHt9CiAgICBjb25zdCB0b2tlbiA9IGJlZ2luKGluZm8pOwogICAgbGV0IHByb21pc2U7CiAgICB0cnkgeyBwcm9taXNlID0gb3JpZ2luYWxGZXRjaC5hcHBseSh0aGlz",
      "LCBhcmd1bWVudHMpOyB9CiAgICBjYXRjaCAoZSkgeyBmaW5pc2goaW5mbywgdG9rZW4sIDAsIG51bGwpOyB0aHJvdyBlOyB9CiAgICByZXR1cm4gcHJvbWlzZS50aGVuKHJlc3BvbnNlID0+IHsKICAgICAgcmVzcG9uc2UuY2xvbmUoKS5qc29uKCkudGhlbihib2R5ID0+IGZpbmlzaChpbmZvLCB0b2tlbiwgcmVzcG9uc2Uuc3RhdHVzLCBib2R5KSwgKCkgPT4gZmluaXNoKGluZm8sIHRva2VuLCByZXNwb25zZS5zdGF0dXMsIG51bGwpKTsKICAgICAgcmV0dXJuIHJlc3BvbnNlOwogICAgfSwgZSA9PiB7IGZpbmlzaChpbmZvLCB0b2tlbiwgMCwgbnVsbCk7IHRocm93IGU7IH0pOwogIH07CiAgY29uc3Qgb3JpZ2luYWxPcGVuID0gWE1MSHR0cFJlcXVlc3QucHJvdG90eXBlLm9wZW47CiAgY29uc3Qgb3JpZ2luYWxTZW5kID0gWE1MSHR0cFJlcXVlc3QucHJvdG90eXBlLnNlbmQ7CiAgY29uc3Qgb3JpZ2luYWxTZXRIZWFkZXIgPSBYTUxIdHRwUmVxdWVzdC5wcm90b3R5cGUuc2V0UmVxdWVzdEhlYWRlcjsKICBjb25zdCB4aHJJbmZvID0gbmV3IFdlYWtNYXAoKTsKICBYTUxIdHRwUmVxdWVzdC5wcm90b3R5cGUub3BlbiA9IGZ1bmN0aW9uKG1ldGhvZCwgdXJsKSB7CiAgICBuYXRpdmVNZWV0aW5nWGhyLmRlbGV0ZSh0aGlzKTsKICAgIGNvbnN0IG9ic2VydmVkVVJMPWNhbmRpZGF0ZU5hdGl2ZU1lZXRpbmdVUkwodXJsLG1ldGhvZCk7aWYob2JzZXJ2ZWRVUkwpbmF0aXZlTWVldGluZ1hoci5zZXQodGhpcyx7dXJsOm9ic2VydmVkVVJMLHRyYWluaW5nOm5h",
      "dGl2ZU1lZXRpbmdUcmFpbmluZyxtZXRob2Q6U3RyaW5nKG1ldGhvZCkudG9VcHBlckNhc2UoKSxraW5kOidqaW7DvSd9KTsKICAgIGxldCBpbmZvID0gY2xhc3NpZnkoU3RyaW5nKHVybCksIG1ldGhvZCk7CiAgICBpZighaW5mbyl7dHJ5e2NvbnN0IHU9bmV3IFVSTChTdHJpbmcodXJsKSxsb2NhdGlvbi5ocmVmKTtpZih1Lm9yaWdpbj09PSdodHRwczovL2FwaS5meXppb24uY3onJiZTdHJpbmcobWV0aG9kKS50b1VwcGVyQ2FzZSgpPT09J0dFVCcpaW5mbz17dHlwZTonYXV0aCd9O31jYXRjaChfKXt9fQogICAgaWYgKGluZm8pIGluZm8udHJhbnNwb3J0ID0geyBoZWFkZXJzOiBuZXcgSGVhZGVycygpLCBjcmVkZW50aWFsczogJ3NhbWUtb3JpZ2luJyB9OwogICAgeGhySW5mby5zZXQodGhpcywgaW5mbyk7CiAgICByZXR1cm4gb3JpZ2luYWxPcGVuLmFwcGx5KHRoaXMsIGFyZ3VtZW50cyk7CiAgfTsKICBYTUxIdHRwUmVxdWVzdC5wcm90b3R5cGUuc2V0UmVxdWVzdEhlYWRlciA9IGZ1bmN0aW9uKG5hbWUsIHZhbHVlKSB7CiAgICBjb25zdCBvYnNlcnZlZD1uYXRpdmVNZWV0aW5nWGhyLmdldCh0aGlzKTtpZihvYnNlcnZlZCYmU3RyaW5nKG5hbWUpLnRvTG93ZXJDYXNlKCk9PT0nY29udGVudC10eXBlJylvYnNlcnZlZC5raW5kPVN0cmluZyh2YWx1ZSkuaW5jbHVkZXMoJ2pzb24nKT8nSlNPTic6U3RyaW5nKHZhbHVlKS5pbmNsdWRlcygnZm9ybScpPydmb3JtdWzDocWZJzonamluw70nOwogICAgY29uc3QgaW5mbyA9IHhockluZm8uZ2V0KHRoaXMp",
      "OwogICAgaWYgKGluZm8pIGluZm8udHJhbnNwb3J0LmhlYWRlcnMuYXBwZW5kKG5hbWUsIHZhbHVlKTsKICAgIHJldHVybiBvcmlnaW5hbFNldEhlYWRlci5hcHBseSh0aGlzLCBhcmd1bWVudHMpOwogIH07CiAgWE1MSHR0cFJlcXVlc3QucHJvdG90eXBlLnNlbmQgPSBmdW5jdGlvbigpIHsKICAgIGNvbnN0IG9ic2VydmF0aW9uPW5hdGl2ZU1lZXRpbmdYaHIuZ2V0KHRoaXMpLHJhdz1hcmd1bWVudHNbMF07CiAgICBpZihvYnNlcnZhdGlvbil0aGlzLmFkZEV2ZW50TGlzdGVuZXIoJ2xvYWRlbmQnLCgpPT57dm9pZCBvYnNlcnZlTmF0aXZlTWVldGluZ1dyaXRlKG9ic2VydmF0aW9uLnRyYWluaW5nLG9ic2VydmF0aW9uLnVybCx0eXBlb2YgcmF3PT09J3N0cmluZycmJnJhdy5sZW5ndGg8PTIwMDAwP3JhdzpudWxsLHRoaXMuc3RhdHVzLG9ic2VydmF0aW9uLm1ldGhvZCxvYnNlcnZhdGlvbi5raW5kKTt9LHtvbmNlOnRydWV9KTsKICAgIGNvbnN0IGluZm8gPSB4aHJJbmZvLmdldCh0aGlzKTsKICAgIGlmIChpbmZvKSB7CiAgICAgIGluZm8udHJhbnNwb3J0LmNyZWRlbnRpYWxzID0gdGhpcy53aXRoQ3JlZGVudGlhbHMgPyAnaW5jbHVkZScgOiAnc2FtZS1vcmlnaW4nOwogICAgICBpZihpbmZvLnR5cGU9PT0nYXV0aCcpewogICAgICAgIHRoaXMuYWRkRXZlbnRMaXN0ZW5lcignbG9hZGVuZCcsKCk9PntpZih0aGlzLnN0YXR1cz49MjAwJiZ0aGlzLnN0YXR1czwzMDApe3N0YXRlLnRyYW5zcG9ydD1pbmZvLnRyYW5zcG9ydDtyZW5kZXIoKTt9fSx7b25j",
      "ZTp0cnVlfSk7CiAgICAgICAgcmV0dXJuIG9yaWdpbmFsU2VuZC5hcHBseSh0aGlzLGFyZ3VtZW50cyk7CiAgICAgIH0KICAgICAgY29uc3QgdG9rZW4gPSBiZWdpbihpbmZvKTsKICAgICAgdGhpcy5hZGRFdmVudExpc3RlbmVyKCdsb2FkZW5kJywgKCkgPT4gewogICAgICAgIGxldCBib2R5ID0gbnVsbDsKICAgICAgICB0cnkgeyBib2R5ID0gdGhpcy5yZXNwb25zZVR5cGUgPT09ICdqc29uJyA/IHRoaXMucmVzcG9uc2UgOiBKU09OLnBhcnNlKHRoaXMucmVzcG9uc2VUZXh0KTsgfSBjYXRjaCAoXykge30KICAgICAgICBmaW5pc2goaW5mbywgdG9rZW4sIHRoaXMuc3RhdHVzLCBib2R5KTsKICAgICAgfSwgeyBvbmNlOiB0cnVlIH0pOwogICAgfQogICAgcmV0dXJuIG9yaWdpbmFsU2VuZC5hcHBseSh0aGlzLCBhcmd1bWVudHMpOwogIH07CiAgYXN5bmMgZnVuY3Rpb24gcmVhZEFwaSh1cmwsIHRyYW5zcG9ydCwgc2lnbmFsKSB7CiAgICBjb25zdCB1ID0gbmV3IFVSTCh1cmwpOwogICAgaWYgKHUub3JpZ2luICE9PSAnaHR0cHM6Ly9hcGkuZnl6aW9uLmN6JyB8fCAhWycvdjEvY2FsZW5kYXItdXNlcnMvZXZlbnRzLycsICcvdjEvY2FsZW5kYXItdXNlcnMvcmVzb3VyY2VzLyddLmluY2x1ZGVzKHUucGF0aG5hbWUpKQogICAgICB0aHJvdyBFcnJvcignTmVwb3ZvbGVuw70gemRyb2ogZGF0LicpOwogICAgY29uc3QgcmVzcG9uc2UgPSBhd2FpdCBvcmlnaW5hbEZldGNoLmNhbGwod2luZG93LCB1LmhyZWYsIHsgbWV0aG9kOiAnR0VUJywgaGVhZGVyczog",
      "bmV3IEhlYWRlcnModHJhbnNwb3J0LmhlYWRlcnMpLAogICAgICBjcmVkZW50aWFsczogdHJhbnNwb3J0LmNyZWRlbnRpYWxzLCBjYWNoZTogJ25vLXN0b3JlJywgc2lnbmFsIH0pOwogICAgaWYgKHJlc3BvbnNlLnN0YXR1cyA9PT0gNDAxIHx8IHJlc3BvbnNlLnN0YXR1cyA9PT0gNDAzKQogICAgICB0aHJvdyBFcnJvcignUMWZaWhsw6HFoWVuw60gdnlwcsWhZWxvIG5lYm8gcMWZw61zdHVwIG5lYnlsIHBvdm9sZW4uIE9ibm92dGUgRnl6aW9uIGEgemt1c3RlIGhsZWTDoW7DrSB6bm92dS4nKTsKICAgIGlmIChyZXNwb25zZS5zdGF0dXMgIT09IDIwMCkgdGhyb3cgRXJyb3IoYE5hxI3DrXTDoW7DrSBzZWxoYWxvICgke3Jlc3BvbnNlLnN0YXR1c30pLiBWw71zbGVka3kgbmVieWx5IHBvdcW+aXR5LmApOwogICAgcmV0dXJuIHJlc3BvbnNlLmpzb24oKTsKICB9CiAgYXN5bmMgZnVuY3Rpb24gY2xvc2VUaGVyYXBpc3RNZW51KGNvbWJvKSB7CiAgICBpZihjb21iby5nZXRBdHRyaWJ1dGUoJ2FyaWEtZXhwYW5kZWQnKSE9PSd0cnVlJylyZXR1cm47CiAgICBjb21iby5mb2N1cygpOwogICAgZm9yKGNvbnN0IHR5cGUgb2YgWydrZXlkb3duJywna2V5dXAnXSljb21iby5kaXNwYXRjaEV2ZW50KG5ldyBLZXlib2FyZEV2ZW50KHR5cGUse2tleTonRXNjYXBlJyxjb2RlOidFc2NhcGUnLGtleUNvZGU6Mjcsd2hpY2g6MjcsYnViYmxlczp0cnVlfSkpOwogICAgYXdhaXQgbmV3IFByb21pc2UocmVzb2x2ZT0+c2V0VGltZW91dChyZXNvbHZlLDE1MCkpOwogICAg",
      "aWYoY29tYm8uZ2V0QXR0cmlidXRlKCdhcmlhLWV4cGFuZGVkJyk9PT0ndHJ1ZScpZm9yKGNvbnN0IHR5cGUgb2YgWydtb3VzZWRvd24nLCdtb3VzZXVwJywnY2xpY2snXSkKICAgICAgZG9jdW1lbnQuYm9keS5kaXNwYXRjaEV2ZW50KG5ldyBNb3VzZUV2ZW50KHR5cGUse2J1YmJsZXM6dHJ1ZSxjb21wb3NlZDp0cnVlLGJ1dHRvbjowfSkpOwogICAgYXdhaXQgd2FpdEZvcigoKT0+Y29tYm8uZ2V0QXR0cmlidXRlKCdhcmlhLWV4cGFuZGVkJykhPT0ndHJ1ZScsJ05hYsOtZGt1IHRlcmFwZXV0xa8gc2UgbmVwb2RhxZlpbG8gemF2xZnDrXQuJyk7CiAgfQogIC8vIEZZWklPTl9USEVSQVBJU1RfRklMVEVSX1JFUEFJUl9WMQogIGZ1bmN0aW9uIGZ5emlvbk5hdGl2ZVRoZXJhcGlzdEZpZWxkcyhyZXNvdXJjZXMpIHsKICAgIGlmKCEvXlwvY2FsZW5kYXIoPzpcL3wkKS8udGVzdChsb2NhdGlvbi5wYXRobmFtZSkpcmV0dXJuIFtdOwogICAgY29uc3QgdmlzaWJsZT1lPT4hIWU/LmdldENsaWVudFJlY3RzKCkubGVuZ3RoJiZnZXRDb21wdXRlZFN0eWxlKGUpLnZpc2liaWxpdHkhPT0naGlkZGVuJyYmIWUuY2xvc2VzdCgnW2hpZGRlbl0sW2FyaWEtaGlkZGVuPSJ0cnVlIl0nKTsKICAgIGNvbnN0IGhpdHM9bmV3IE1hcCgpOwogICAgZm9yKGNvbnN0IGZpZWxkIG9mIG5ldyBTZXQoWy4uLmRvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGwoJy5xLXNlbGVjdC0tbXVsdGlwbGUnKSwuLi5kb2N1bWVudC5xdWVyeVNlbGVjdG9yQWxsKCcucS1zZWxlY3RbYXJpYS1tdWx0",
      "aXNlbGVjdGFibGU9InRydWUiXSwucS1zZWxlY3Q6aGFzKFtyb2xlPWNvbWJvYm94XVthcmlhLW11bHRpc2VsZWN0YWJsZT0idHJ1ZSJdKScpXSkpewogICAgICBpZighdmlzaWJsZShmaWVsZCl8fGZpZWxkLmNsb3Nlc3QoJ1tyb2xlPSJkaWFsb2ciXScpfHxmaWVsZC5jbG9zZXN0KCdmb3JtLnEtZm9ybScpPy5xdWVyeVNlbGVjdG9yKCcuZGF0ZS10aW1lX19pbnB1dC1ncm91cCcpKWNvbnRpbnVlOwogICAgICBjb25zdCBjb21ibz1maWVsZC5xdWVyeVNlbGVjdG9yKCdpbnB1dFtyb2xlPSJjb21ib2JveCJdLFtyb2xlPSJjb21ib2JveCJdJyk7CiAgICAgIGlmKCFjb21ib3x8IWZpZWxkLnF1ZXJ5U2VsZWN0b3IoJy5xLWZpZWxkX19jb250cm9sJykpY29udGludWU7CiAgICAgIGNvbnN0IHByaW9yPWhpdHMuZ2V0KGNvbWJvKTtpZighcHJpb3J8fHByaW9yLmNvbnRhaW5zKGZpZWxkKSloaXRzLnNldChjb21ibyxmaWVsZCk7CiAgICB9CiAgICBjb25zdCBmaWVsZHM9Wy4uLmhpdHMudmFsdWVzKCldOwogICAgY29uc3QgbmFtZWQ9ZmllbGRzLmZpbHRlcihmaWVsZD0+ewogICAgICBjb25zdCBjb21ibz1maWVsZC5xdWVyeVNlbGVjdG9yKCdbcm9sZT0iY29tYm9ib3giXScpOwogICAgICBjb25zdCBsYWJlbHM9W2ZpZWxkLmdldEF0dHJpYnV0ZSgnYXJpYS1sYWJlbCcpLGZpZWxkLmdldEF0dHJpYnV0ZSgndGl0bGUnKSxjb21iby5nZXRBdHRyaWJ1dGUoJ2FyaWEtbGFiZWwnKSxjb21iby5nZXRBdHRyaWJ1dGUoJ3BsYWNlaG9sZGVyJyksCiAgICAgICAg",
      "Li4uWy4uLmZpZWxkLnF1ZXJ5U2VsZWN0b3JBbGwoJy5xLWZpZWxkX19sYWJlbCwucS1maWVsZF9fYmVmb3JlLC5xLWZpZWxkX19uYXRpdmUgLmVsbGlwc2lzLC5xLWZpZWxkX19uYXRpdmUgPiBzcGFuJyldLm1hcChlPT5lLnRleHRDb250ZW50KSxmaWVsZC5jbG9zZXN0KCdsYWJlbCcpPy50ZXh0Q29udGVudCwKICAgICAgICAuLi5bLi4uKGNvbWJvLmxhYmVsc3x8W10pXS5maWx0ZXIobD0+IWwuY29udGFpbnMoY29tYm8pKS5tYXAobD0+bC50ZXh0Q29udGVudCldOwogICAgICBmb3IoY29uc3Qgbm9kZSBvZiBbZmllbGQsY29tYm9dKWZvcihjb25zdCBpZCBvZiAobm9kZS5nZXRBdHRyaWJ1dGUoJ2FyaWEtbGFiZWxsZWRieScpfHwnJykuc3BsaXQoL1xzKy8pLmZpbHRlcihCb29sZWFuKSlsYWJlbHMucHVzaChkb2N1bWVudC5nZXRFbGVtZW50QnlJZChpZCk/LnRleHRDb250ZW50KTsKICAgICAgcmV0dXJuIGxhYmVscy5zb21lKHQ9Pi9eKD86KD86dnliZXIoPzp0ZSk/KD86IHNpKT98dnliZXJ1fHZ5YnJhdHx6dm9sdGV8enZvbGl0fGZpbHRyfHpvYnJheml0fHpvYnJhemVuaSlccyspPyg/OnRlcmFwZXV0KD86aXx5fGF8dXx1dik/fGZ5emlvdGVyYXBldXQoPzppfHl8YXx1KT98dGhlcmFwaXN0cz98dXppdmF0ZWxlfHV6aXZhdGVsdSkoPzpcYnw6KS8udGVzdChub3JtYWxpemUodCkpKTsKICAgIH0pOwogICAgaWYobmFtZWQubGVuZ3RoKXJldHVybiBuYW1lZDsKICAgIGNvbnN0IGtub3duPW5ldyBTZXQoKHJlc291cmNlc3x8c3RhdGUucmVzb3Vy",
      "Y2VzfHxbXSkubWFwKHI9Pm5vcm1hbGl6ZShyLnRpdGxlKS5yZXBsYWNlKC9ccysvZywnICcpKS5maWx0ZXIoQm9vbGVhbikpOwogICAgcmV0dXJuIGZpZWxkcy5maWx0ZXIoZmllbGQ9PlsuLi5maWVsZC5xdWVyeVNlbGVjdG9yQWxsKCcucS1maWVsZF9fbmF0aXZlIC5lbGxpcHNpcywucS1jaGlwX19jb250ZW50JyldCiAgICAgIC5zb21lKG49Pmtub3duLmhhcyhub3JtYWxpemUobi50ZXh0Q29udGVudCkucmVwbGFjZSgvXHMrL2csJyAnKSkpKTsKICB9CiAgYXN5bmMgZnVuY3Rpb24gc2V0VGhlcmFwaXN0U2VsZWN0aW9uKHJlc291cmNlcywgZGVzaXJlZElkcywgY2hlY2ssIHByb2dyZXNzPSgpPT57fSwgYWRkaXRpdmU9ZmFsc2UpIHsKICAgIGNvbnN0IG5hbWVzPW5ldyBNYXAoKSx3YW50ZWQ9bmV3IFNldChkZXNpcmVkSWRzKSxyZXNvdXJjZUlkcz1uZXcgU2V0KCk7CiAgICBmb3IoY29uc3QgciBvZiByZXNvdXJjZXMpewogICAgICBjb25zdCBuYW1lPW5vcm1hbGl6ZShyLnRpdGxlKS5yZXBsYWNlKC9ccysvZywnICcpOwogICAgICBpZighci5pZHx8IW5hbWV8fG5hbWVzLmhhcyhuYW1lKXx8cmVzb3VyY2VJZHMuaGFzKHIuaWQpKXRocm93IEVycm9yKCdTZXpuYW0gb2JzYWh1amUgbmVqZWRub3puYcSNbsOhIGptw6luYSBuZWJvIElEIHRlcmFwZXV0xa8uIFbDvWLEm3IgcHJvdmXEj3RlIHJ1xI1uxJsuJyk7CiAgICAgIG5hbWVzLnNldChuYW1lLHIuaWQpO3Jlc291cmNlSWRzLmFkZChyLmlkKTsKICAgIH0KICAgIGNvbnN0IHZpc2libGU9ZT0+",
      "ZS5nZXRDbGllbnRSZWN0cygpLmxlbmd0aD4wOwogICAgY29uc3QgZmllbGRzPWZ5emlvbk5hdGl2ZVRoZXJhcGlzdEZpZWxkcyhyZXNvdXJjZXMpOwogICAgaWYoZmllbGRzLmxlbmd0aCE9PTEpdGhyb3cgRXJyb3IoJ090ZXbFmWV0ZSBLYWxlbmTDocWZLiBGaWx0ciB0ZXJhcGV1dMWvIHNlIG5lcG9kYcWZaWxvIGplZG5vem5hxI1uxJsgbmFqw610LicpOwogICAgY29uc3QgZmllbGQ9ZmllbGRzWzBdLGNvbWJvPWZpZWxkLnF1ZXJ5U2VsZWN0b3IoJ1tyb2xlPSJjb21ib2JveCJdJyk7CiAgICBpZighY29tYm8pdGhyb3cgRXJyb3IoJ0NoeWLDrSBvdmzDoWTDoW7DrSBmaWx0cnUgdGVyYXBldXTFry4nKTsKICAgIGxldCBsaXN0OwogICAgdHJ5ewogICAgICBpZihjb21iby5nZXRBdHRyaWJ1dGUoJ2FyaWEtZXhwYW5kZWQnKSE9PSd0cnVlJylmaWVsZC5xdWVyeVNlbGVjdG9yKCcucS1maWVsZF9fY29udHJvbCcpLmNsaWNrKCk7CiAgICAgIGxpc3Q9YXdhaXQgd2FpdEZvcigoKT0+e2NvbnN0IGw9ZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoY29tYm8uZ2V0QXR0cmlidXRlKCdhcmlhLWNvbnRyb2xzJykpO3JldHVybiBsJiZ2aXNpYmxlKGwpJiZsLnF1ZXJ5U2VsZWN0b3IoJ1tyb2xlPSJvcHRpb24iXScpP2w6bnVsbDt9LCdOYWLDrWRrYSB0ZXJhcGV1dMWvIHNlIG5lb3RldsWZZWxhLicpOwogICAgICBsZXQgc2Nyb2xsZXI9bnVsbDsKICAgICAgZm9yKGxldCBlPWxpc3Q7ZSYmZSE9PWRvY3VtZW50LmJvZHk7ZT1lLnBhcmVudEVsZW1lbnQpewogICAg",
      "ICAgIGlmKGUuc2Nyb2xsSGVpZ2h0PmUuY2xpZW50SGVpZ2h0KzImJi8oYXV0b3xzY3JvbGx8b3ZlcmxheSkvLnRlc3QoZ2V0Q29tcHV0ZWRTdHlsZShlKS5vdmVyZmxvd1kpKXtzY3JvbGxlcj1lO2JyZWFrO30KICAgICAgfQogICAgICBjb25zdCByZWFkT3B0aW9ucz0oKT0+ewogICAgICAgIGNvbnN0IGxpdmU9ZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoY29tYm8uZ2V0QXR0cmlidXRlKCdhcmlhLWNvbnRyb2xzJykpOwogICAgICAgIGlmKGxpdmUmJnZpc2libGUobGl2ZSkpbGlzdD1saXZlOwogICAgICAgIGlmKCFsaXN0fHwhdmlzaWJsZShsaXN0KSlyZXR1cm4gW107CiAgICAgICAgY29uc3QgaWRzPW5ldyBTZXQoKTsKICAgICAgICByZXR1cm4gWy4uLmxpc3QucXVlcnlTZWxlY3RvckFsbCgnW3JvbGU9Im9wdGlvbiJdJyldLm1hcChlbGVtZW50PT57CiAgICAgICAgY29uc3QgbmFtZT1ub3JtYWxpemUoZWxlbWVudC5xdWVyeVNlbGVjdG9yKCcucS1pdGVtX19sYWJlbCcpPy50ZXh0Q29udGVudCkucmVwbGFjZSgvXHMrL2csJyAnKSxpZD1uYW1lcy5nZXQobmFtZSksc2VsZWN0ZWQ9ZWxlbWVudC5nZXRBdHRyaWJ1dGUoJ2FyaWEtc2VsZWN0ZWQnKTsKICAgICAgICBpZighaWR8fGlkcy5oYXMoaWQpKXRocm93IEVycm9yKCdOYWLDrWRrYSBvYnNhaHVqZSBuZXpuw6Ftb3UgbmVibyBkdXBsaWNpdG7DrSBwb2xvxb5rdS4gVsO9YsSbciBwcm92ZcSPdGUgcnXEjW7Emy4nKTsKICAgICAgICBpZHMuYWRkKGlkKTsKICAgICAgICBpZighWyd0cnVlJywn",
      "ZmFsc2UnXS5pbmNsdWRlcyhzZWxlY3RlZCkpdGhyb3cgRXJyb3IoJ05lbHplIHVyxI1pdCBzdGF2IHbDvWLEm3J1IHRlcmFwZXV0YS4nKTsKICAgICAgICByZXR1cm57ZWxlbWVudCxpZCxzZWxlY3RlZDpzZWxlY3RlZD09PSd0cnVlJyxkaXNhYmxlZDplbGVtZW50LmdldEF0dHJpYnV0ZSgnYXJpYS1kaXNhYmxlZCcpPT09J3RydWUnfTsKICAgICAgfSk7fTsKICAgICAgYXN5bmMgZnVuY3Rpb24gc2Nhbih2aXNpdCl7CiAgICAgICAgY29uc3Qgc2Vlbj1uZXcgU2V0KCk7CiAgICAgICAgaWYoc2Nyb2xsZXIpe3Njcm9sbGVyLnNjcm9sbFRvcD0wO3Njcm9sbGVyLmRpc3BhdGNoRXZlbnQobmV3IEV2ZW50KCdzY3JvbGwnKSk7YXdhaXQgbmV3IFByb21pc2Uocj0+c2V0VGltZW91dChyLDEwMCkpO30KICAgICAgICBmb3IobGV0IHBhZ2U9MDtwYWdlPDI1MDtwYWdlKyspewogICAgICAgICAgY2hlY2soKTsKICAgICAgICAgIGZvcihjb25zdCBvcHRpb24gb2YgcmVhZE9wdGlvbnMoKSlpZighc2Vlbi5oYXMob3B0aW9uLmlkKSl7c2Vlbi5hZGQob3B0aW9uLmlkKTthd2FpdCB2aXNpdChvcHRpb24pO30KICAgICAgICAgIGlmKCFzY3JvbGxlcnx8c2Nyb2xsZXIuc2Nyb2xsVG9wK3Njcm9sbGVyLmNsaWVudEhlaWdodD49c2Nyb2xsZXIuc2Nyb2xsSGVpZ2h0LTIpcmV0dXJuIHNlZW47CiAgICAgICAgICBjb25zdCBiZWZvcmU9c2Nyb2xsZXIuc2Nyb2xsVG9wO3Njcm9sbGVyLnNjcm9sbFRvcCs9TWF0aC5tYXgoMSxNYXRoLmZsb29yKHNjcm9sbGVyLmNsaWVu",
      "dEhlaWdodCouNjUpKTtzY3JvbGxlci5kaXNwYXRjaEV2ZW50KG5ldyBFdmVudCgnc2Nyb2xsJykpOwogICAgICAgICAgYXdhaXQgbmV3IFByb21pc2Uocj0+c2V0VGltZW91dChyLDEwMCkpOwogICAgICAgICAgaWYoc2Nyb2xsZXIuc2Nyb2xsVG9wPT09YmVmb3JlKXRocm93IEVycm9yKCdOZWx6ZSBwcm9qw610IGNlbMO9IHNlem5hbSB0ZXJhcGV1dMWvLicpOwogICAgICAgIH0KICAgICAgICB0aHJvdyBFcnJvcignU2V6bmFtIHRlcmFwZXV0xa8gamUgcMWZw61sacWhIGRsb3Vow70uJyk7CiAgICAgIH0KICAgICAgY29uc3QgYXZhaWxhYmxlPWF3YWl0IHNjYW4oYXN5bmMgb3B0aW9uPT57CiAgICAgICAgaWYoYWRkaXRpdmUmJm9wdGlvbi5zZWxlY3RlZCl3YW50ZWQuYWRkKG9wdGlvbi5pZCk7CiAgICAgICAgaWYob3B0aW9uLmRpc2FibGVkJiZvcHRpb24uc2VsZWN0ZWQhPT13YW50ZWQuaGFzKG9wdGlvbi5pZCkpdGhyb3cgRXJyb3IoJ07Em2t0ZXLDqWhvIHRlcmFwZXV0YSBuZWx6ZSBwxZllcG5vdXQuJyk7CiAgICAgIH0pOwogICAgICBpZihbLi4ud2FudGVkXS5zb21lKGlkPT4hYXZhaWxhYmxlLmhhcyhpZCkpKXRocm93IEVycm9yKCdQb8W+YWRvdmFuw70gdGVyYXBldXQgY2h5YsOtIHYgYWt0dcOhbG7DrW0gZmlsdHJ1LiBaa29udHJvbHVqdGUgcHJhY292acWhdMSbLicpOwogICAgICBsZXQgY2hhbmdlZD0wOwogICAgICBhd2FpdCBzY2FuKGFzeW5jIG9wdGlvbj0+ewogICAgICAgIGlmKG9wdGlvbi5zZWxlY3RlZD09PXdhbnRlZC5oYXMo",
      "b3B0aW9uLmlkKSlyZXR1cm47CiAgICAgICAgY2hlY2soKTsKICAgICAgICBjb25zdCBjdXJyZW50T3B0aW9uPXJlYWRPcHRpb25zKCkuZmluZChvPT5vLmlkPT09b3B0aW9uLmlkKTsKICAgICAgICBpZihjdXJyZW50T3B0aW9uPy5zZWxlY3RlZD09PXdhbnRlZC5oYXMob3B0aW9uLmlkKSlyZXR1cm47CiAgICAgICAgaWYoIWN1cnJlbnRPcHRpb24pdGhyb3cgRXJyb3IoJ1BvbG/FvmthIHRlcmFwZXV0YSB6bWl6ZWxhLiBaa29udHJvbHVqdGUgxI3DoXN0ZcSNbsO9IHbDvWLEm3IgdmUgZmlsdHJ1LicpOwogICAgICAgIGN1cnJlbnRPcHRpb24uZWxlbWVudC5jbGljaygpO2NoYW5nZWQrKztwcm9ncmVzcyhjaGFuZ2VkKTsKICAgICAgICBhd2FpdCB3YWl0Rm9yKCgpPT57CiAgICAgICAgICBjaGVjaygpO2NvbnN0IGN1cnJlbnQ9cmVhZE9wdGlvbnMoKS5maW5kKG89Pm8uaWQ9PT1vcHRpb24uaWQpOwogICAgICAgICAgcmV0dXJuIGN1cnJlbnQmJmN1cnJlbnQuc2VsZWN0ZWQ9PT13YW50ZWQuaGFzKG9wdGlvbi5pZCk7CiAgICAgICAgfSwnUMWZZXBudXTDrSB0ZXJhcGV1dGEgbmVieWxvIHBvdHZyemVuby4gU2V6bmFtIG3Fr8W+ZSBiw710IHptxJtuxJtuIMSNw6FzdGXEjW7Emy4nKTsKICAgICAgfSk7CiAgICAgIGNvbnN0IGFjdHVhbD1uZXcgU2V0KCk7YXdhaXQgc2Nhbihhc3luYyBvcHRpb249PntpZihvcHRpb24uc2VsZWN0ZWQpYWN0dWFsLmFkZChvcHRpb24uaWQpO30pOwogICAgICBpZihhY3R1YWwuc2l6ZSE9PXdhbnRlZC5zaXplfHxbLi4u",
      "d2FudGVkXS5zb21lKGlkPT4hYWN0dWFsLmhhcyhpZCkpKXRocm93IEVycm9yKCdWw71ixJtyIG5lb2Rwb3bDrWTDoSB6YWTDoW7DrS4gWmtvbnRyb2x1anRlIGZpbHRyIHRlcmFwZXV0xa8uJyk7CiAgICAgIHJldHVybiBhY3R1YWwuc2l6ZTsKICAgIH1maW5hbGx5e2F3YWl0IGNsb3NlVGhlcmFwaXN0TWVudShjb21ibyk7fQogIH0KICBhc3luYyBmdW5jdGlvbiBlbnN1cmVUaGVyYXBpc3RWaXNpYmxlKGRhdGUsIHJlc291cmNlSWQsIHRpdGxlKSB7CiAgICBjb25zdCBoYXNDb2x1bW49KCk9PlsuLi5kb2N1bWVudC5xdWVyeVNlbGVjdG9yQWxsKCd0ZC5mYy10aW1lZ3JpZC1jb2xbZGF0YS1kYXRlXVtkYXRhLXJlc291cmNlLWlkXScpXQogICAgICAuc29tZShlPT5lLmRhdGFzZXQuZGF0ZT09PWRhdGUmJmUuZGF0YXNldC5yZXNvdXJjZUlkPT09cmVzb3VyY2VJZCk7CiAgICBpZihoYXNDb2x1bW4oKSlyZXR1cm47CiAgICBjb25zdCBleHBlY3RlZD1ub3JtYWxpemUodGl0bGUpLnJlcGxhY2UoL1xzKy9nLCcgJykscmVzb3VyY2VzPXN0YXRlLnJlc291cmNlc3x8W107CiAgICBpZighZXhwZWN0ZWR8fHJlc291cmNlcy5maWx0ZXIocj0+ci5pZD09PXJlc291cmNlSWQmJm5vcm1hbGl6ZShyLnRpdGxlKS5yZXBsYWNlKC9ccysvZywnICcpPT09ZXhwZWN0ZWQpLmxlbmd0aCE9PTEpCiAgICAgIHRocm93IEVycm9yKCdUZXJhcGV1dGEgbmVsemUgamVkbm96bmHEjW7EmyBvdsSbxZlpdC4gVnliZXJ0ZSBqZWhvIHNsb3VwZWMgcnXEjW7Emy4nKTsKICAgIGNv",
      "bnN0IHBhdGg9bG9jYXRpb24ucGF0aG5hbWU7CiAgICBjb25zdCBjaGVjaz0oKT0+e2lmKGxvY2F0aW9uLnBhdGhuYW1lIT09cGF0aCl0aHJvdyBFcnJvcignS2FsZW5kw6HFmSBzZSBixJtoZW0gdsO9YsSbcnUgem3Em25pbC4nKTt9OwogICAgYXdhaXQgc2V0VGhlcmFwaXN0U2VsZWN0aW9uKHJlc291cmNlcyxbcmVzb3VyY2VJZF0sY2hlY2ssKCk9Pnt9LHRydWUpOwogICAgYXdhaXQgd2FpdEZvcihoYXNDb2x1bW4sJ1RlcmFwZXV0IGJ5bCB2eWJyw6FuLCBhbGUgamVobyBzbG91cGVjIHNlIG5lb2JqZXZpbC4gWmtvbnRyb2x1anRlIHpvYnJhemVuw60ga2FsZW5kw6HFmWUuJywxMDAwMCk7CiAgfQogIGFzeW5jIGZ1bmN0aW9uIG5hdmlnYXRlQ2FsZW5kYXJEYXRlKGRhdGUsY2hlY2s9KCk9Pnt9KSB7CiAgICBjaGVjaygpOwogICAgY29uc3QgdmlzaWJsZSA9IGVsZW1lbnQgPT4gZWxlbWVudC5nZXRDbGllbnRSZWN0cygpLmxlbmd0aCA+IDA7CiAgICBjb25zdCB2aXNpYmxlUGlja2VycyA9ICgpID0+IFsuLi5kb2N1bWVudC5xdWVyeVNlbGVjdG9yQWxsKCcucS1kYXRlX19tYWluJyldLmZpbHRlcih2aXNpYmxlKTsKICAgIGxldCBwaWNrZXJzID0gdmlzaWJsZVBpY2tlcnMoKTsKICAgIGlmIChwaWNrZXJzLmxlbmd0aCA+IDEpIHRocm93IEVycm9yKCdKZSBvdGV2xZllbm8gdsOtY2UgdsO9YsSbcsWvIGRhdGEuIFphdsWZZXRlIGplIGEgemt1c3RlIHRlcm3DrW4gem5vdnUuJyk7CiAgICBpZiAoIXBpY2tlcnMubGVuZ3RoKSB7CiAgICAgIGNvbnN0",
      "IGhlYWRlcnMgPSBbLi4uZG9jdW1lbnQucXVlcnlTZWxlY3RvckFsbCgnLnN3aXRjaGVyX19oZWFkZXIuY3Vyc29yLXBvaW50ZXInKV0uZmlsdGVyKGUgPT4gdmlzaWJsZShlKSAmJiAvXGJcZHs0fVxiLy50ZXN0KGUudGV4dENvbnRlbnQpKTsKICAgICAgaWYgKGhlYWRlcnMubGVuZ3RoICE9PSAxKSB0aHJvdyBFcnJvcignT3RldsWZZXRlIHN0csOhbmt1IEthbGVuZMOhxZkuIE92bMOhZMOhbsOtIGRhdGEgc2UgbmVwb2RhxZlpbG8gamVkbm96bmHEjW7EmyBuYWrDrXQuJyk7CiAgICAgIGhlYWRlcnNbMF0uY2xpY2soKTsKICAgICAgYXdhaXQgd2FpdEZvcigoKSA9PiB2aXNpYmxlUGlja2VycygpLmxlbmd0aCA9PT0gMSwgJ1bDvWLEm3IgZGF0YSBzZSBuZW90ZXbFmWVsLicpOwogICAgICBwaWNrZXJzID0gdmlzaWJsZVBpY2tlcnMoKTsKICAgIH0KICAgIGNvbnN0IHBpY2tlciA9IHBpY2tlcnNbMF07CiAgICBhd2FpdCBjaG9vc2VQaWNrZXJEYXRlKHBpY2tlciwgZGF0ZSk7CiAgICBjaGVjaygpOwogICAgY29uc3QgY2xvc2UgPSBbLi4ucGlja2VyLnF1ZXJ5U2VsZWN0b3JBbGwoJy5xLWRhdGVfX2FjdGlvbnMgYnV0dG9uJyldLmZpbmQoYiA9PiBbJ3phdnJpdCcsICdjbG9zZSddLmluY2x1ZGVzKG5vcm1hbGl6ZShiLnRleHRDb250ZW50KSkpOwogICAgaWYgKHZpc2libGUocGlja2VyKSAmJiBjbG9zZSAmJiAhY2xvc2UuZGlzYWJsZWQpIGNsb3NlLmNsaWNrKCk7CiAgICBhd2FpdCB3YWl0Rm9yKCgpID0+IFsuLi5kb2N1bWVudC5xdWVyeVNlbGVj",
      "dG9yQWxsKCd0ZC5mYy10aW1lZ3JpZC1jb2xbZGF0YS1kYXRlXSx0aC5mYy1jb2wtaGVhZGVyLWNlbGxbZGF0YS1kYXRlXScpXS5zb21lKGUgPT4gZS5kYXRhc2V0LmRhdGUgPT09IGRhdGUpLAogICAgICAnRGVuIGJ5bCB2eWJyw6FuLCBhbGUgamVobyB6b2JyYXplbsOtIHYga2FsZW5kw6HFmWkgc2UgbmVwb2RhxZlpbG8gcG90dnJkaXQuIFprb250cm9sdWp0ZSBkYXR1bSBydcSNbsSbLicsIDEwMDAwKTsKICAgIGF3YWl0IHdhaXRGb3IoKCkgPT4gIXN0YXRlLnBlbmRpbmcuc2l6ZSwgJ0thbGVuZMOhxZkgamXFoXTEmyBuZW5hxI1ldGwgdWTDoWxvc3RpLiBaa29udHJvbHVqdGUgenZvbGVuw70gZGVuLicsIDEwMDAwKTsKICAgIGNoZWNrKCk7CiAgfQogIGFzeW5jIGZ1bmN0aW9uIG5hdmlnYXRlVG9TbG90KHNsb3QsIHJlc291cmNlSWQpIHsKICAgIGNvbnN0IGhvbGlkYXk9aG9saWRheUluSW50ZXJ2YWwoc2xvdC5zdGFydCxzbG90LmVuZCk7CiAgICBpZihob2xpZGF5KXRocm93IEVycm9yKGhvbGlkYXkrJyDigJMgcmV6ZXJ2YWNlIHZlIHN2w6F0ZWsgamUgemFibG9rb3bDoW5hLicpOwogICAgY29uc3QgbWVldGluZz1tZWV0aW5nQ29uZmxpY3QocmVzb3VyY2VJZCxzbG90LnN0YXJ0LHNsb3QuZW5kKTsKICAgIGlmKG1lZXRpbmcpdGhyb3cgRXJyb3IobWVldGluZ01lc3NhZ2UobWVldGluZykpOwogICAgY29uc3QgZGF0ZSA9IHBhcnRzKHNsb3Quc3RhcnQpLmRhdGU7CiAgICBhd2FpdCBuYXZpZ2F0ZUNhbGVuZGFyRGF0ZShkYXRlKTsKICAgIGF3",
      "YWl0IGVuc3VyZVRoZXJhcGlzdFZpc2libGUoZGF0ZSwgcmVzb3VyY2VJZCwgc2xvdC50aXRsZSk7CiAgICBhd2FpdCB3YWl0Rm9yKCgpID0+ICFzdGF0ZS5wZW5kaW5nLnNpemUsICdLYWxlbmTDocWZIGplxaF0xJsgbmHEjcOtdMOhIHVkw6Fsb3N0aSB6YXBudXTDqWhvIHRlcmFwZXV0YS4nLCAxMDAwMCk7CiAgICBjb25zdCBjbG9jayA9IHBhcnRzKHNsb3Quc3RhcnQpLnRpbWU7CiAgICBjb25zdCByb3dzID0gWy4uLmRvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGwoJy5mYy10aW1lZ3JpZC1zbG90LWxhbmVbZGF0YS10aW1lXScpXTsKICAgIGNvbnN0IHJvdyA9IHJvd3MuZmlsdGVyKGUgPT4gZS5kYXRhc2V0LnRpbWUgPD0gY2xvY2spLnNvcnQoKGEsIGIpID0+IGIuZGF0YXNldC50aW1lLmxvY2FsZUNvbXBhcmUoYS5kYXRhc2V0LnRpbWUpKVswXTsKICAgIGlmIChyb3cpIHJvdy5zY3JvbGxJbnRvVmlldyh7IGJsb2NrOiAnY2VudGVyJywgaW5saW5lOiAnbmVhcmVzdCcsIGJlaGF2aW9yOiAnc21vb3RoJyB9KTsKICAgIGNvbnN0IGNvbHVtbiA9IFsuLi5kb2N1bWVudC5xdWVyeVNlbGVjdG9yQWxsKCd0ZC5mYy10aW1lZ3JpZC1jb2xbZGF0YS1kYXRlXVtkYXRhLXJlc291cmNlLWlkXScpXS5maW5kKGUgPT4gZS5kYXRhc2V0LmRhdGUgPT09IGRhdGUgJiYgZS5kYXRhc2V0LnJlc291cmNlSWQgPT09IHJlc291cmNlSWQpOwogICAgaWYgKGNvbHVtbikgewogICAgICBjb25zdCBvbGQgPSBjb2x1bW4uc3R5bGUub3V0bGluZTsKICAgICAgY29sdW1uLnN0",
      "eWxlLm91dGxpbmUgPSAnMnB4IHNvbGlkICNlZDQzNzQnOwogICAgICBzZXRUaW1lb3V0KCgpID0+IHsgY29sdW1uLnN0eWxlLm91dGxpbmUgPSBvbGQ7IH0sIDQwMDApOwogICAgfQogICAgcmV0dXJuIGNvbHVtbiA/ICdLYWxlbmTDocWZIG90ZXbFmWVuIG5hIHZ5YnJhbsOpbSBkbmk7IHNsb3VwZWMgdGVyYXBldXRhIGplIGRvxI1hc27EmyB6dsO9cmF6bsSbbi4nIDoKICAgICAgJ0thbGVuZMOhxZkgb3RldsWZZW4gbmEgdnlicmFuw6ltIGRuaS4gVGVyYXBldXQgbmVuw60gdiBha3R1w6FsbsOtbSB6b2JyYXplbsOtIOKAlCB2eWJlcnRlIGplaiB2ZSBmaWx0cnUuJzsKICB9CiAgLy8gUMWZZW5vcyBwcm9iw61ow6EgcMWZZXMgc2t1dGXEjW7DqSBvdmzDoWRhY8OtIHBydmt5OyBuaWtkeSBuZW9kZXPDrWzDoSBmb3JtdWzDocWZLgogIGNvbnN0IHZpc2l0VmlzaWJsZSA9IG5vZGUgPT4gISFub2RlICYmIG5vZGUuZ2V0Q2xpZW50UmVjdHMoKS5sZW5ndGggPiAwOwogIGZ1bmN0aW9uIHZpc2l0RmllbGQoZm9ybSwgbmFtZSkgewogICAgY29uc3QgbWF0Y2hlcz1bLi4uZm9ybS5xdWVyeVNlbGVjdG9yQWxsKCdsYWJlbC5xLWZpZWxkJyldLmZpbHRlcihsYWJlbD0+CiAgICAgIG5vcm1hbGl6ZShsYWJlbC5xdWVyeVNlbGVjdG9yKCcucS1maWVsZF9fYmVmb3JlIHAnKT8udGV4dENvbnRlbnQpLnJlcGxhY2UoL1wqL2csJycpLnRyaW0oKT09PW5vcm1hbGl6ZShuYW1lKSk7CiAgICBpZihtYXRjaGVzLmxlbmd0aCE9PTEpdGhyb3cgRXJyb3IoJ1BvbGUgJytu",
      "YW1lKycgbmVuw60gamVkbm96bmHEjW7DqS4nKTsKICAgIHJldHVybiBtYXRjaGVzWzBdOwogIH0KICBmdW5jdGlvbiB2aXNpdEZvcm0oKSB7CiAgICBjb25zdCBmb3Jtcz1bLi4uZG9jdW1lbnQucXVlcnlTZWxlY3RvckFsbCgnZm9ybS5xLWZvcm0nKV0uZmlsdGVyKGZvcm09PnZpc2l0VmlzaWJsZShmb3JtKSYmCiAgICAgIGZvcm0ucXVlcnlTZWxlY3RvcignLmRhdGUtdGltZV9faW5wdXQtZ3JvdXAnKSYmWy4uLmZvcm0ucXVlcnlTZWxlY3RvckFsbCgnLnEtZmllbGRfX2JlZm9yZSBwJyldLnNvbWUocD0+bm9ybWFsaXplKHAudGV4dENvbnRlbnQpLnJlcGxhY2UoL1wqL2csJycpLnRyaW0oKT09PSdrbGllbnQnKSk7CiAgICBpZihmb3Jtcy5sZW5ndGg+MSl0aHJvdyBFcnJvcignSmUgb3RldsWZZW5vIHbDrWNlIGZvcm11bMOhxZnFryBuw6F2xaF0xJt2eS4nKTsKICAgIHJldHVybiBmb3Jtc1swXTsKICB9CiAgZnVuY3Rpb24gdmlzaXRJbnB1dChpbnB1dCx2YWx1ZSkgewogICAgaWYoIWlucHV0fHxpbnB1dC5kaXNhYmxlZHx8aW5wdXQucmVhZE9ubHkpdGhyb3cgRXJyb3IoJ1BvbGUgbsOhdsWhdMSbdnkgbmVsemUgdXByYXZpdC4nKTsKICAgIGlucHV0LmZvY3VzKCk7CiAgICBPYmplY3QuZ2V0T3duUHJvcGVydHlEZXNjcmlwdG9yKEhUTUxJbnB1dEVsZW1lbnQucHJvdG90eXBlLCd2YWx1ZScpLnNldC5jYWxsKGlucHV0LHZhbHVlKTsKICAgIGlucHV0LmRpc3BhdGNoRXZlbnQobmV3IEV2ZW50KCdpbnB1dCcse2J1YmJsZXM6dHJ1ZX0pKTsKICAg",
      "IGlucHV0LmRpc3BhdGNoRXZlbnQobmV3IEV2ZW50KCdjaGFuZ2UnLHtidWJibGVzOnRydWV9KSk7aW5wdXQuYmx1cigpOwogIH0KICBhc3luYyBmdW5jdGlvbiB2aXNpdFNlbGVjdChmaWVsZCwgdGl0bGUsIHBhdGllbnRJZD1udWxsLCBtYXRjaGVzVGl0bGU9bnVsbCwgbWF0Y2hlc09wdGlvbj1udWxsLCBjaGVjaz0oKT0+e30pIHsKICAgIGNoZWNrKCk7CiAgICBjb25zdCBtYXRjaGVzVGV4dD1tYXRjaGVzVGl0bGV8fCgodGV4dCk9Pm5vcm1hbGl6ZSh0ZXh0KT09PW5vcm1hbGl6ZSh0aXRsZSkpOwogICAgY29uc3QgY29tYm89ZmllbGQucXVlcnlTZWxlY3RvcignW3JvbGU9ImNvbWJvYm94Il0nKTsKICAgIGlmKCFjb21ibyl0aHJvdyBFcnJvcignVsO9YsSbcm92w6kgcG9sZSBuZW7DrSBkb3N0dXBuw6kuJyk7CiAgICBjb25zdCBjdXJyZW50PWZpZWxkLnF1ZXJ5U2VsZWN0b3IoJy5xLWZpZWxkX19uYXRpdmUgLmVsbGlwc2lzJyk/LnRleHRDb250ZW50LnRyaW0oKTsKICAgIGlmKCFwYXRpZW50SWQmJiFtYXRjaGVzT3B0aW9uJiZtYXRjaGVzVGV4dChjdXJyZW50KSlyZXR1cm4gdHJ1ZTsKICAgIGZpZWxkLnF1ZXJ5U2VsZWN0b3IoJy5xLWZpZWxkX19jb250cm9sJykuY2xpY2soKTsKICAgIHRyeSB7CiAgICAgIGF3YWl0IHdhaXRGb3IoKCk9PntjaGVjaygpO3JldHVybiBjb21iby5nZXRBdHRyaWJ1dGUoJ2FyaWEtZXhwYW5kZWQnKT09PSd0cnVlJzt9LCdOYWLDrWRrYSBzZSBuZW90ZXbFmWVsYS4nKTsKICAgICAgY29uc3QgbWF0Y2hlcz1hd2Fp",
      "dCB3YWl0Rm9yKCgpPT57CiAgICAgICAgY2hlY2soKTsKICAgICAgICBsZXQgbGlzdD1kb2N1bWVudC5nZXRFbGVtZW50QnlJZChjb21iby5nZXRBdHRyaWJ1dGUoJ2FyaWEtY29udHJvbHMnKSk7CiAgICAgICAgaWYoIWxpc3R8fCF2aXNpdFZpc2libGUobGlzdCkpewogICAgICAgICAgY29uc3QgbGlzdHM9Wy4uLmRvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGwoJ1tyb2xlPSJsaXN0Ym94Il0nKV0uZmlsdGVyKHZpc2l0VmlzaWJsZSk7CiAgICAgICAgICBpZihsaXN0cy5sZW5ndGghPT0xKXJldHVybiBudWxsOwogICAgICAgICAgbGlzdD1saXN0c1swXTsKICAgICAgICB9CiAgICAgICAgbGV0IG9wdGlvbnM9Wy4uLmxpc3QucXVlcnlTZWxlY3RvckFsbCgnW3JvbGU9Im9wdGlvbiJdJyldLmZpbHRlcih2aXNpdFZpc2libGUpOwogICAgICAgIGlmKCFvcHRpb25zLmxlbmd0aClvcHRpb25zPVsuLi5saXN0LnF1ZXJ5U2VsZWN0b3JBbGwoJy5xLWl0ZW0tLWNsaWNrYWJsZScpXS5maWx0ZXIodmlzaXRWaXNpYmxlKTsKICAgICAgICBjb25zdCBmb3VuZD1vcHRpb25zLmZpbHRlcihvcHRpb249PnBhdGllbnRJZCA/CiAgICAgICAgICBvcHRpb24uZ2V0QXR0cmlidXRlKCdkYXRhLXBhdGllbnQtaWQnKT09PXBhdGllbnRJZHx8Wy4uLm9wdGlvbi5xdWVyeVNlbGVjdG9yQWxsKCdhW2hyZWZdJyldLnNvbWUoYT0+cGF0aWVudENhcmRLZXkobmV3IFVSTChhLmhyZWYsbG9jYXRpb24uaHJlZikucGF0aG5hbWUpPT09cGF0aWVudElkKSA6CiAgICAgICAgICBtYXRj",
      "aGVzT3B0aW9uP21hdGNoZXNPcHRpb24ob3B0aW9uKTptYXRjaGVzVGV4dChvcHRpb24ucXVlcnlTZWxlY3RvcignLnEtaXRlbV9fbGFiZWw6bm90KC5xLWl0ZW1fX2xhYmVsLS1jYXB0aW9uKScpPy50ZXh0Q29udGVudHx8b3B0aW9uLnRleHRDb250ZW50KSk7CiAgICAgICAgaWYoZm91bmQubGVuZ3RoPjEpdGhyb3cgRXJyb3IoJ05hYsOtZGthIG9ic2FodWplIHbDrWNlIHNob2Ruw71jaCBwb2xvxb5lay4gVnliZXJ0ZSBwb2xvxb5rdSBydcSNbsSbLicpOwogICAgICAgIHJldHVybiBmb3VuZC5sZW5ndGg9PT0xP2ZvdW5kOm51bGw7CiAgICAgIH0sJ1Bvxb5hZG92YW7DoSBwb2xvxb5rYSBzZSB2IG5hYsOtZGNlIG5lbmHEjWV0bGEgbmVibyBuZW7DrSBkb3N0dXBuw6EuIFZ5YmVydGUgamVqIHJ1xI1uxJsuJywxMDAwMCk7CiAgICAgIGNoZWNrKCk7bWF0Y2hlc1swXS5jbGljaygpOwogICAgICBhd2FpdCB3YWl0Rm9yKCgpPT57Y2hlY2soKTtyZXR1cm4gY29tYm8uZ2V0QXR0cmlidXRlKCdhcmlhLWV4cGFuZGVkJykhPT0ndHJ1ZSc7fSwnVsO9YsSbciBuZWJ5bCBwb3R2cnplbi4nKTsKICAgICAgYXdhaXQgd2FpdEZvcigoKT0+e2NoZWNrKCk7cmV0dXJuIHBhdGllbnRJZCA/ICEhZmllbGQucXVlcnlTZWxlY3RvcignLnEtZmllbGRfX25hdGl2ZSAuZWxsaXBzaXMnKT8udGV4dENvbnRlbnQudHJpbSgpIDoKICAgICAgICBtYXRjaGVzVGV4dChmaWVsZC5xdWVyeVNlbGVjdG9yKCcucS1maWVsZF9fbmF0aXZlIC5lbGxpcHNpcycpPy50ZXh0Q29udGVu",
      "dCk7fSwKICAgICAgICAnRm9ybXVsw6HFmSBuZXBvdHZyZGlsIHZ5YnJhbm91IHBvbG/Fvmt1LicsMTAwMDApOwogICAgICByZXR1cm4gdHJ1ZTsKICAgIH0gY2F0Y2goZXJyb3Ipe2lmKG1hdGNoZXNUaXRsZSllcnJvci5ub1JldHJ5PXRydWU7dGhyb3cgZXJyb3I7fQogICAgZmluYWxseSB7CiAgICAgIC8vIEVzY2FwZSBhIGtsaWvDoW7DrSBuYSBib2R5IG1vaG91IHphdsWZw610IGNlbMO9IGRpYWxvZyBub3bDqSBuw6F2xaF0xJt2eS4KICAgICAgLy8gTmFiw61ka3UgemF2w61yw6FtZSBqZW4gamVqw61tIHZsYXN0bsOtbSBvdmzDoWTDoW7DrW0gdXZuaXTFmSBmb3JtdWzDocWZZS4KICAgICAgaWYoZmllbGQuaXNDb25uZWN0ZWQmJmNvbWJvLmdldEF0dHJpYnV0ZSgnYXJpYS1leHBhbmRlZCcpPT09J3RydWUnKXsKICAgICAgICBjaGVjaygpOwogICAgICAgIGNvbnN0IGNvbnRyb2w9ZmllbGQucXVlcnlTZWxlY3RvcignLnEtZmllbGRfX2NvbnRyb2wnKTsKICAgICAgICBpZighY29udHJvbCl0aHJvdyBFcnJvcignTmFiw61ka3UgbmVsemUgYmV6cGXEjW7EmyB6YXbFmcOtdC4gWmF2xZlldGUgamkgcnXEjW7Emy4nKTsKICAgICAgICBjb250cm9sLmNsaWNrKCk7CiAgICAgICAgYXdhaXQgd2FpdEZvcigoKT0+e2NoZWNrKCk7cmV0dXJuIGNvbWJvLmdldEF0dHJpYnV0ZSgnYXJpYS1leHBhbmRlZCcpIT09J3RydWUnO30sJ05hYsOtZGthIHrFr3N0YWxhIG90ZXbFmWVuw6EuIFphdsWZZXRlIGppIHJ1xI1uxJsuJywyMDAwKTsKICAgICAgfQogICAg",
      "fQogIH0KICBmdW5jdGlvbiBuZXdWaXNpdEJ1dHRvblRleHQoYnV0dG9uKSB7CiAgICBjb25zdCBleHBsaWNpdD1idXR0b24uZ2V0QXR0cmlidXRlKCdhcmlhLWxhYmVsJyk7CiAgICBpZihleHBsaWNpdClyZXR1cm4gbm9ybWFsaXplKGV4cGxpY2l0KS5yZXBsYWNlKC9eXCtccyovLCAnJykudHJpbSgpOwogICAgY29uc3QgY29weT1idXR0b24uY2xvbmVOb2RlKHRydWUpOwogICAgY29weS5xdWVyeVNlbGVjdG9yQWxsKCdpLC5xLWljb24sc3ZnLC5xLWZvY3VzLWhlbHBlcicpLmZvckVhY2gobm9kZT0+bm9kZS5yZW1vdmUoKSk7CiAgICByZXR1cm4gbm9ybWFsaXplKGNvcHkudGV4dENvbnRlbnQpLnJlcGxhY2UoL15cK1xzKi8sICcnKS5yZXBsYWNlKC9ccysvZywnICcpLnRyaW0oKTsKICB9CiAgZnVuY3Rpb24gdmlzaXRQYXRpZW50SWQoZm9ybSkgewogICAgY29uc3QgZmllbGQ9dmlzaXRGaWVsZChmb3JtLCdLbGllbnQnKTsKICAgIGNvbnN0IGlkcz1uZXcgU2V0KFsuLi5maWVsZC5xdWVyeVNlbGVjdG9yQWxsKCdbZGF0YS1wYXRpZW50LWlkXSxhW2hyZWZdJyldLm1hcChub2RlPT4KICAgICAgbm9kZS5nZXRBdHRyaWJ1dGUoJ2RhdGEtcGF0aWVudC1pZCcpfHxwYXRpZW50Q2FyZEtleShuZXcgVVJMKG5vZGUuaHJlZixsb2NhdGlvbi5ocmVmKS5wYXRobmFtZSkpLmZpbHRlcihCb29sZWFuKSk7CiAgICBpZihpZHMuc2l6ZT4xKXRocm93IEVycm9yKCdUb3Rvxb5ub3N0IGtsaWVudGEgdmUgZm9ybXVsw6HFmWkgbmVuw60gamVkbm96bmHEjW7DoS4n",
      "KTsKICAgIHJldHVybiBbLi4uaWRzXVswXXx8bnVsbDsKICB9CiAgYXN5bmMgZnVuY3Rpb24gb3BlblZpc2l0RnJvbUNhcmQocGF0aWVudElkLCBjaGVjaz0oKT0+e30sIG9uT3BlbmluZz0oKT0+e30pIHsKICAgIGNoZWNrKCk7CiAgICBjb25zdCBjdXJyZW50SWQ9cGF0aWVudENhcmRLZXkobG9jYXRpb24ucGF0aG5hbWUpOwogICAgaWYocGF0aWVudElkJiZjdXJyZW50SWQhPT1wYXRpZW50SWQpdGhyb3cgRXJyb3IoJ1RlbnRvIG7DoXZyaCBwb2Now6F6w60geiBqaW7DqSBrYXJ0eSBrbGllbnRhLiBPdGV2xZlldGUgRnl6aW9uKyB6IGFrdHXDoWxuw60ga2FydHkgYSB2eWJlcnRlIHRlcm3DrW4gem5vdnUuJyk7CiAgICBsZXQgZm9ybT12aXNpdEZvcm0oKTsKICAgIGNvbnN0IGV4aXN0aW5nPSEhZm9ybTsKICAgIGlmKGV4aXN0aW5nJiYoIXBhdGllbnRJZHx8dmlzaXRQYXRpZW50SWQoZm9ybSkhPT1wYXRpZW50SWQpKXRocm93IEVycm9yKCdPdGV2xZllbsO9IGZvcm11bMOhxZkgbmVsemUgYmV6cGXEjW7EmyBwxZlpxZlhZGl0IGtsaWVudG92aS4gWmF2xZlldGUgamVqIGEgc3B1c8WldGUgcMWZw61wcmF2dSB6IGthcnR5IGtsaWVudGEuJyk7CiAgICBpZighZm9ybSl7CiAgICAgIGNvbnN0IGJ1dHRvbnM9Wy4uLmRvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGwoJ2J1dHRvbixhJyldLmZpbHRlcihidXR0b249PgogICAgICAgICh2aXNpdFZpc2libGUoYnV0dG9uKXx8YnV0dG9uLmhhc0F0dHJpYnV0ZSgnZGF0YS1meXppb24tcGx1cy1oaWRkZW4tbmV3",
      "LXZpc2l0JykpJiYhYnV0dG9uLmNsb3Nlc3QoJ2Zvcm0sW3JvbGU9ImRpYWxvZyJdLC5xLWRpYWxvZycpJiYhYnV0dG9uLmRpc2FibGVkJiZidXR0b24uZ2V0QXR0cmlidXRlKCdhcmlhLWRpc2FibGVkJykhPT0ndHJ1ZScmJgogICAgICAgIFsnbm92YSBuYXZzdGV2YScsJ25hdnN0ZXZhJ10uaW5jbHVkZXMobmV3VmlzaXRCdXR0b25UZXh0KGJ1dHRvbikpKTsKICAgICAgaWYoYnV0dG9ucy5sZW5ndGghPT0xKXRocm93IEVycm9yKCdUbGHEjcOtdGtvICsgTsOhdsWhdMSbdmEgLyBOb3bDoSBuw6F2xaF0xJt2YSBuZWJ5bG8gamVkbm96bmHEjW7EmyBuYWxlemVubyBuYSBrYXJ0xJsuIE90ZXbFmWV0ZSBmb3JtdWzDocWZIHJ1xI1uxJsgYSBrbGlrbsSbdGUgbmEgUMWZaXByYXZpdCBuw6F2xaF0xJt2dSB6bm92dS4nKTsKICAgICAgY2hlY2soKTtvbk9wZW5pbmcoKTtidXR0b25zWzBdLmNsaWNrKCk7CiAgICAgIGZvcm09YXdhaXQgd2FpdEZvcigoKT0+e2NoZWNrKCk7cmV0dXJuIHZpc2l0Rm9ybSgpO30sJ0Zvcm11bMOhxZkgTm92w6EgbsOhdsWhdMSbdmEgc2UgcG8ga2xpa251dMOtIG5lb3RldsWZZWwuJyxUSU1FT1VUUy5mb3JtKTsKICAgIH0KICAgIGF3YWl0IHdhaXRGb3IoKCk9PnsKICAgICAgY2hlY2soKTsKICAgICAgY29uc3QgbGl2ZT12aXNpdEZvcm0oKTtpZighbGl2ZSlyZXR1cm4gZmFsc2U7CiAgICAgIHRyeSB7CiAgICAgICAgY29uc3QgZmllbGRzPVsnS2xpZW50JywnVGVyYXBldXQnLCdEw6lsa2EgKG1pbi4pJ10ubWFwKG5hbWU9PnZp",
      "c2l0RmllbGQobGl2ZSxuYW1lKSk7CiAgICAgICAgY29uc3QgaW5wdXRzPVsuLi5saXZlLnF1ZXJ5U2VsZWN0b3JBbGwoJy5kYXRlLXRpbWVfX2lucHV0LWdyb3VwIGlucHV0LnEtZmllbGRfX25hdGl2ZScpXTsKICAgICAgICBjb25zdCBjb250cm9scz1bZmllbGRzWzFdLnF1ZXJ5U2VsZWN0b3IoJ1tyb2xlPSJjb21ib2JveCJdJyksZmllbGRzWzJdLnF1ZXJ5U2VsZWN0b3IoJ2lucHV0LnEtZmllbGRfX25hdGl2ZScpLC4uLmlucHV0c107CiAgICAgICAgaWYoaW5wdXRzLmxlbmd0aCE9PTJ8fGNvbnRyb2xzLnNvbWUoaW5wdXQ9PiFpbnB1dHx8aW5wdXQuZGlzYWJsZWR8fGlucHV0LmdldEF0dHJpYnV0ZSgnYXJpYS1kaXNhYmxlZCcpPT09J3RydWUnKSlyZXR1cm4gZmFsc2U7CiAgICAgICAgaWYoY3VycmVudElkJiYhZmllbGRzWzBdLnF1ZXJ5U2VsZWN0b3IoJy5xLWZpZWxkX19uYXRpdmUgLmVsbGlwc2lzJyk/LnRleHRDb250ZW50LnRyaW0oKSlyZXR1cm4gZmFsc2U7CiAgICAgICAgLy8gUMWZZWQgemFow6FqZW7DrW0gesOhcGlzdSBtxa/FvmUgVnVlIMO6dm9kbsOtIGZvcm11bMOhxZkgbmFocmFkaXQgcG8gbmHEjXRlbsOtIGRhdC4KICAgICAgICBmb3JtPWxpdmU7CiAgICAgICAgY29uc3QgaWQ9dmlzaXRQYXRpZW50SWQobGl2ZSk7CiAgICAgICAgaWYoaWQmJmlkIT09cGF0aWVudElkKXJldHVybiBmYWxzZTsKICAgICAgICByZXR1cm4gdHJ1ZTsKICAgICAgfWNhdGNoKF8pe3JldHVybiBmYWxzZTt9CiAgICB9LCdGb3JtdWzDocWZIG5lYm8g",
      "cMWZZWR2eXBsbsSbbsOtIGtsaWVudGEgamXFoXTEmyBuZW7DrSBwxZlpcHJhdmVuw6kuIMOaZGFqZSB0ZXJtw61udSBuZWJ5bHkgem3Em27Em255LicsVElNRU9VVFMuZm9ybSk7CiAgICByZXR1cm4gZm9ybTsKICB9CiAgYXN5bmMgZnVuY3Rpb24gd2FpdEZvclZpc2l0U2V0dGxlZChjaGVjaz0oKT0+e30pIHsKICAgIGxldCBsYXN0PW51bGwsbGFzdElucHV0cz1bXSxzaWduYXR1cmU9Jycsc3RhYmxlU2luY2U9RGF0ZS5ub3coKTsKICAgIHJldHVybiB3YWl0Rm9yKCgpPT57CiAgICAgIGNoZWNrKCk7CiAgICAgIGNvbnN0IGZvcm09dmlzaXRGb3JtKCk7aWYoIWZvcm0pcmV0dXJuIGZhbHNlOwogICAgICB0cnkgewogICAgICAgIGNvbnN0IGlucHV0cz1bLi4uZm9ybS5xdWVyeVNlbGVjdG9yQWxsKCcuZGF0ZS10aW1lX19pbnB1dC1ncm91cCBpbnB1dC5xLWZpZWxkX19uYXRpdmUnKSx2aXNpdEZpZWxkKGZvcm0sJ0TDqWxrYSAobWluLiknKS5xdWVyeVNlbGVjdG9yKCdpbnB1dC5xLWZpZWxkX19uYXRpdmUnKSx2aXNpdEZpZWxkKGZvcm0sJ1RlcmFwZXV0JykucXVlcnlTZWxlY3RvcignW3JvbGU9ImNvbWJvYm94Il0nKV07CiAgICAgICAgaWYoaW5wdXRzLmxlbmd0aCE9PTR8fGlucHV0cy5zb21lKGlucHV0PT4haW5wdXR8fCFpbnB1dC5pc0Nvbm5lY3RlZHx8aW5wdXQuZGlzYWJsZWQpKXJldHVybiBmYWxzZTsKICAgICAgICBjb25zdCBuZXh0PWlucHV0cy5tYXAoaW5wdXQ9PmlucHV0LnZhbHVlfHwnJykuam9pbignfCcpKyd8JytbJ0tsaWVudCcs",
      "J1NsdcW+YmEnLCdUZXJhcGV1dCcsJ03DrXN0bm9zdCddLm1hcChuYW1lPT52aXNpdEZpZWxkKGZvcm0sbmFtZSkucXVlcnlTZWxlY3RvcignLnEtZmllbGRfX25hdGl2ZSAuZWxsaXBzaXMnKT8udGV4dENvbnRlbnR8fCcnKS5qb2luKCd8Jyk7CiAgICAgICAgaWYoZm9ybSE9PWxhc3R8fGlucHV0cy5zb21lKChpbnB1dCxpKT0+aW5wdXQhPT1sYXN0SW5wdXRzW2ldKXx8bmV4dCE9PXNpZ25hdHVyZSl7bGFzdD1mb3JtO2xhc3RJbnB1dHM9aW5wdXRzO3NpZ25hdHVyZT1uZXh0O3N0YWJsZVNpbmNlPURhdGUubm93KCk7cmV0dXJuIGZhbHNlO30KICAgICAgICByZXR1cm4gRGF0ZS5ub3coKS1zdGFibGVTaW5jZT49MTAwMD9mb3JtOmZhbHNlOwogICAgICB9Y2F0Y2goXyl7cmV0dXJuIGZhbHNlO30KICAgIH0sJ0Zvcm11bMOhxZkgc2UgbmVkb2tvbsSNaWwgbmHEjcOtdGF0LiBaa3VzdGUgcMWZw61wcmF2dSB6bm92dS4nLFRJTUVPVVRTLmZvcm0pOwogIH0KICBhc3luYyBmdW5jdGlvbiByZXRyeVZpc2l0UHJlcGFyYXRpb24oYXR0ZW1wdCwgY2FuUmV0cnkpIHsKICAgIGZvcihsZXQgbnVtYmVyPTA7bnVtYmVyPDM7bnVtYmVyKyspewogICAgICB0cnl7cmV0dXJuIGF3YWl0IGF0dGVtcHQobnVtYmVyKTt9CiAgICAgIGNhdGNoKGVycm9yKXtpZihudW1iZXI9PT0yfHwhY2FuUmV0cnkoZXJyb3IpKXRocm93IGVycm9yO30KICAgIH0KICB9CiAgYXN5bmMgZnVuY3Rpb24gc2V0dGxlVmlzaXRWYWx1ZXMoY2hlY2tWYWx1ZXMpIHsKICAgIGNvbnN0IGRlYWRs",
      "aW5lPURhdGUubm93KCkrVElNRU9VVFMuc2V0dGxlO2xldCBzdGFibGVTaW5jZT1EYXRlLm5vdygpOwogICAgd2hpbGUoRGF0ZS5ub3coKTxkZWFkbGluZSl7CiAgICAgIGF3YWl0IG5ldyBQcm9taXNlKHJlc29sdmU9PnNldFRpbWVvdXQocmVzb2x2ZSwxMDApKTsKICAgICAgaWYoIWNoZWNrVmFsdWVzKCkpc3RhYmxlU2luY2U9RGF0ZS5ub3coKTsKICAgICAgZWxzZSBpZihEYXRlLm5vdygpLXN0YWJsZVNpbmNlPj0zMDAwKXJldHVybjsKICAgIH0KICAgIHRocm93IEVycm9yKCdGeXppb24gb3Bha292YW7EmyBwxZllcGlzdWplIGRhdHVtLCDEjWFzIG5lYm8gZMOpbGt1LiDDmmRhamUgbmVqc291IHBvdHZyemVuw6k7IHprb250cm9sdWp0ZSBmb3JtdWzDocWZIHJ1xI1uxJsuJyk7CiAgfQogIGZ1bmN0aW9uIHNlcnZpY2VOYW1lTWF0Y2hlcyhhY3R1YWwsIGV4cGVjdGVkLCBkdXJhdGlvbj1udWxsKSB7CiAgICBjb25zdCBjbGVhbj10ZXh0PT5ub3JtYWxpemUodGV4dCkucmVwbGFjZSgvXHMrL2csJycpLnJlcGxhY2UoL1soKS5dL2csJycpOwogICAgY29uc3QgY2FuZGlkYXRlPWNsZWFuKGFjdHVhbCksdGFyZ2V0PWNsZWFuKGV4cGVjdGVkKSxtaW51dGVzPS8oMTV8MzB8NDUpbWluJC8uZXhlYyh0YXJnZXQpPy5bMV07CiAgICByZXR1cm4gY2FuZGlkYXRlPT09dGFyZ2V0fHwhIW1pbnV0ZXMmJmNhbmRpZGF0ZT09PXRhcmdldCttaW51dGVzKydtaW4nfHx0YXJnZXQ9PT0ndGVyYXBpZScmJlsxNSwzMF0uaW5jbHVkZXMoZHVyYXRpb24pJiZjYW5kaWRh",
      "dGU9PT0ndGVyYXBpZScrZHVyYXRpb24rJ21pbic7CiAgfQogIGZ1bmN0aW9uIHNlcnZpY2VPcHRpb25NYXRjaGVzKG9wdGlvbiwgZXhwZWN0ZWQsIG1pbnV0ZXMpIHsKICAgIGNvbnN0IG5hbWU9b3B0aW9uLnF1ZXJ5U2VsZWN0b3IoJy5xLWl0ZW1fX2xhYmVsOm5vdCgucS1pdGVtX19sYWJlbC0tY2FwdGlvbiknKT8udGV4dENvbnRlbnR8fCcnOwogICAgaWYoIXNlcnZpY2VOYW1lTWF0Y2hlcyhuYW1lLGV4cGVjdGVkLG1pbnV0ZXMpKXJldHVybiBmYWxzZTsKICAgIGNvbnN0IGR1cmF0aW9ucz1bLi4uU3RyaW5nKG9wdGlvbi50ZXh0Q29udGVudHx8JycpLm1hdGNoQWxsKC8oPzpefFteXGRdKShcZCspXHMqbWluKD86dXQoPzphfHkpP3x1dGVzPyk/XGIvZ2kpXS5tYXAobWF0Y2g9Pk51bWJlcihtYXRjaFsxXSkpOwogICAgLy8gVSBzaG9kbsO9Y2ggbsOhenbFryBqZSByb3pob2R1asOtY8OtIGTDqWxrYSB2IGNlbMOpIHBvbG/FvmNlLCB2xI1ldG7EmyBwcmF2w6lobyBzbG91cGNlLgogICAgcmV0dXJuIGR1cmF0aW9ucy5sZW5ndGg+MCYmZHVyYXRpb25zLmV2ZXJ5KHZhbHVlPT52YWx1ZT09PW1pbnV0ZXMpOwogIH0KICBmdW5jdGlvbiBzZXJ2aWNlRm9yRHVyYXRpb24obWludXRlcykgewogICAgcmV0dXJuICh7MTU6J1RlcmFwaWUnLDMwOidUZXJhcGllJyw0NTona29tcGxleG7DrSB0ZXJhcGllIDQ1bWluJ30pW21pbnV0ZXNdfHxudWxsOwogIH0KICBhc3luYyBmdW5jdGlvbiB2ZXJpZnlWaXNpdFNsb3Qoc2xvdCwgc2lnbmFsLCBjaGVjaywgaW5j",
      "bHVkZU92ZXJ0aW1lPXRydWUsIGJsb2NraW5nKSB7CiAgICBjaGVjaygpOwogICAgaWYoIXNsb3R8fCFOdW1iZXIuaXNGaW5pdGUoc2xvdC5zdGFydCl8fHNsb3Quc3RhcnQ8PURhdGUubm93KCkpdGhyb3cgRXJyb3IoJ1Rlcm3DrW4gamnFviB6YcSNYWwgbmVibyBuZW7DrSBwbGF0bsO9LiBWeWhsZWRlanRlIG5vdsO9LicpOwogICAgY29uc3QgaG9saWRheT1ob2xpZGF5SW5JbnRlcnZhbChzbG90LnN0YXJ0LHNsb3QuZW5kKTsKICAgIGlmKGhvbGlkYXkpdGhyb3cgRXJyb3IoaG9saWRheSsnIOKAkyByZXplcnZhY2UgdmUgc3bDoXRlayBqZSB6YWJsb2tvdsOhbmEuJyk7CiAgICBjb25zdCBtZWV0aW5nPW1lZXRpbmdDb25mbGljdChzbG90LnJlc291cmNlSWQsc2xvdC5zdGFydCxzbG90LmVuZCk7CiAgICBpZihtZWV0aW5nKXRocm93IEVycm9yKG1lZXRpbmdNZXNzYWdlKG1lZXRpbmcpKTsKICAgIGlmKCFzdGF0ZS50cmFuc3BvcnQpdGhyb3cgRXJyb3IoJ0NoeWLDrSBwxZlpaGzDocWhZW7DrS4gT3RldsWZZXRlIGthbGVuZMOhxZkuJyk7CiAgICBjb25zdCBhdXRoPXtoZWFkZXJzOm5ldyBIZWFkZXJzKHN0YXRlLnRyYW5zcG9ydC5oZWFkZXJzKSxjcmVkZW50aWFsczpzdGF0ZS50cmFuc3BvcnQuY3JlZGVudGlhbHN9OwogICAgY29uc3QgcmVzb3VyY2VzPWFycmF5T2YoYXdhaXQgcmVhZEFwaSgnaHR0cHM6Ly9hcGkuZnl6aW9uLmN6L3YxL2NhbGVuZGFyLXVzZXJzL3Jlc291cmNlcy8nLGF1dGgsc2lnbmFsKSk7Y2hlY2soKTsKICAgIGNvbnN0IHJl",
      "c291cmNlPXJlc291cmNlcy5maW5kKHI9PnIuaWQ9PT1zbG90LnJlc291cmNlSWQpOwogICAgaWYoIXJlc291cmNlfHxub3JtYWxpemUocmVzb3VyY2UudGl0bGUpIT09bm9ybWFsaXplKHNsb3QudGl0bGUpfHxyZXNvdXJjZXMuZmlsdGVyKHI9Pm5vcm1hbGl6ZShyLnRpdGxlKT09PW5vcm1hbGl6ZShzbG90LnRpdGxlKSkubGVuZ3RoIT09MSkKICAgICAgdGhyb3cgRXJyb3IoJ1RlcmFwZXV0YSBuZWx6ZSBqZWRub3puYcSNbsSbIG92xJvFmWl0IHBvZGxlIGptw6luYSBhIElELiBWeWJlcnRlIGplaiBydcSNbsSbLicpOwogICAgY29uc3QgZGF0ZT1wYXJ0cyhzbG90LnN0YXJ0KS5kYXRlLHVybD1uZXcgVVJMKCdodHRwczovL2FwaS5meXppb24uY3ovdjEvY2FsZW5kYXItdXNlcnMvZXZlbnRzLycpOwogICAgdXJsLnNlYXJjaFBhcmFtcy5zZXQoJ3N0YXJ0JyxuZXcgRGF0ZShsb2NhbE1zKGRhdGUsJzAwOjAwOjAwJykpLnRvSVNPU3RyaW5nKCkpOwogICAgdXJsLnNlYXJjaFBhcmFtcy5zZXQoJ2VuZCcsbmV3IERhdGUobG9jYWxNcyhuZXh0RGF5KGRhdGUpLCcwMDowMDowMCcpKS50b0lTT1N0cmluZygpKTt1cmwuc2VhcmNoUGFyYW1zLmFwcGVuZCgndXNlcl9pZHMnLHNsb3QucmVzb3VyY2VJZCk7CiAgICBjb25zdCBldmVudHM9YXZhaWxhYmlsaXR5T25seShhcnJheU9mKGF3YWl0IHJlYWRBcGkodXJsLGF1dGgsc2lnbmFsKSkpO2NoZWNrKCk7CiAgICBpZighcHJldmlld01vZGVsKHNsb3QscmVzb3VyY2UsZXZlbnRzLERhdGUubm93KCksaW5jbHVk",
      "ZU92ZXJ0aW1lLGJsb2NraW5nKS5mcmVlKXRocm93IEVycm9yKCdUZXJtw61uIGppxb4gbmVuw60gdm9sbsO9LiBTcHVzxaV0ZSBub3bDqSBobGVkw6Fuw60uJyk7CiAgfQogIGFzeW5jIGZ1bmN0aW9uIHByZXBhcmVWaXNpdChzbG90LCBwYXRpZW50SWQsIHByb2dyZXNzPSgpPT57fSwgc2lnbmFsLCBpbmNsdWRlT3ZlcnRpbWU9dHJ1ZSwgYmxvY2tpbmcpIHsKICAgIGNvbnN0IHBhdGg9bG9jYXRpb24ucGF0aG5hbWUsZGVhZGxpbmU9RGF0ZS5ub3coKStUSU1FT1VUUy5wcmVwYXJhdGlvbjsKICAgIGlmKCFwYXRpZW50SWR8fHBhdGllbnRDYXJkS2V5KHBhdGgpIT09cGF0aWVudElkKXRocm93IEVycm9yKCdTcHVzxaV0ZSBwxZnDrXByYXZ1IHoga2FydHkgcG/FvmFkb3ZhbsOpaG8ga2xpZW50YS4nKTsKICAgIGxldCBib3VuZEZvcm09bnVsbCxjbGllbnRTaWduYXR1cmU9bnVsbCxjb250ZXh0UGF0aD1wYXRoLG9wZW5pbmdGcm9tQ2FyZD1mYWxzZTsKICAgIGxldCBmb3JtLGNhbmNlbGxlZD1mYWxzZSxzZXJ2aWNlQXR0ZW1wdHM9MCxzZXJ2aWNlU2VsZWN0ZWQ9ZmFsc2U7CiAgICBjb25zdCByZXF1ZXN0ZWRTZXJ2aWNlPXNlcnZpY2VGb3JEdXJhdGlvbigoc2xvdC5lbmQtc2xvdC5zdGFydCkvTUlOKTsKICAgIC8vIGZvY3VzKCkvYmx1cigpIG1vaG91IHZ5dm9sYXQgZMWvdsSbcnlob2Ruw6kgY2hhbmdlIHVkw6Fsb3N0aSBpIHDFmWkgbmHFoWVtIHrDoXBpc3UuCiAgICAvLyBSdcSNbsOtIHrDoXNhaCByb3pwb3puw6F2w6FtZSBwb2RsZSB1xb5pdmF0",
      "ZWxza8OpaG8gesOhbcSbcnUgcMWZZWQgc2Ftb3Rub3Ugem3Em25vdS4KICAgIGNvbnN0IG9uRWRpdD1ldmVudD0+ewogICAgICBpZighZXZlbnQuaXNUcnVzdGVkKXJldHVybjsKICAgICAgY29uc3QgdGFyZ2V0PWV2ZW50LnRhcmdldDsKICAgICAgaWYoZXZlbnQudHlwZT09PSdwb2ludGVyZG93bid8fGV2ZW50LnR5cGU9PT0na2V5ZG93bid8fAogICAgICAgIGV2ZW50LnR5cGU9PT0nYmVmb3JlaW5wdXQnJiZ0YXJnZXQ/LmNsb3Nlc3Q/LignZm9ybS5xLWZvcm0sW3JvbGU9Imxpc3Rib3giXSwucS1tZW51JykpY2FuY2VsbGVkPXRydWU7CiAgICB9OwogICAgY29uc3QgZXZlbnRzPVsnYmVmb3JlaW5wdXQnLCdwb2ludGVyZG93bicsJ2tleWRvd24nXTsKICAgIGV2ZW50cy5mb3JFYWNoKHR5cGU9PmRvY3VtZW50LmFkZEV2ZW50TGlzdGVuZXIodHlwZSxvbkVkaXQsdHJ1ZSkpOwogICAgY29uc3QgY2hlY2s9KCk9PnsKICAgICAgaWYoY2FuY2VsbGVkfHxzaWduYWw/LmFib3J0ZWQpdGhyb3cgRXJyb3IoJ1DFmcOtcHJhdmEgcMWZZXJ1xaFlbmEgdcW+aXZhdGVsZW0uJyk7CiAgICAgIGlmKERhdGUubm93KCk+PWRlYWRsaW5lKXRocm93IEVycm9yKCdWeXByxaFlbCBjZWxrb3bDvSBsaW1pdCBwxZnDrXByYXZ5ICgxMjAgc2VrdW5kKS4nKTsKICAgICAgY29uc3QgY3VycmVudFBhdGllbnQ9cGF0aWVudENhcmRLZXkobG9jYXRpb24ucGF0aG5hbWUpOwogICAgICBpZihjdXJyZW50UGF0aWVudCYmY3VycmVudFBhdGllbnQhPT1wYXRpZW50SWQpdGhyb3cg",
      "RXJyb3IoJ090ZXbFmWVsYSBzZSBrYXJ0YSBqaW7DqWhvIGtsaWVudGEuIFDFmcOtcHJhdmEgYnlsYSB6YXN0YXZlbmEuJyk7CiAgICAgIGlmKG9wZW5pbmdGcm9tQ2FyZCYmbG9jYXRpb24ucGF0aG5hbWUhPT1jb250ZXh0UGF0aCYmCiAgICAgICAgKGN1cnJlbnRQYXRpZW50IT09cGF0aWVudElkfHwhL1wvbmV3XC8/JC8udGVzdChsb2NhdGlvbi5wYXRobmFtZSkpKXRocm93IEVycm9yKCdPdGV2xZllbGEgc2UgbmVvxI1la8OhdmFuw6Egc3Ryw6Fua2EgbcOtc3RvIG5vdsOpIG7DoXbFoXTEm3Z5LicpOwogICAgICBjb25zdCBxdWVyeVBhdGllbnQ9bmV3IFVSTFNlYXJjaFBhcmFtcyhsb2NhdGlvbi5zZWFyY2h8fCcnKS5nZXQoJ3BhdGllbnRJZCcpOwogICAgICBpZihxdWVyeVBhdGllbnQmJnF1ZXJ5UGF0aWVudCE9PXBhdGllbnRJZCl0aHJvdyBFcnJvcignRm9ybXVsw6HFmSB2IGFkcmVzZSBvZGthenVqZSBuYSBqaW7DqWhvIGtsaWVudGEuJyk7CiAgICAgIC8vIFZsYXN0bsOtIG90ZXbFmWVuw60gbm92w6kgbsOhdsWhdMSbdnkgbcWvxb5lIHDFmWVqw610IHoga2FydHkgbmEgamlub3UgYWRyZXN1LgogICAgICAvLyBQxZllY2hvZCBwb3ZvbHVqZW1lIHBvdXplIG1lemkgbmHFocOtbSBrbGlrbnV0w61tIGEgdXN0w6FsZW7DrW0gZm9ybXVsw6HFmWUuCiAgICAgIGlmKCFvcGVuaW5nRnJvbUNhcmQmJmxvY2F0aW9uLnBhdGhuYW1lIT09Y29udGV4dFBhdGgpdGhyb3cgRXJyb3IoJ1N0csOhbmthIHNlIGLEm2hlbSBwxZnDrXByYXZ5IHptxJtuaWxh",
      "LiBTcHVzxaV0ZSBwxZnDrXByYXZ1IHpub3Z1LicpOwogICAgICBpZihib3VuZEZvcm0pewogICAgICAgIGlmKHZpc2l0Rm9ybSgpIT09Ym91bmRGb3JtfHwhYm91bmRGb3JtLmlzQ29ubmVjdGVkKXRocm93IEVycm9yKCdGb3JtdWzDocWZIGJ5bCB6YXbFmWVuIG5lYm8gbmFocmF6ZW4uJyk7CiAgICAgICAgY29uc3QgaWQ9dmlzaXRQYXRpZW50SWQoYm91bmRGb3JtKSxuYW1lPXZpc2l0RmllbGQoYm91bmRGb3JtLCdLbGllbnQnKS5xdWVyeVNlbGVjdG9yKCcucS1maWVsZF9fbmF0aXZlIC5lbGxpcHNpcycpPy50ZXh0Q29udGVudC50cmltKCk7CiAgICAgICAgaWYoaWQmJmlkIT09cGF0aWVudElkfHxuYW1lIT09Y2xpZW50U2lnbmF0dXJlKXRocm93IEVycm9yKCdLbGllbnQgdmUgZm9ybXVsw6HFmWkgc2Ugem3Em25pbC4nKTsKICAgICAgfQogICAgfTsKICAgIHRyeSB7CiAgICAgIHByb2dyZXNzKCdPdsSbxZl1amkgYWt0dcOhbG7DrSBkb3N0dXBub3N0IHRlcm3DrW514oCmJyk7CiAgICAgIGF3YWl0IHZlcmlmeVZpc2l0U2xvdChzbG90LHNpZ25hbCxjaGVjayxpbmNsdWRlT3ZlcnRpbWUsYmxvY2tpbmcpO2NoZWNrKCk7CiAgICAgIHByb2dyZXNzKCdPdGV2w61yw6FtIGZvcm11bMOhxZkgbsOhdsWhdMSbdnnigKYnKTsKICAgICAgYXdhaXQgb3BlblZpc2l0RnJvbUNhcmQocGF0aWVudElkLGNoZWNrLCgpPT57b3BlbmluZ0Zyb21DYXJkPXRydWU7fSk7CiAgICAgIHByb2dyZXNzKCfEjGVrw6FtIG5hIGRva29uxI1lbsOtIG5hxI3DrXTDoW7DrSBm",
      "b3JtdWzDocWZZeKApicpOwogICAgICAvLyBUb3Rvxb5ub3N0IERPTSB1emx1IGEga2xpZW50YSB1emFta25lbWUgYcW+IHBvIGRva29uxI1lbsOtIMO6dm9kbsOtaG8gcMWZZWtyZXNsZW7DrS4KICAgICAgYm91bmRGb3JtPWF3YWl0IHdhaXRGb3JWaXNpdFNldHRsZWQoY2hlY2spOwogICAgICBjbGllbnRTaWduYXR1cmU9dmlzaXRGaWVsZChib3VuZEZvcm0sJ0tsaWVudCcpLnF1ZXJ5U2VsZWN0b3IoJy5xLWZpZWxkX19uYXRpdmUgLmVsbGlwc2lzJyk/LnRleHRDb250ZW50LnRyaW0oKTsKICAgICAgaWYoIWNsaWVudFNpZ25hdHVyZSl0aHJvdyBFcnJvcignRnl6aW9uIGRvc3VkIG5lcMWZZWR2eXBsbmlsIGtsaWVudGEuIFphdsWZZXRlIGZvcm11bMOhxZkgYSB6a3VzdGUgcMWZw61wcmF2dSB6bm92dS4nKTsKICAgICAgY29udGV4dFBhdGg9bG9jYXRpb24ucGF0aG5hbWU7b3BlbmluZ0Zyb21DYXJkPWZhbHNlOwogICAgICBjaGVjaygpOwogICAgICBhd2FpdCByZXRyeVZpc2l0UHJlcGFyYXRpb24oYXN5bmMoKT0+ewogICAgICAgIGNoZWNrKCk7Zm9ybT1hd2FpdCB3YWl0Rm9yVmlzaXRTZXR0bGVkKGNoZWNrKTsKICAgIGlmKHJlcXVlc3RlZFNlcnZpY2UmJiFzZXJ2aWNlU2VsZWN0ZWQmJnNlcnZpY2VBdHRlbXB0czwyKXsKICAgICAgc2VydmljZUF0dGVtcHRzKys7cHJvZ3Jlc3MoJ1Z5YsOtcsOhbSBzbHXFvmJ1ICcrcmVxdWVzdGVkU2VydmljZSsn4oCmJyk7CiAgICAgIHRyeXtzZXJ2aWNlU2VsZWN0ZWQ9YXdhaXQgdmlzaXRTZWxlY3Qodmlz",
      "aXRGaWVsZChmb3JtLCdTbHXFvmJhJykscmVxdWVzdGVkU2VydmljZSxudWxsLHRleHQ9PnNlcnZpY2VOYW1lTWF0Y2hlcyh0ZXh0LHJlcXVlc3RlZFNlcnZpY2UsKHNsb3QuZW5kLXNsb3Quc3RhcnQpL01JTiksb3B0aW9uPT5zZXJ2aWNlT3B0aW9uTWF0Y2hlcyhvcHRpb24scmVxdWVzdGVkU2VydmljZSwoc2xvdC5lbmQtc2xvdC5zdGFydCkvTUlOKSxjaGVjayk7fQogICAgICBjYXRjaChlcnJvcil7Y2hlY2soKTtwcm9ncmVzcygnU2x1xb5idSBzZSBuZXBvZGHFmWlsbyB2eWJyYXQuIFBva3JhxI11amkgdiBkb3BsbsSbbsOtIHRlcm3DrW514oCmJyk7fQogICAgICBjaGVjaygpO2Zvcm09YXdhaXQgd2FpdEZvclZpc2l0U2V0dGxlZChjaGVjayk7CiAgICB9CiAgICBwcm9ncmVzcygnRG9wbMWIdWppIHRlcmFwZXV0YSwgZMOpbGt1LCBkYXR1bSBhIMSNYXPigKYnKTsKICAgIGNvbnN0IHRoZXJhcGlzdD12aXNpdEZpZWxkKGZvcm0sJ1RlcmFwZXV0Jyk7CiAgICBpZighYXdhaXQgdmlzaXRTZWxlY3QodGhlcmFwaXN0LHNsb3QudGl0bGUsbnVsbCxudWxsLG51bGwsY2hlY2spKXRocm93IEVycm9yKCdUZXJhcGV1dCBuZWJ5bCBqZWRub3puYcSNbsSbIG5hbGV6ZW4gdiBuYWLDrWRjZS4gVnliZXJ0ZSBqZWogcnXEjW7Emy4nKTsKICAgIGNoZWNrKCk7Zm9ybT1hd2FpdCB3YWl0Rm9yVmlzaXRTZXR0bGVkKGNoZWNrKTsKICAgIGNvbnN0IGR1cmF0aW9uPVN0cmluZygoc2xvdC5lbmQtc2xvdC5zdGFydCkvTUlOKTsKICAgIHZpc2l0SW5wdXQodmlzaXRG",
      "aWVsZChmb3JtLCdEw6lsa2EgKG1pbi4pJykucXVlcnlTZWxlY3RvcignaW5wdXQucS1maWVsZF9fbmF0aXZlJyksZHVyYXRpb24pOwogICAgLy8gU2x1xb5iYSBhIGTDqWxrYSBtb2hvdSB2ZSBWdWUgc3B1c3RpdCBwxZllcG/EjWV0IMSNYXN1LiDEjGFzIHphcGlzdWplbWUgYcW+IHBvIG7Em20uCiAgICBmb3JtPWF3YWl0IHdhaXRGb3JWaXNpdFNldHRsZWQoY2hlY2spOwogICAgY29uc3Qge2RhdGUsdGltZX09cGFydHMoc2xvdC5zdGFydCksW3ksbSxkXT1kYXRlLnNwbGl0KCctJyk7CiAgICBmdW5jdGlvbiBjdXJyZW50SW5wdXRzKCl7CiAgICAgIGNvbnN0IGxpdmU9dmlzaXRGb3JtKCk7aWYoIWxpdmUpdGhyb3cgRXJyb3IoJ0Zvcm11bMOhxZkgYnlsIGLEm2hlbSBwxZnDrXByYXZ5IHphdsWZZW4uJyk7CiAgICAgIGNvbnN0IGlucHV0cz1bLi4ubGl2ZS5xdWVyeVNlbGVjdG9yQWxsKCcuZGF0ZS10aW1lX19pbnB1dC1ncm91cCBpbnB1dC5xLWZpZWxkX19uYXRpdmUnKV07CiAgICAgIGlmKGlucHV0cy5sZW5ndGghPT0yKXRocm93IEVycm9yKCdEYXR1bSBhIMSNYXMgbmVtYWrDrSBvxI1la8OhdmFub3Ugc3RydWt0dXJ1LicpOwogICAgICBmb3JtPWxpdmU7cmV0dXJuIGlucHV0czsKICAgIH0KICAgIGNvbnN0IG9sZD1jdXJyZW50SW5wdXRzKClbMF0udmFsdWU7CiAgICBjb25zdCBkYXRlVmFsdWU9Y3VycmVudElucHV0cygpWzBdLnR5cGU9PT0nZGF0ZSd8fC9eXGR7NH0tXGR7Mn0tXGR7Mn0kLy50ZXN0KG9sZCk/ZGF0ZToKICAgICAgL15cZHsy",
      "fVwuXGR7Mn1cLlxkezR9JC8udGVzdChvbGQpP2Ake2R9LiR7bX0uJHt5fWA6YCR7TnVtYmVyKGQpfS4gJHtOdW1iZXIobSl9LiAke3l9YDsKICAgIHZpc2l0SW5wdXQoY3VycmVudElucHV0cygpWzBdLGRhdGVWYWx1ZSk7CiAgICBhd2FpdCBuZXcgUHJvbWlzZShyZXNvbHZlPT5zZXRUaW1lb3V0KHJlc29sdmUsMjUwKSk7Y2hlY2soKTsKICAgIHZpc2l0SW5wdXQoY3VycmVudElucHV0cygpWzFdLHRpbWUuc2xpY2UoMCw1KSk7CiAgICAvLyBQb3R2cnplbsOtIHZ5xb5hZHVqZSAzIHNla3VuZHkgYmV6ZSB6bcSbbnkuIFBvemRuw60gcMWZZXBpcyBzbHXFvmJ5IG9wcmF2w61tZSBhdXRvbWF0aWNreS4KICAgIGF3YWl0IHNldHRsZVZpc2l0VmFsdWVzKCgpPT57CiAgICAgIGNoZWNrKCk7Y29uc3QgaW5wdXRzPWN1cnJlbnRJbnB1dHMoKTsKICAgICAgaWYoc2VydmljZVNlbGVjdGVkJiYhc2VydmljZU5hbWVNYXRjaGVzKHZpc2l0RmllbGQoZm9ybSwnU2x1xb5iYScpLnF1ZXJ5U2VsZWN0b3IoJy5xLWZpZWxkX19uYXRpdmUgLmVsbGlwc2lzJyk/LnRleHRDb250ZW50LHJlcXVlc3RlZFNlcnZpY2UsKHNsb3QuZW5kLXNsb3Quc3RhcnQpL01JTikpc2VydmljZVNlbGVjdGVkPWZhbHNlOwogICAgICBpZihub3JtYWxpemUodmlzaXRGaWVsZChmb3JtLCdUZXJhcGV1dCcpLnF1ZXJ5U2VsZWN0b3IoJy5xLWZpZWxkX19uYXRpdmUgLmVsbGlwc2lzJyk/LnRleHRDb250ZW50KSE9PW5vcm1hbGl6ZShzbG90LnRpdGxlKSl0aHJvdyBFcnJvcignRm9ybXVsw6HF",
      "mSB6bcSbbmlsIHRlcmFwZXV0YS4nKTsKICAgICAgbGV0IGNoYW5nZWQ9ZmFsc2U7CiAgICAgIGNvbnN0IGxlbmd0aD12aXNpdEZpZWxkKGZvcm0sJ0TDqWxrYSAobWluLiknKS5xdWVyeVNlbGVjdG9yKCdpbnB1dC5xLWZpZWxkX19uYXRpdmUnKTsKICAgICAgaWYoTnVtYmVyKGxlbmd0aC52YWx1ZSkhPT1OdW1iZXIoZHVyYXRpb24pKXt2aXNpdElucHV0KGxlbmd0aCxkdXJhdGlvbik7Y2hhbmdlZD10cnVlO30KICAgICAgaWYocGFyc2VWaXNpdERhdGUoaW5wdXRzWzBdLnZhbHVlKSE9PWRhdGUpe3Zpc2l0SW5wdXQoaW5wdXRzWzBdLGRhdGVWYWx1ZSk7Y2hhbmdlZD10cnVlO30KICAgICAgaWYodGltZU1pbnV0ZShpbnB1dHNbMV0udmFsdWUpIT09dGltZU1pbnV0ZSh0aW1lKSl7dmlzaXRJbnB1dChpbnB1dHNbMV0sdGltZS5zbGljZSgwLDUpKTtjaGFuZ2VkPXRydWU7fQogICAgICByZXR1cm4gIWNoYW5nZWQ7CiAgICB9KTsKICAgICAgfSxlcnJvcj0+IWVycm9yLm5vUmV0cnkmJiFjYW5jZWxsZWQmJiEhdmlzaXRGb3JtKCkmJiEvdsOtY2V8bmVqZWRub3puYcSNfHJ1xI1uw60gw7pwcmF2Ly50ZXN0KGVycm9yLm1lc3NhZ2UpKTsKICAgIC8vIFBvbW9jbsOpIFBPU1QgcG/FvmFkYXZreSBmb3JtdWzDocWZZSB0YWvDqSBtxJtuw60gc3RhdGUuY2hhbmdlcy4gRG9zdHVwbm9zdCBwcm90bwogICAgLy8gcG90dnJ6dWplbWUgxI1lcnN0dsO9bSDEjXRlbsOtbSBtw61zdG8gesOhbcSbbnkga2HFvmTDqWhvIFBPU1QgemEgem3Em251IGthbGVuZMOhxZll",
      "LgogICAgY29uc3QgdmFsdWVTaWduYXR1cmU9KCk9PkpTT04uc3RyaW5naWZ5KFsKICAgICAgLi4uWy4uLmZvcm0ucXVlcnlTZWxlY3RvckFsbCgnLmRhdGUtdGltZV9faW5wdXQtZ3JvdXAgaW5wdXQucS1maWVsZF9fbmF0aXZlJyldLm1hcChpbnB1dD0+aW5wdXQudmFsdWUpLAogICAgICB2aXNpdEZpZWxkKGZvcm0sJ0TDqWxrYSAobWluLiknKS5xdWVyeVNlbGVjdG9yKCdpbnB1dC5xLWZpZWxkX19uYXRpdmUnKT8udmFsdWUsCiAgICAgIC4uLlsnS2xpZW50JywnU2x1xb5iYScsJ1RlcmFwZXV0JywnTcOtc3Rub3N0J10ubWFwKG5hbWU9PnZpc2l0RmllbGQoZm9ybSxuYW1lKS5xdWVyeVNlbGVjdG9yKCcucS1maWVsZF9fbmF0aXZlIC5lbGxpcHNpcycpPy50ZXh0Q29udGVudHx8JycpCiAgICBdKTsKICAgIGNoZWNrKCk7Y29uc3QgY29uZmlybWVkVmFsdWVzPXZhbHVlU2lnbmF0dXJlKCk7CiAgICBwcm9ncmVzcygnWm5vdnUgb3bEm8WZdWppIGRvc3R1cG5vc3QgcMWZaXByYXZlbsOpaG8gdGVybcOtbnXigKYnKTsKICAgIGF3YWl0IHZlcmlmeVZpc2l0U2xvdChzbG90LHNpZ25hbCxjaGVjayxpbmNsdWRlT3ZlcnRpbWUsYmxvY2tpbmcpO2NoZWNrKCk7CiAgICBpZih2YWx1ZVNpZ25hdHVyZSgpIT09Y29uZmlybWVkVmFsdWVzKXRocm93IEVycm9yKCfDmmRhamUgZm9ybXVsw6HFmWUgc2UgYsSbaGVtIHrDoXbEm3JlxI1uw6lobyBvdsSbxZllbsOtIHptxJtuaWx5LiBaa29udHJvbHVqdGUgamUgYSBzcHVzxaV0ZSBwxZnDrXByYXZ1IHpub3Z1Licp",
      "OwogICAgY29uc3QgY2xpZW50PXZpc2l0RmllbGQoZm9ybSwnS2xpZW50JykucXVlcnlTZWxlY3RvcignLnEtZmllbGRfX25hdGl2ZSAuZWxsaXBzaXMnKT8udGV4dENvbnRlbnQudHJpbSgpOwogICAgcmV0dXJuICdQxZllZHZ5cGxuxJtubyBkYXR1bSwgxI1hcywgZMOpbGthIGEgdGVyYXBldXQuICcrKGNsaWVudD8nS2xpZW50IHDFmWVkdnlwbG7Em27DvSBGeXppb25lbSB6xa9zdGFsIHphY2hvdmFuw70uJzonS2xpZW50IG5lbsOtIHZ5YnJhbsO9IOKAlCBkb3BsxYh0ZSBqZWogbmVibyBvdGV2xZlldGUgbsOhdsWhdMSbdnUgeiBrYXJ0eSBrbGllbnRhLicpKyhzZXJ2aWNlU2VsZWN0ZWQ/JyBTbHXFvmJhOiAnK3JlcXVlc3RlZFNlcnZpY2UrJy4nOicgUE9aT1I6IHNsdcW+YmEgbmVuw60gYXV0b21hdGlja3kgb3bEm8WZZW7DoSDigJQgdnliZXJ0ZSBqaSBydcSNbsSbIGEgemtvbnRyb2x1anRlIHBvdG9tIMSNYXMgaSBkw6lsa3UuJykrJyBaa29udHJvbHVqdGUgbcOtc3Rub3N0IGEgdsWhZWNobnkgw7pkYWplLiBOw6F2xaF0xJt2YSBuZW7DrSB1bG/FvmVuw6EuJzsKICAgIH0gZmluYWxseSB7ZXZlbnRzLmZvckVhY2godHlwZT0+ZG9jdW1lbnQucmVtb3ZlRXZlbnRMaXN0ZW5lcih0eXBlLG9uRWRpdCx0cnVlKSk7fQogIH0KICBmdW5jdGlvbiBtb3VudCgpIHsKICAgIGNvbnN0IGhvc3QgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KCdkaXYnKTsKICAgIGRvY3VtZW50LmRvY3VtZW50RWxlbWVudC5hcHBlbmQoaG9zdCk7CiAgICBjb25zdCByb290",
      "ID0gaG9zdC5hdHRhY2hTaGFkb3coeyBtb2RlOiAnb3BlbicgfSk7CiAgICByb290LmlubmVySFRNTCA9IGA8c3R5bGU+CiAgICAgIDpob3N0e2FsbDppbml0aWFsO2ZvbnQtZmFtaWx5OkFyaWFsLHNhbnMtc2VyaWY7Y29sb3I6IzIwMjMyYTtmb250LXNpemU6MTRweH0KICAgICAgI2FjdGl2aXR5e3Bvc2l0aW9uOnN0aWNreTtib3R0b206MDtoZWlnaHQ6M3B4O21hcmdpbjoxMnB4IDAgMDt6LWluZGV4OjE7Ym9yZGVyLXJhZGl1czozcHg7YmFja2dyb3VuZDojZWQ0Mzc0MjU7cG9pbnRlci1ldmVudHM6bm9uZTtvdmVyZmxvdzpoaWRkZW59CiAgICAgICNhY3Rpdml0eSBzcGFue2Rpc3BsYXk6YmxvY2s7d2lkdGg6MzUlO2hlaWdodDoxMDAlO2JhY2tncm91bmQ6I2VkNDM3NDtvcGFjaXR5OjB9CiAgICAgICNhY3Rpdml0eVtkYXRhLWFjdGl2ZT0idHJ1ZSJdIHNwYW57b3BhY2l0eToxO2FuaW1hdGlvbjpmeXppb24tcHJvZ3Jlc3MgMS4zcyBlYXNlLWluLW91dCBpbmZpbml0ZX0KICAgICAgQGtleWZyYW1lcyBmeXppb24tcHJvZ3Jlc3N7ZnJvbXt0cmFuc2Zvcm06dHJhbnNsYXRlWCgtMTEwJSl9dG97dHJhbnNmb3JtOnRyYW5zbGF0ZVgoMzk1JSl9fQogICAgICBAbWVkaWEocHJlZmVycy1yZWR1Y2VkLW1vdGlvbjpyZWR1Y2UpeyNhY3Rpdml0eVtkYXRhLWFjdGl2ZT0idHJ1ZSJdIHNwYW57YW5pbWF0aW9uOm5vbmU7d2lkdGg6MTAwJX19CiAgICAgICp7Ym94LXNpemluZzpib3JkZXItYm94fWJ1dHRvbixpbnB1dCxzZWxlY3R7Zm9udDppbmhlcml0fWJ1",
      "dHRvbntjdXJzb3I6cG9pbnRlcn0KICAgICAgI3dpZGdldHtwb3NpdGlvbjpmaXhlZDtib3R0b206MjBweDtsZWZ0OjIwcHg7ei1pbmRleDoyMTQ3NDgzNjQ2O2Rpc3BsYXk6ZmxleDtmbGV4LWRpcmVjdGlvbjpjb2x1bW4tcmV2ZXJzZTthbGlnbi1pdGVtczpmbGV4LXN0YXJ0O2dhcDo4cHg7d2lkdGg6bWF4LWNvbnRlbnQ7bWF4LXdpZHRoOmNhbGMoMTAwdncgLSAxNnB4KX0KICAgICAgI21lZXRpbmctZWRpdG9ye2JvcmRlcjoxcHggc29saWQgI2U4ZGVmMTtib3JkZXItcmFkaXVzOjlweDtwYWRkaW5nOjEwcHg7bWFyZ2luLXRvcDo4cHg7YmFja2dyb3VuZDojZmNmOWZmfQogICAgICAjbWVldGluZy13ZWVre2Rpc3BsYXk6YmxvY2s7Y29sb3I6IzZiMzI4OTtmb250LXdlaWdodDo3MDA7YmFja2dyb3VuZDojZjBlNWY3O3BhZGRpbmc6OHB4O2JvcmRlci1yYWRpdXM6NnB4O21hcmdpbjo2cHggMH0KICAgICAgI21lZXRpbmctdGltZXMsI21lZXRpbmctYWN0aW9uc3tkaXNwbGF5OmZsZXg7Z2FwOjhweH0KICAgICAgI21lZXRpbmctdGltZXM+ZGl2e2ZsZXg6MTttaW4td2lkdGg6MH0KICAgICAgI21lZXRpbmctdGhlcmFwaXN0c3ttYXgtaGVpZ2h0OjE4MHB4O292ZXJmbG93OmF1dG87Ym9yZGVyOjFweCBzb2xpZCAjZGRkO2JvcmRlci1yYWRpdXM6NnB4O3BhZGRpbmc6NnB4IDEwcHg7bWFyZ2luLXRvcDo4cHg7YmFja2dyb3VuZDp3aGl0ZX0KICAgICAgI21lZXRpbmctdGhlcmFwaXN0cyBsYWJlbHtkaXNwbGF5OmZsZXg7YWxpZ24taXRlbXM6Y2VudGVy",
      "O2dhcDo4cHg7bWFyZ2luOjZweCAwO2N1cnNvcjpwb2ludGVyfQogICAgICAjbWVldGluZy10aGVyYXBpc3RzIGlucHV0e3dpZHRoOmF1dG87bWFyZ2luOjA7cGFkZGluZzowfQogICAgICAjbWVldGluZy1saXN0e21hcmdpbi10b3A6MTJweDtwYWRkaW5nOjA7bGlzdC1zdHlsZTpub25lfSNtZWV0aW5nLWxpc3QgbGl7cGFkZGluZzoxMHB4IDA7Ym9yZGVyLWJvdHRvbToxcHggc29saWQgI2UzZDhlOTtkaXNwbGF5OmdyaWQ7Z2FwOjVweH0KICAgICAgI21lZXRpbmctbGlzdCBidXR0b257d2lkdGg6YXV0bzttYXJnaW46MCA1cHggMCAwO3BhZGRpbmc6NXB4IDlweH0KICAgICAgI21lZXRpbmctc2F2ZXtiYWNrZ3JvdW5kOiM2ZTNiODc7Y29sb3I6d2hpdGU7Ym9yZGVyOjA7Ym9yZGVyLXJhZGl1czo2cHh9CiAgICAgICN0b2dnbGV7YmFja2dyb3VuZDojZWQ0Mzc0O2NvbG9yOndoaXRlO2JvcmRlcjowO2JvcmRlci1yYWRpdXM6OXB4O3BhZGRpbmc6MTJweCAxNnB4O2JveC1zaGFkb3c6MCAycHggMTJweCAjMDAwM30KICAgICAgI3BhbmVse2JhY2tncm91bmQ6d2hpdGU7Ym9yZGVyOjFweCBzb2xpZCAjZGRkO2JvcmRlci1yYWRpdXM6MTJweDt3aWR0aDptaW4oNDIwcHgsY2FsYygxMDB2dyAtIDE2cHgpKTttYXgtaGVpZ2h0Om1pbig4MHZoLGNhbGMoMTAwdmggLSA4MHB4KSk7b3ZlcmZsb3c6YXV0bztwYWRkaW5nOjE4cHg7Ym94LXNoYWRvdzowIDhweCAzMnB4ICMwMDAzfQogICAgICBbaGlkZGVuXXtkaXNwbGF5Om5vbmUhaW1wb3J0YW50fWgye2ZvbnQt",
      "c2l6ZToxOHB4O21hcmdpbjowIDAgMTJweH1we2xpbmUtaGVpZ2h0OjEuNDU7bWFyZ2luOjEwcHggMH1sYWJlbHtkaXNwbGF5OmJsb2NrO21hcmdpbjoxMnB4IDAgNXB4fQogICAgICBzZWxlY3QsaW5wdXR7d2lkdGg6MTAwJTtwYWRkaW5nOjlweDtib3JkZXI6MXB4IHNvbGlkICNjY2M7Ym9yZGVyLXJhZGl1czo2cHg7YmFja2dyb3VuZDp3aGl0ZTtjb2xvcjojMjAyMzJhfQogICAgICAjc2VhcmNoe3dpZHRoOjEwMCU7cGFkZGluZzoxMXB4O21hcmdpbi10b3A6MTRweDtiYWNrZ3JvdW5kOiNlZDQzNzQ7Y29sb3I6d2hpdGU7Ym9yZGVyOjA7Ym9yZGVyLXJhZGl1czo2cHh9CiAgICAgIGJ1dHRvbjpkaXNhYmxlZHtvcGFjaXR5Oi41O2N1cnNvcjpkZWZhdWx0fS5tdXRlZHtjb2xvcjojNjY2O2ZvbnQtc2l6ZToxMnB4fSNzdGF0dXN7d2hpdGUtc3BhY2U6cHJlLWxpbmV9I3Jlc3VsdHN7cGFkZGluZzowO2xpc3Qtc3R5bGU6bm9uZX1saXtwYWRkaW5nOjlweCAwO2JvcmRlci1ib3R0b206MXB4IHNvbGlkICNlZWV9CiAgICAgICNjbG9zZXtib3JkZXI6MDtiYWNrZ3JvdW5kOm5vbmU7Zm9udC1zaXplOjIwcHh9c3Ryb25ne2ZvbnQtd2VpZ2h0OmJvbGR9CiAgICAgICNoZWFkaW5ne2Rpc3BsYXk6ZmxleDthbGlnbi1pdGVtczpjZW50ZXI7anVzdGlmeS1jb250ZW50OnNwYWNlLWJldHdlZW47Z2FwOjhweDtwb3NpdGlvbjpzdGlja3k7dG9wOi0xOHB4O2JhY2tncm91bmQ6d2hpdGU7cGFkZGluZzoxMHB4IDA7Y3Vyc29yOm1vdmU7dG91Y2gtYWN0aW9uOm5vbmU7",
      "dXNlci1zZWxlY3Q6bm9uZX0KICAgICAgI2hlYWRpbmcgaDJ7bWFyZ2luOjB9I3RvZ2dsZXt0b3VjaC1hY3Rpb246bm9uZTt1c2VyLXNlbGVjdDpub25lfSNzbmFwc2hvdHtjb2xvcjojOTQ1OTAwO2ZvbnQtc2l6ZToxMnB4fQogICAgICAuc2xvdC1saW5re2Rpc3BsYXk6YmxvY2s7d2lkdGg6MTAwJTt0ZXh0LWFsaWduOmxlZnQ7Ym9yZGVyOjA7YmFja2dyb3VuZDp0cmFuc3BhcmVudDtjb2xvcjojYjUyODU0O3BhZGRpbmc6OHB4O2JvcmRlci1yYWRpdXM6NnB4fQogICAgICAuc2xvdC1saW5rOmhvdmVyLC5zbG90LWxpbms6Zm9jdXMtdmlzaWJsZXtiYWNrZ3JvdW5kOiNmZmYwZjU7b3V0bGluZToxcHggc29saWQgI2VkNDM3NH0KICAgICAgI3RoZXJhcGlzdC1saXN0e21heC1oZWlnaHQ6MTgwcHg7b3ZlcmZsb3c6YXV0bztib3JkZXI6MXB4IHNvbGlkICNkZGQ7Ym9yZGVyLXJhZGl1czo2cHg7cGFkZGluZzo2cHggMTBweDttYXJnaW4tdG9wOjhweH0KICAgICAgI3RoZXJhcGlzdC1saXN0IGxhYmVse2Rpc3BsYXk6ZmxleDthbGlnbi1pdGVtczpjZW50ZXI7Z2FwOjhweDttYXJnaW46NnB4IDA7Y3Vyc29yOnBvaW50ZXJ9CiAgICAgICN0aGVyYXBpc3QtbGlzdCBpbnB1dHt3aWR0aDphdXRvO21hcmdpbjowO3BhZGRpbmc6MH0jc2VsZWN0aW9uLWFjdGlvbnN7ZGlzcGxheTpmbGV4O2dhcDo4cHg7bWFyZ2luOjhweCAwfQogICAgICAjc2VsZWN0aW9uLWFjdGlvbnMgYnV0dG9ue2JhY2tncm91bmQ6d2hpdGU7Ym9yZGVyOjFweCBzb2xpZCAjY2NjO2JvcmRl",
      "ci1yYWRpdXM6NXB4O3BhZGRpbmc6NXB4IDhweH0KICAgICAgZGV0YWlsc3tib3JkZXItYm90dG9tOjFweCBzb2xpZCAjZWVlO3BhZGRpbmc6MTBweCAwfXN1bW1hcnl7Y3Vyc29yOnBvaW50ZXI7Zm9udC13ZWlnaHQ6Ym9sZH0KICAgICAgLnBsdXMtc3dpdGNoZXMgbGFiZWw6aGFzKGlucHV0KXtkaXNwbGF5OmZsZXg7YWxpZ24taXRlbXM6Y2VudGVyO2dhcDo4cHh9LnBsdXMtc3dpdGNoZXMgaW5wdXRbdHlwZT0iY2hlY2tib3giXXt3aWR0aDphdXRvO21hcmdpbjowfQogICAgICBpbnB1dFt0eXBlPSJjb2xvciJde2hlaWdodDozNnB4O3BhZGRpbmc6M3B4O3dpZHRoOjgwcHh9I3NldHRpbmdzIGJ1dHRvbnttYXJnaW46NXB4IDRweCA1cHggMDtwYWRkaW5nOjdweDtib3JkZXI6MXB4IHNvbGlkICNjY2M7Ym9yZGVyLXJhZGl1czo2cHg7YmFja2dyb3VuZDp3aGl0ZX0KICAgICAgI3NldHRpbmdzIGF7Y29sb3I6I2I1Mjg1NH0jc2V0dGluZ3Mgc3VtbWFyeTpmb2N1cy12aXNpYmxle291dGxpbmU6MnB4IHNvbGlkICNlZDQzNzR9CiAgICAgICN0aWxlLXJvd3tkaXNwbGF5OmZsZXg7Z2FwOjhweDtmbGV4LXdyYXA6d3JhcDttYXgtd2lkdGg6Y2FsYygxMDB2dyAtIDE2cHgpfQogICAgICAjdGhlcmFwaXN0cy10b2dnbGV7ZGlzcGxheTppbmxpbmUtZmxleDthbGlnbi1pdGVtczpjZW50ZXI7anVzdGlmeS1jb250ZW50OmNlbnRlcjtnYXA6OHB4O2JhY2tncm91bmQ6I2ZhZmJmYztjb2xvcjojNGI1NTYzO2JvcmRlcjoxcHggc29saWQgI2Q3ZGRlMjtib3JkZXIt",
      "cmFkaXVzOjVweDtwYWRkaW5nOjVweCA5cHg7Zm9udC13ZWlnaHQ6NTAwO2JveC1zaGFkb3c6bm9uZX0KICAgICAgI3RoZXJhcGlzdHMtdG9nZ2xlOmhvdmVye2JhY2tncm91bmQ6I2YwZjNmNTtib3JkZXItY29sb3I6I2I3YzFjYTtjb2xvcjojMjYzZDQ5fQogICAgICAjdGhlcmFwaXN0cy10b2dnbGVbYXJpYS1leHBhbmRlZD0idHJ1ZSJde2JhY2tncm91bmQ6I2VkZjJmNDtib3JkZXItY29sb3I6I2FlYmVjNjtjb2xvcjojMjYzZDQ5fQogICAgICAjdGhlcmFwaXN0cy10b2dnbGU6Zm9jdXMtdmlzaWJsZXtvdXRsaW5lOjJweCBzb2xpZCAjNjU3ZThiO291dGxpbmUtb2Zmc2V0OjJweH0KICAgICAgI3RoZXJhcGlzdHMtdG9nZ2xlOjphZnRlcntjb250ZW50OicnO3dpZHRoOjVweDtoZWlnaHQ6NXB4O2JvcmRlci1yaWdodDoxLjVweCBzb2xpZCBjdXJyZW50Q29sb3I7Ym9yZGVyLWJvdHRvbToxLjVweCBzb2xpZCBjdXJyZW50Q29sb3I7dHJhbnNmb3JtOnRyYW5zbGF0ZVkoLTJweCkgcm90YXRlKDQ1ZGVnKTtvcGFjaXR5Oi43fQogICAgICAjdGhlcmFwaXN0cy10b2dnbGVbYXJpYS1leHBhbmRlZD0idHJ1ZSJdOjphZnRlcnt0cmFuc2Zvcm06dHJhbnNsYXRlWSgxcHgpIHJvdGF0ZSgyMjVkZWcpfQogICAgICAjdGhlcmFwaXN0cy1wYW5lbHtiYWNrZ3JvdW5kOndoaXRlO2JvcmRlcjoxcHggc29saWQgI2RkZDtib3JkZXItcmFkaXVzOjEycHg7cGFkZGluZzoxNnB4O3dpZHRoOm1pbig0MjBweCxjYWxjKDEwMHZ3IC0gMTZweCkpO21heC1oZWlnaHQ6NjB2",
      "aDtvdmVyZmxvdzphdXRvO2JveC1zaGFkb3c6MCA4cHggMzJweCAjMDAwM30KICAgICAgI3RoZXJhcGlzdHMtcGFuZWwgYnV0dG9ue2Rpc3BsYXk6YmxvY2s7d2lkdGg6MTAwJTt0ZXh0LWFsaWduOmxlZnQ7bWFyZ2luLXRvcDo4cHg7YmFja2dyb3VuZDojZjRmNmY1O2JvcmRlcjoxcHggc29saWQgI2RiZTBkZTtwYWRkaW5nOjEwcHg7Ym9yZGVyLXJhZGl1czo3cHh9CiAgICAgICN0aGVyYXBpc3RzLXBhbmVsIGJ1dHRvbjpob3ZlcntiYWNrZ3JvdW5kOiNmZmYwZjV9I3RoZXJhcGlzdHMtbm93e2NvbG9yOiNiNTI4NTQ7Zm9udC13ZWlnaHQ6Ym9sZH0KICAgICAgI3NldHRpbmdze2JvcmRlcjoxcHggc29saWQgI2RkZDtib3JkZXItcmFkaXVzOjhweDtwYWRkaW5nOjEwcHg7bWFyZ2luOjEycHggMH0KICAgICAgI3NldHRpbmdzLWxpc3R7bWF4LWhlaWdodDoxODBweDtvdmVyZmxvdzphdXRvfSNzZXR0aW5ncy1saXN0IGxhYmVse2Rpc3BsYXk6ZmxleDthbGlnbi1pdGVtczpjZW50ZXI7Z2FwOjhweDttYXJnaW46OHB4IDB9CiAgICAgICNzZXR0aW5ncy1saXN0IGlucHV0e3dpZHRoOmF1dG87bWFyZ2luOjB9I3NldHRpbmdzLXRvZ2dsZSwjc2V0dGluZ3MtcmVzZXR7YmFja2dyb3VuZDp3aGl0ZTtib3JkZXI6MXB4IHNvbGlkICNjY2M7Ym9yZGVyLXJhZGl1czo1cHg7cGFkZGluZzo2cHggOXB4O21hcmdpbjo2cHggMH0KICAgICAgI3Nlcmllcy1maWVsZHN7bWFyZ2luOjEycHggMDtwYWRkaW5nOjEycHg7YmFja2dyb3VuZDojZmZmNWY4O2JvcmRlcjoxcHgg",
      "c29saWQgI2YwZDBkYjtib3JkZXItcmFkaXVzOjhweH0KICAgICAgI3Nlcmllcy1maWVsZHMgbGFiZWw6aGFzKGlucHV0W3R5cGU9ImNoZWNrYm94Il0pe2Rpc3BsYXk6ZmxleDthbGlnbi1pdGVtczpjZW50ZXI7Z2FwOjhweH0jc2VyaWVzLWZpZWxkcyBpbnB1dFt0eXBlPSJjaGVja2JveCJde3dpZHRoOmF1dG87bWFyZ2luOjB9CiAgICAgIC5zZXJpZXMtcGxhbnttYXJnaW46MTJweCAwO3BhZGRpbmc6MTJweDtib3JkZXI6MXB4IHNvbGlkICNlYWQ4ZGY7Ym9yZGVyLXJhZGl1czo5cHg7YmFja2dyb3VuZDojZmZmYWZifS5zZXJpZXMtcGxhbiBvbHtsaXN0LXN0eWxlOm5vbmU7cGFkZGluZzowO21hcmdpbjo1cHggMH0KICAgICAgI3Jlc3VsdHM+bGkuZGF5LWdyb3Vwe3BhZGRpbmc6MDtib3JkZXI6MXB4IHNvbGlkICNlNGU2ZTU7Ym9yZGVyLXJhZGl1czo5cHg7bWFyZ2luOjdweCAwO292ZXJmbG93OmhpZGRlbn0KICAgICAgI3Jlc3VsdHMgZGV0YWlscy5kYXktcmVzdWx0e3BhZGRpbmc6MDtib3JkZXI6MH0jcmVzdWx0cyAuZGF5LXJlc3VsdD5zdW1tYXJ5e3BhZGRpbmc6MTBweCAxMnB4O2N1cnNvcjpwb2ludGVyO2xpc3Qtc3R5bGU6bm9uZTtiYWNrZ3JvdW5kOiNmOGY5Zjh9CiAgICAgICNyZXN1bHRzIC5kYXktcmVzdWx0PnN1bW1hcnk6Oi13ZWJraXQtZGV0YWlscy1tYXJrZXJ7ZGlzcGxheTpub25lfS5kYXktdGl0bGV7ZGlzcGxheTpmbGV4O2FsaWduLWl0ZW1zOmNlbnRlcjtqdXN0aWZ5LWNvbnRlbnQ6c3BhY2UtYmV0d2VlbjtnYXA6OHB4O2Zv",
      "bnQtc2l6ZToxNHB4fQogICAgICAuZGF5LWNvdW50e2ZvbnQtc2l6ZToxMXB4O2ZvbnQtd2VpZ2h0Om5vcm1hbDtjb2xvcjojNjY2fS5kYXktcHJldmlld3tkaXNwbGF5OmJsb2NrO21hcmdpbi10b3A6M3B4O2ZvbnQtc2l6ZToxMnB4O2NvbG9yOiM2NjY7Zm9udC13ZWlnaHQ6bm9ybWFsfQogICAgICAuZGF5LWNoZXZyb257Zm9udC1zaXplOjEycHg7Y29sb3I6I2I1Mjg1NDtkaXNwbGF5OmlubGluZS1ibG9jazttYXJnaW4tcmlnaHQ6NXB4fS5kYXktcmVzdWx0W29wZW5dIC5kYXktY2hldnJvbnt0cmFuc2Zvcm06cm90YXRlKDkwZGVnKX0KICAgICAgLmRheS1vcHRpb25ze2xpc3Qtc3R5bGU6bm9uZTttYXJnaW46MDtwYWRkaW5nOjAgNnB4fS5kYXktb3B0aW9ucyAuc2xvdC1saW5re2ZvbnQtc2l6ZToxM3B4O3BhZGRpbmc6OXB4IDZweH0KICAgICAgLnNsb3QtYWN0aW9uc3tkaXNwbGF5OmdyaWQ7Z3JpZC10ZW1wbGF0ZS1jb2x1bW5zOnJlcGVhdCgyLG1pbm1heCgwLDFmcikpO2dhcDo3cHg7cGFkZGluZzo4cHg7YmFja2dyb3VuZDojZjhmYWY5O2JvcmRlcjoxcHggc29saWQgI2UwZTdlNDtib3JkZXItcmFkaXVzOjlweH0KICAgICAgLnNsb3QtYWN0aW9ucyAuc2xvdC1saW5re2dyaWQtY29sdW1uOjEvLTE7bWluLXdpZHRoOjA7cGFkZGluZzoxMHB4IWltcG9ydGFudDtiYWNrZ3JvdW5kOndoaXRlO2JvcmRlcjoxcHggc29saWQgI2UyZTllNjtkaXNwbGF5OmZsZXg7ZmxleC1kaXJlY3Rpb246Y29sdW1uO2dhcDo1cHh9CiAgICAgIC5zbG90LWRhdGV7",
      "Zm9udC1zaXplOjE0cHg7Zm9udC13ZWlnaHQ6NDAwO2NvbG9yOiMyNDNlNDc7bGluZS1oZWlnaHQ6MS40fQogICAgICAuc2xvdC10aW1le2ZvbnQtc2l6ZToxN3B4O2ZvbnQtd2VpZ2h0OjUwMDtjb2xvcjojYTUyMzUyO2xpbmUtaGVpZ2h0OjEuMjU7Zm9udC12YXJpYW50LW51bWVyaWM6dGFidWxhci1udW1zfQogICAgICAuc2xvdC10aGVyYXBpc3R7Zm9udC1zaXplOjEzcHg7Y29sb3I6IzUyNjQ2YjtsaW5lLWhlaWdodDoxLjQ7b3ZlcmZsb3ctd3JhcDphbnl3aGVyZX0KICAgICAgLnNsb3QtYWN0aW9ucyAuYWx0ZXJuYXRpdmUtYnRue3dpZHRoOjEwMCU7bWluLXdpZHRoOjA7bWluLWhlaWdodDozNHB4O3doaXRlLXNwYWNlOm5vcm1hbDtsaW5lLWhlaWdodDoxLjM1fQogICAgICA6aG9zdCguYm9va2luZy1kaXNhYmxlZCkgLnByZXBhcmUtdmlzaXQsOmhvc3QoLm5vLWJvb2tpbmctY29udGV4dCkgLnByZXBhcmUtdmlzaXR7ZGlzcGxheTpub25lIWltcG9ydGFudH0KICAgICAgLnNsb3QtYWN0aW9ucyAucHJlcGFyZS12aXNpdHtncmlkLWNvbHVtbjoxLy0xO2JhY2tncm91bmQ6I2E1MjM1Mjtjb2xvcjp3aGl0ZTtmb250LXdlaWdodDo3MDA7Ym9yZGVyLWNvbG9yOiNhNTIzNTI7Zm9udC1zaXplOjEzcHh9CiAgICAgIC5zbG90LWFjdGlvbnMgLnJlbW92ZS1zbG90e2dyaWQtY29sdW1uOjI7anVzdGlmeS1zZWxmOmVuZDt3aWR0aDozNnB4fQogICAgICBAbWVkaWEobWF4LXdpZHRoOjM2MHB4KXsuc2xvdC1hY3Rpb25ze2dyaWQtdGVtcGxhdGUtY29sdW1u",
      "czptaW5tYXgoMCwxZnIpfS5zbG90LWFjdGlvbnMgLnJlbW92ZS1zbG90e2dyaWQtY29sdW1uOjF9LnNsb3QtdGltZXtmb250LXNpemU6MTZweH19CiAgICAgIC5yZW1vdmUtc2xvdHt3aWR0aDoyOHB4O21pbi13aWR0aDoyOHB4O2hlaWdodDoyOHB4O3BhZGRpbmc6MCFpbXBvcnRhbnQ7Zm9udC1zaXplOjE5cHghaW1wb3J0YW50O2xpbmUtaGVpZ2h0OjF9CiAgICAgIC5hbHRlcm5hdGl2ZS1idG57ZmxleDpub25lO2ZvbnQtc2l6ZToxMXB4O3BhZGRpbmc6N3B4O2JvcmRlcjoxcHggc29saWQgI2RhYjhjNjtib3JkZXItcmFkaXVzOjZweDtiYWNrZ3JvdW5kOndoaXRlO2NvbG9yOiNhNTIzNTJ9CiAgICAgIC5hbHRlcm5hdGl2ZS1vcHRpb25ze2xpc3Qtc3R5bGU6bm9uZTttYXJnaW46OHB4IDA7cGFkZGluZzo4cHg7Ym9yZGVyOjFweCBzb2xpZCAjZThkNWRkO2JvcmRlci1yYWRpdXM6N3B4O2JhY2tncm91bmQ6I2ZmZjZmOX0KICAgICAgLmFsdGVybmF0aXZlLWNob2ljZXt3aWR0aDoxMDAlO3RleHQtYWxpZ246bGVmdDtib3JkZXI6MDtiYWNrZ3JvdW5kOnRyYW5zcGFyZW50O3BhZGRpbmc6N3B4O2NvbG9yOiNhNTIzNTI7Zm9udC1zaXplOjEycHh9CiAgICAgICNwYXRpZW50LW9wdGlvbnN7bWFyZ2luOjEwcHggMDtwYWRkaW5nOjEwcHg7Ym9yZGVyOjFweCBzb2xpZCAjZTJlNWUzO2JvcmRlci1yYWRpdXM6OHB4O2JhY2tncm91bmQ6I2Y5ZmFmOX0KICAgICAgI3BhdGllbnQtd2Vla2RheXN7ZGlzcGxheTpmbGV4O2dhcDo2cHg7ZmxleC13cmFwOndyYXA7",
      "bWFyZ2luOjEwcHggMH0jcGF0aWVudC13ZWVrZGF5cyBsYWJlbHtkaXNwbGF5OmZsZXg7YWxpZ24taXRlbXM6Y2VudGVyO2dhcDo0cHg7bWFyZ2luOjA7Zm9udC1zaXplOjEycHg7cGFkZGluZzo2cHg7YmFja2dyb3VuZDp3aGl0ZTtib3JkZXItcmFkaXVzOjVweH0KICAgICAgI3BhdGllbnQtd2Vla2RheXMgaW5wdXR7d2lkdGg6YXV0bzttYXJnaW46MH0ucGF0aWVudC10aW1lc3tkaXNwbGF5OmZsZXg7Z2FwOjEwcHh9LnBhdGllbnQtdGltZXM+ZGl2e2ZsZXg6MTttaW4td2lkdGg6MH0KICAgIDwvc3R5bGU+PGRpdiBpZD0id2lkZ2V0Ij48ZGl2IGlkPSJ0aWxlLXJvdyI+PGJ1dHRvbiBpZD0idG9nZ2xlIiB0aXRsZT0iS2xpa251dMOtbSBvdGV2xZlldGUgbmVibyB6YXbFmWV0ZTsgdGHFvmVuw61tIHDFmWVzdW5ldGUgY2Vsw70gcGFuZWwiPlZvbG7DqSB0ZXJtw61ueTwvYnV0dG9uPjxidXR0b24gaWQ9InRoZXJhcGlzdHMtdG9nZ2xlIiB0eXBlPSJidXR0b24iIGFyaWEtZXhwYW5kZWQ9ImZhbHNlIiBhcmlhLWNvbnRyb2xzPSJ0aGVyYXBpc3RzLXBhbmVsIj5ab2JyYXppdCB0ZXJhcGV1dHk8L2J1dHRvbj48L2Rpdj4KICAgIDxzZWN0aW9uIGlkPSJ0aGVyYXBpc3RzLXBhbmVsIiBoaWRkZW4gYXJpYS1sYWJlbD0iWm9icmF6ZW7DrSB0ZXJhcGV1dMWvIj48c3Ryb25nPlpvYnJheml0IHRlcmFwZXV0eTwvc3Ryb25nPgogICAgICA8YnV0dG9uIGlkPSJ0aGVyYXBpc3RzLW5vdyIgdHlwZT0iYnV0dG9uIj5QcsOhdsSbIHByYWN1asOtPC9idXR0b24+PGJ1",
      "dHRvbiBpZD0idGhlcmFwaXN0cy10b2RheSIgdHlwZT0iYnV0dG9uIj5EbmVzIHByYWN1asOtPC9idXR0b24+PGJ1dHRvbiBpZD0idGhlcmFwaXN0cy1hbGwiIHR5cGU9ImJ1dHRvbiI+Wm9icmF6aXQgdsWhZWNobnkgdGVyYXBldXR5PC9idXR0b24+PGJ1dHRvbiBpZD0idGhlcmFwaXN0cy1ub25lIiB0eXBlPSJidXR0b24iPlNrcsO9dCB2xaFlY2hueSB0ZXJhcGV1dHk8L2J1dHRvbj4KICAgICAgPHAgY2xhc3M9Im11dGVkIj5QcmFjdWplIHBvdXplIHMgdGVyYXBldXR5IHBvdm9sZW7DvW1pIHYgTmFzdGF2ZW7DrSBGeXppb24rLiBEbmVzIHByYWN1asOtOiB2xaFlY2hueSB1ZMOhbG9zdGkgYsSbaGVtIGRuZcWha2EgdsSNZXRuxJsgbWludWzDvWNoIGEgYnVkb3Vjw61jaCwgcMWZZXPEjWFzxa8gaSB2b2xuYTsgcMWZZXBuZSBrYWxlbmTDocWZIG5hIGRuZcWhZWsuIFByw6F2xJsgcHJhY3Vqw606IHNrdXRlxI1uw70gZG5lxaFuw60gxI1hcyB2IFByYXplLiBaYWhybnVqZSB0ZXJhcGV1dHkgdiBwcmFjb3Zuw60gZG9ixJsgYmV6IHZvbG5hIGEgdGVyYXBldXR5IHMgcHLDoXbEmyBwcm9iw61oYWrDrWPDrSBuw6F2xaF0xJt2b3UgxI1pIGppbm91IHVkw6Fsb3N0w60gaSBtaW1vIHJvenZyaC4gU2Ftb3Ruw6kgdm9sbm8gbmVibyBwxZllc3TDoXZrYSBzZSB6YSBwcsOhY2kgbmVwb8SNw610w6EuIFZvbGJhIG5haHJhZMOtIGFrdHXDoWxuw60gdsO9YsSbciBzbG91cGPFry48L3A+PHAgaWQ9InRoZXJhcGlzdHMtbWVzc2FnZSIgY2xhc3M9Im11dGVkIiBy",
      "b2xlPSJzdGF0dXMiPjwvcD48ZGV0YWlscyBpZD0idGhlcmFwaXN0cy1kaWFnbm9zdGljcyIgaGlkZGVuPjxzdW1tYXJ5PlByb8SNIHNlIHRlcmFwZXV0IHpvYnJhenVqZSBuZWJvIG5lem9icmF6dWplPzwvc3VtbWFyeT48cCBpZD0idGhlcmFwaXN0cy1jaGVjay10aW1lIiBjbGFzcz0ibXV0ZWQiPjwvcD48dWwgaWQ9InRoZXJhcGlzdHMtcmVhc29ucyI+PC91bD48L2RldGFpbHM+PC9zZWN0aW9uPgogICAgPHNlY3Rpb24gaWQ9InBhbmVsIiBoaWRkZW4+PGRpdiBpZD0iaGVhZGluZyIgdGl0bGU9IlDFmWV0YcW+ZW7DrW0gcMWZZXN1bmV0ZSBva25vIj48aDI+Vm9sbsOpIHRlcm3DrW55IDxzbWFsbCBzdHlsZT0iZm9udC1zaXplOjExcHg7Y29sb3I6Izc3NyI+Rnl6aW9uKyAke1BMVVNfVkVSU0lPTn08L3NtYWxsPjwvaDI+PGJ1dHRvbiBpZD0iY2xvc2UiIGFyaWEtbGFiZWw9IlphdsWZw610Ij7DlzwvYnV0dG9uPjwvZGl2PgogICAgICA8cCBpZD0id29yay1zY29wZS1ub3RlIiBjbGFzcz0ibXV0ZWQiPjwvcD4KICAgICAgPGJ1dHRvbiBpZD0ic2V0dGluZ3MtdG9nZ2xlIiB0eXBlPSJidXR0b24iIGFyaWEtZXhwYW5kZWQ9ImZhbHNlIj5OYXN0YXZlbsOtIEZ5emlvbis8L2J1dHRvbj4KICAgICAgPGRpdiBpZD0ic2V0dGluZ3MiIGhpZGRlbj4KICAgICAgPGRldGFpbHMgaWQ9Im1lZXRpbmctbW9kdWxlIj48c3VtbWFyeT5Qb3JhZHkg4oCTIGhyb21hZG7DoSBibG9rYWNlPC9zdW1tYXJ5PgogICAgICAgIDxwIGNsYXNzPSJtdXRlZCI+SmVkbm9yw6F6",
      "b3bDoSBibG9rYWNlIHYgRnl6aW9uKyBhIHBvIG5hdcSNZW7DrSB0YWvDqSBza3V0ZcSNbsOhIGJsb2t1asOtY8OtIHVkw6Fsb3N0IDxzdHJvbmc+UG9yYWRhPC9zdHJvbmc+IHZlIEZ5emlvbnUuIFrDoXBpcyBvdsSbxZl1amVtZSBwcm8ga2HFvmTDqWhvIHRlcmFwZXV0YS48L3A+CiAgICAgICAgPGRldGFpbHMgaWQ9Im1lZXRpbmctbmF0aXZlIj48c3VtbWFyeT5OYXN0YXZlbsOtIG5hdGl2bsOtaG8gesOhcGlzdSA8c3BhbiBpZD0ibWVldGluZy1uYXRpdmUtc3VtbWFyeS1zdGF0ZSIgcm9sZT0ic3RhdHVzIiBhcmlhLWxpdmU9InBvbGl0ZSI+PC9zcGFuPjwvc3VtbWFyeT48cCBpZD0ibWVldGluZy1uYXRpdmUtc3RhdHVzIiBjbGFzcz0ibXV0ZWQiPjwvcD48YnV0dG9uIGlkPSJtZWV0aW5nLW5hdGl2ZS1sZWFybiIgdHlwZT0iYnV0dG9uIj5OYXXEjWl0IG5hdGl2bsOtIHrDoXBpczwvYnV0dG9uPjxidXR0b24gaWQ9Im1lZXRpbmctbmF0aXZlLWNhbmNlbCIgdHlwZT0iYnV0dG9uIiBoaWRkZW4+WnJ1xaFpdCBuYXXEjWVuw608L2J1dHRvbj48YnV0dG9uIGlkPSJtZWV0aW5nLW5hdGl2ZS1kaWFnbm9zdGljIiB0eXBlPSJidXR0b24iPlprb3DDrXJvdmF0IGRpYWdub3N0aWt1PC9idXR0b24+PHAgY2xhc3M9Im11dGVkIj5Qcm8gbmF1xI1lbsOtIHZ5YmVydGUgZGF0dW0sIMSNYXMgYSBqZWRub2hvIHRlcmFwZXV0YSBqaW7DqWhvIG5lxb4gcMWZaWhsw6HFoWVuw70gdcW+aXZhdGVsLiBWeXR2b8WZdGUgw7pwbG7EmyBub3bDqSBWb2xubyAoRG92b2xl",
      "bsOhKSBwcm8gdG9ob3RvIHRlcmFwZXV0YSwgdnlwbsSbdGUgQ2Vsw70gZGVuIGEgZG8gUG9waXN1IG5hcGnFoXRlIFBvcmFkYS4gTmV1cHJhdnVqdGUgZXhpc3R1asOtY8OtIFZvbG5vLjwvcD48L2RldGFpbHM+CiAgICAgICAgPGRpdiBpZD0ibWVldGluZy1lZGl0b3IiPgogICAgICAgICAgPGxhYmVsIGZvcj0ibWVldGluZy10aXRsZSI+TsOhemV2PC9sYWJlbD48aW5wdXQgaWQ9Im1lZXRpbmctdGl0bGUiIHR5cGU9InRleHQiIG1heGxlbmd0aD0iODAiIHZhbHVlPSJQb3JhZGEiPgogICAgICAgICAgPGxhYmVsIGZvcj0ibWVldGluZy1kYXRlIj5EYXR1bTwvbGFiZWw+PGlucHV0IGlkPSJtZWV0aW5nLWRhdGUiIHR5cGU9ImRhdGUiPgogICAgICAgICAgPHNwYW4gaWQ9Im1lZXRpbmctd2VlayIgcm9sZT0ic3RhdHVzIiBhcmlhLWxpdmU9InBvbGl0ZSI+PC9zcGFuPgogICAgICAgICAgPGRpdiBpZD0ibWVldGluZy10aW1lcyI+PGRpdj48bGFiZWwgZm9yPSJtZWV0aW5nLXN0YXJ0Ij5PZDwvbGFiZWw+PGlucHV0IHR5cGU9InRpbWUiIGlkPSJtZWV0aW5nLXN0YXJ0IiB2YWx1ZT0iMTI6MDAiPjwvZGl2PjxkaXY+PGxhYmVsIGZvcj0ibWVldGluZy1lbmQiPkRvPC9sYWJlbD48aW5wdXQgdHlwZT0idGltZSIgaWQ9Im1lZXRpbmctZW5kIiB2YWx1ZT0iMTM6MDAiPjwvZGl2PjwvZGl2PgogICAgICAgICAgPGxhYmVsIGZvcj0ibWVldGluZy1zY29wZSI+Qmxva292YXQ8L2xhYmVsPjxzZWxlY3QgaWQ9Im1lZXRpbmctc2NvcGUiPjxvcHRpb24gdmFsdWU9",
      "ImFsbCI+VsWhZWNobnkgdGVyYXBldXR5PC9vcHRpb24+PG9wdGlvbiB2YWx1ZT0ic2VsZWN0ZWQiPlBvdXplIHZ5YnJhbsOpIHRlcmFwZXV0eTwvb3B0aW9uPjwvc2VsZWN0PgogICAgICAgICAgPGRpdiBpZD0ibWVldGluZy10aGVyYXBpc3RzIiBoaWRkZW4+PC9kaXY+CiAgICAgICAgICA8ZGl2IGlkPSJtZWV0aW5nLWFjdGlvbnMiPjxidXR0b24gdHlwZT0iYnV0dG9uIiBpZD0ibWVldGluZy1zYXZlIj5QxZlpZGF0IGJsb2thY2kgKyB6YXBzYXQgUG9yYWR1PC9idXR0b24+PGJ1dHRvbiB0eXBlPSJidXR0b24iIGlkPSJtZWV0aW5nLWNhbmNlbCIgaGlkZGVuPlpydcWhaXQgw7pwcmF2dTwvYnV0dG9uPjwvZGl2PgogICAgICAgICAgPHAgaWQ9Im1lZXRpbmctbWVzc2FnZSIgY2xhc3M9Im11dGVkIiByb2xlPSJzdGF0dXMiIGFyaWEtbGl2ZT0icG9saXRlIj48L3A+CiAgICAgICAgPC9kaXY+CiAgICAgICAgPGgzIHN0eWxlPSJmb250LXNpemU6MTRweDttYXJnaW46MTJweCAwIDRweCI+TmFwbMOhbm92YW7DqSBibG9rYWNlPC9oMz48ZGl2IGlkPSJtZWV0aW5nLWxpc3QiPjwvZGl2PgogICAgICAgIDxkaXYgaWQ9Im1lZXRpbmctdHJhbnNmZXIiPjxidXR0b24gdHlwZT0iYnV0dG9uIiBpZD0ibWVldGluZy1leHBvcnQiPkV4cG9ydCBibG9rYWPDrTwvYnV0dG9uPjxidXR0b24gdHlwZT0iYnV0dG9uIiBpZD0ibWVldGluZy1pbXBvcnQiPkltcG9ydCBibG9rYWPDrTwvYnV0dG9uPjxpbnB1dCBpZD0ibWVldGluZy1maWxlIiB0eXBlPSJmaWxlIiBhY2Nl",
      "cHQ9Ii5qc29uLGFwcGxpY2F0aW9uL2pzb24iIGhpZGRlbj48L2Rpdj48cCBjbGFzcz0ibXV0ZWQiPlBybyBkYWzFocOtIHBvxI3DrXRhxI1lIGV4cG9ydHVqdGUgcG91emUgYmxva2FjZTsgaW1wb3J0IG5haHJhZMOtIHNlem5hbSBwb3JhZCwgb3N0YXRuw60gbmFzdGF2ZW7DrSBwb25lY2jDoS4gRXhpc3R1asOtY8OtIG7DoXbFoXTEm3Z5IHNlIG5lbWHFvm91IGFuaSBuZXDFmWVzb3V2YWrDrS48L3A+CiAgICAgIDwvZGV0YWlscz4KICAgICAgPGRldGFpbHMgb3Blbj48c3VtbWFyeT5Nb2R1bHk8L3N1bW1hcnk+PGRpdiBjbGFzcz0icGx1cy1zd2l0Y2hlcyI+PGxhYmVsPjxpbnB1dCBpZD0icGx1cy1uZWFyZXN0VmlzaXQiIHR5cGU9ImNoZWNrYm94Ij5BdXRvbWF0aWNreSB6dsO9cmF6bml0IG5lamJsacW+xaHDrSBuw6F2xaF0xJt2dSBrbGllbnRhPC9sYWJlbD48bGFiZWw+PGlucHV0IGlkPSJwbHVzLXZvdWNoZXJDb3VudGVyIiB0eXBlPSJjaGVja2JveCI+UG/EjcOtdGFkbG8gZG7DrSBvZCB2eXN0YXZlbsOtIEZUIHBvdWthenUgdiBub3bDqSBuw6F2xaF0xJt2xJs8L2xhYmVsPjxsYWJlbD48aW5wdXQgaWQ9InBsdXMtdGhlcmFwaXN0QXV0b0hpZGUiIHR5cGU9ImNoZWNrYm94Ij5adGx1bWl0IHRsYcSNw610a28gWm9icmF6aXQgdGVyYXBldXR5IG1pbW8gbmFqZXTDrSBtecWhw608L2xhYmVsPjxsYWJlbD48aW5wdXQgaWQ9InBsdXMtY2FsZW5kYXJXZWVrTGFiZWwiIHR5cGU9ImNoZWNrYm94Ij5MaWNow70gLyBzdWTDvSB0w71kZW4gdSBkYXRh",
      "IHYga2FsZW5kw6HFmWk8L2xhYmVsPjxsYWJlbD48aW5wdXQgaWQ9InBsdXMtYm9va2luZ01vZHVsZSIgdHlwZT0iY2hlY2tib3giPk9iamVkbsOhbsOtIHoga2FydHkga2xpZW50YTwvbGFiZWw+PGxhYmVsPjxpbnB1dCBpZD0icGx1cy1zaG93UHJlcGFyYXRpb25NZXNzYWdlcyIgdHlwZT0iY2hlY2tib3giPlpvYnJhem92YXQgaGzDocWha3kgcMWZw61wcmF2eSBuw6F2xaF0xJt2eTwvbGFiZWw+PGxhYmVsPjxpbnB1dCBpZD0icGx1cy10aGVyYXBpc3RzTW9kdWxlIiB0eXBlPSJjaGVja2JveCI+Wm9icmF6aXQgdGVyYXBldXR5PC9sYWJlbD48bGFiZWw+PGlucHV0IGlkPSJwbHVzLXNlcmllc01vZHVsZSIgdHlwZT0iY2hlY2tib3giPk5hcGzDoW5vdmF0IHPDqXJpaSB0ZXJtw61uxa88L2xhYmVsPjxsYWJlbD48aW5wdXQgaWQ9InBsdXMtaW5jbHVkZU92ZXJ0aW1lIiB0eXBlPSJjaGVja2JveCI+WmFocm5vdXQgbmVwcmF2aWRlbG5vdSBwcmFjb3Zuw60gZG9idSAocMWZZXPEjWFzKTwvbGFiZWw+PC9kaXY+PHAgY2xhc3M9Im11dGVkIj5Tw6lyaWUgcMWZaWTDoSBkbyBWb2xuw71jaCB0ZXJtw61uxa8gcG/EjWV0IG7DoXbFoXTEm3YgYSB2b2xidSBqZWRub2hvIHRlcmFwZXV0YS4gVnlwbnV0w60gem9icmF6ZW7DrSB0ZXJhcGV1dMWvIG5lem3Em27DrSBha3R1w6FsbsOtIHbDvWLEm3Igc2xvdXBjxa8uPC9wPjwvZGV0YWlscz4KCgogICAgICA8ZGV0YWlscyBvcGVuPjxzdW1tYXJ5PlZ6aGxlZCBGeXppb251PC9zdW1tYXJ5PjxkaXYgY2xhc3M9InBs",
      "dXMtc3dpdGNoZXMiPgogICAgICAgIDxsYWJlbD48aW5wdXQgaWQ9InBsdXMtaGlkZU5hdGl2ZVZpc2l0QnV0dG9uIiB0eXBlPSJjaGVja2JveCI+U2tyw710IHDFr3ZvZG7DrSB0bGHEjcOtdGtvICsgTsOhdsWhdMSbdmE8L2xhYmVsPgogICAgICAgIDxsYWJlbD48aW5wdXQgaWQ9InBsdXMtY29udHJhc3QiIHR5cGU9ImNoZWNrYm94Ij5Ww71yYXpuxJtqxaHDrSB2b2xubzwvbGFiZWw+CiAgICAgICAgPGxhYmVsIGZvcj0icGx1cy1vZmZDb2xvciI+QmFydmEgdm9sbmE8L2xhYmVsPjxpbnB1dCBpZD0icGx1cy1vZmZDb2xvciIgdHlwZT0iY29sb3IiPgogICAgICAgIDxsYWJlbD48aW5wdXQgaWQ9InBsdXMtaGlkZVBvcHVwIiB0eXBlPSJjaGVja2JveCI+U2tyw710IG7DoWhsZWQgcMWZaSBuYWpldMOtIG15xaHDrTwvbGFiZWw+CiAgICAgICAgPGxhYmVsPjxpbnB1dCBpZD0icGx1cy10aW1lTGFiZWxzIiB0eXBlPSJjaGVja2JveCI+xIxhc292w6kgcG9waXNreSB2IGthbGVuZMOhxZlpPC9sYWJlbD4KICAgICAgICA8bGFiZWw+PGlucHV0IGlkPSJwbHVzLWluc3VyYW5jZUNvZGVzIiB0eXBlPSJjaGVja2JveCI+xIzDrXNlbG7DqSBrw7NkeSBwb2ppxaHFpW92ZW4gdiBzZXpuYW11IGtsaWVudMWvPC9sYWJlbD4KICAgICAgICA8bGFiZWw+PGlucHV0IGlkPSJwbHVzLWhpZGVWaXNpdFN0YXR1cyIgdHlwZT0iY2hlY2tib3giPlNrcsO9dCBuYWLDrWRrdSBTdGF2IG7DoXbFoXTEm3Z5PC9sYWJlbD4KICAgICAgICA8bGFiZWw+PGlucHV0IGlkPSJwbHVz",
      "LWhhdGNoIiB0eXBlPSJjaGVja2JveCI+T2RsacWhaXQgxaFyYWZvdmFuw6kgdWTDoWxvc3RpPC9sYWJlbD4KICAgICAgICA8bGFiZWwgZm9yPSJwbHVzLWhhdGNoQ29sb3IiPkJhcnZhIMWhcmFmb3ZhbsO9Y2ggdWTDoWxvc3TDrTwvbGFiZWw+PGlucHV0IGlkPSJwbHVzLWhhdGNoQ29sb3IiIHR5cGU9ImNvbG9yIj4KICAgICAgICA8bGFiZWw+PGlucHV0IGlkPSJwbHVzLWNhc2hIaWdobGlnaHQiIHR5cGU9ImNoZWNrYm94Ij5CYXJldm7EmyBvZGxpxaFpdCB1ZMOhbG9zdGkgc2UgxaF0w610a2VtIEtFxaA8L2xhYmVsPgogICAgICAgIDxsYWJlbCBmb3I9InBsdXMtY2FzaENvbG9yIj5CYXJ2YSB1ZMOhbG9zdMOtIEtFxaA8L2xhYmVsPjxpbnB1dCBpZD0icGx1cy1jYXNoQ29sb3IiIHR5cGU9ImNvbG9yIj4KICAgICAgPC9kaXY+PC9kZXRhaWxzPgogICAgICA8ZGV0YWlscz48c3VtbWFyeT5Ww71jaG96w60gaGxlZMOhbsOtPC9zdW1tYXJ5PgogICAgICAgIDxsYWJlbCBmb3I9InBsdXMtZHVyYXRpb24iPkTDqWxrYSBuw6F2xaF0xJt2eTwvbGFiZWw+PHNlbGVjdCBpZD0icGx1cy1kdXJhdGlvbiI+PG9wdGlvbiB2YWx1ZT0iMTUiPjE1IG1pbjwvb3B0aW9uPjxvcHRpb24gdmFsdWU9IjMwIj4zMCBtaW48L29wdGlvbj48b3B0aW9uIHZhbHVlPSI0NSI+NDUgbWluPC9vcHRpb24+PG9wdGlvbiB2YWx1ZT0iNjAiPjEgaDwvb3B0aW9uPjwvc2VsZWN0PgogICAgICAgIDxsYWJlbCBmb3I9ImRheXMiPlJvenNhaCBwcm9obGVkw6F2w6Fuw60gKGthbGVuZMOh",
      "xZluw60gZG55KTwvbGFiZWw+PGlucHV0IGlkPSJkYXlzIiB0eXBlPSJudW1iZXIiIG1pbj0iMSIgbWF4PSIxODAiIHN0ZXA9IjEiIHZhbHVlPSI5MCI+CiAgICAgICAgPHAgY2xhc3M9Im11dGVkIj5DZWzDqSBwcm9obGVkw6F2YW7DqSBvYmRvYsOtIG9kIGRhdGEgSGxlZGF0IG9kLiBVcsSNdWplIGkgdG8sIGphayBkYWxla28gbW9ob3UgcG9rcmHEjW92YXQgc8OpcmllLiBNYXhpbXVtIDE4MCBkbsOtLjwvcD4KICAgICAgPC9kZXRhaWxzPgogICAgICA8ZGV0YWlscz48c3VtbWFyeT5QxZllbm9zIG5hIGppbsO9IHBvxI3DrXRhxI08L3N1bW1hcnk+PHAgY2xhc3M9Im11dGVkIj5OYSBub3bDqW0gcG/EjcOtdGHEjWkgbmFpbnN0YWx1anRlIEZ5emlvbisgYSBwb3TDqSBpbXBvcnR1anRlIG5hc3RhdmVuw60uIEltcG9ydCBuYWhyYXp1amUgemRlasWhw60gbmFzdGF2ZW7DrS48L3A+CiAgICAgICAgPGJ1dHRvbiBpZD0icGx1cy1leHBvcnQiIHR5cGU9ImJ1dHRvbiI+RXhwb3J0IG5hc3RhdmVuw608L2J1dHRvbj48YnV0dG9uIGlkPSJwbHVzLWltcG9ydCIgdHlwZT0iYnV0dG9uIj5JbXBvcnQgbmFzdGF2ZW7DrTwvYnV0dG9uPgogICAgICAgIDxpbnB1dCBpZD0icGx1cy1maWxlIiB0eXBlPSJmaWxlIiBhY2NlcHQ9Ii5qc29uLGFwcGxpY2F0aW9uL2pzb24iIGhpZGRlbj4KICAgICAgICA8YnV0dG9uIGlkPSJwbHVzLXJlc2V0LXBvc2l0aW9uIiB0eXBlPSJidXR0b24iPlZyw6F0aXQgcG9sb2h1IHBhbmVsdTwvYnV0dG9uPgogICAgICAgIDxwPjxhIGhy",
      "ZWY9Imh0dHBzOi8vcmF3LmdpdGh1YnVzZXJjb250ZW50LmNvbS9icnVoYWVkd2luL0Z5emlvbl91cHJhdnkvbWFpbi9meXppb24taGVscGVyLnVzZXIuanMiIHRhcmdldD0iX2JsYW5rIiByZWw9Im5vb3BlbmVyIG5vcmVmZXJyZXIiPkluc3RhbGHEjW7DrSBvZGtheiBGeXppb24rPC9hPjwvcD4KICAgICAgPC9kZXRhaWxzPjxwIGlkPSJwbHVzLW1lc3NhZ2UiIGNsYXNzPSJtdXRlZCIgYXJpYS1saXZlPSJwb2xpdGUiPjwvcD48ZGV0YWlscyBpZD0ic2VhcmNoLXRoZXJhcGlzdHMtc2V0dGluZ3MiPjxzdW1tYXJ5PlRlcmFwZXV0aSBkb3N0dXBuw60gcHJvIGhsZWTDoW7DrTwvc3VtbWFyeT48cCBjbGFzcz0ibXV0ZWQiPk9kxaFrcnRudXTDqSB0ZXJhcGV1dHkgc2tyeWppIHogbmFiw61ka3kgaSB6IHZvbGJ5IFbFoWljaG5pLiBOYXN0YXZlbsOtIHNlIHVrbMOhZMOhIHYgdG9tdG8gcHJvaGzDrcW+ZcSNaS48L3A+CiAgICAgICAgPGRpdiBpZD0ic2V0dGluZ3MtbGlzdCI+PC9kaXY+PGJ1dHRvbiBpZD0ic2V0dGluZ3MtcmVzZXQiIHR5cGU9ImJ1dHRvbiI+T2Jub3ZpdCB2xaFlY2hueSB0ZXJhcGV1dHk8L2J1dHRvbj48cCBpZD0ic2V0dGluZ3MtbWVzc2FnZSIgY2xhc3M9Im11dGVkIiBhcmlhLWxpdmU9InBvbGl0ZSI+PC9wPjwvZGV0YWlscz4KICAgICAgPHAgaWQ9InBsdXMtZ3VpZGUiPjxhIGhyZWY9Imh0dHBzOi8vZ2l0aHViLmNvbS9icnVoYWVkd2luL0Z5emlvbl91cHJhdnkvYmxvYi9tYWluL1JFQURNRS5tZCIgdGFyZ2V0PSJfYmxhbmsiIHJl",
      "bD0ibm9vcGVuZXIgbm9yZWZlcnJlciI+TsOhdm9kPC9hPjwvcD48L2Rpdj4KICAgICAgPHAgaWQ9InN0YXR1cyI+PC9wPjxsYWJlbCBmb3I9InRoZXJhcGlzdCI+VGVyYXBldXQgcHJvIGhsZWTDoW7DrTwvbGFiZWw+PHNlbGVjdCBpZD0idGhlcmFwaXN0Ij48L3NlbGVjdD48cCBjbGFzcz0ibXV0ZWQiPlBybyB2w71ixJtyIHbDrWNlIHRlcmFwZXV0xa8genZvbHRlIFbFoWljaG5pIGEgemHFoWtydG7Em3RlIHBvxb5hZG92YW7DqSB0ZXJhcGV1dHkgbsOtxb5lLiBWw71ixJtyIGZ1bmd1amUgaSBuYSBrYXJ0xJsga2xpZW50YS48L3A+CiAgICAgIDxkaXYgaWQ9InRoZXJhcGlzdC1zZWxlY3Rpb24iIGhpZGRlbj48cCBjbGFzcz0ibXV0ZWQiPlpydcWhdGUgemHFoWtydG51dMOtIHRlcmFwZXV0xa8sIGt0ZXLDqSBjaGNldGUgeiBobGVkw6Fuw60gdnluZWNoYXQuPC9wPgogICAgICAgIDxkaXYgaWQ9InNlbGVjdGlvbi1hY3Rpb25zIj48YnV0dG9uIGlkPSJzZWxlY3QtYWxsIiB0eXBlPSJidXR0b24iPlZ5YnJhdCB2xaFlY2hueTwvYnV0dG9uPjxidXR0b24gaWQ9InNlbGVjdC1ub25lIiB0eXBlPSJidXR0b24iPlpydcWhaXQgdsO9YsSbcjwvYnV0dG9uPjwvZGl2PgogICAgICAgIDxkaXYgaWQ9InRoZXJhcGlzdC1saXN0Ij48L2Rpdj48cCBpZD0ic2VsZWN0aW9uLWNvdW50IiBjbGFzcz0ibXV0ZWQiPjwvcD48L2Rpdj4KICAgICAgPGxhYmVsIGZvcj0iZHVyYXRpb24iPkTDqWxrYSBuw6F2xaF0xJt2eTwvbGFiZWw+PHNlbGVjdCBpZD0iZHVyYXRpb24i",
      "PjxvcHRpb24gdmFsdWU9IjE1Ij4xNSBtaW48L29wdGlvbj48b3B0aW9uIHZhbHVlPSIzMCIgc2VsZWN0ZWQ+MzAgbWluPC9vcHRpb24+PG9wdGlvbiB2YWx1ZT0iNDUiPjQ1IG1pbjwvb3B0aW9uPjxvcHRpb24gdmFsdWU9IjYwIj4xIGg8L29wdGlvbj48L3NlbGVjdD4KICAgICAgPGxhYmVsIGZvcj0iZnJvbSI+SGxlZGF0IG9kPC9sYWJlbD48aW5wdXQgaWQ9ImZyb20iIHR5cGU9ImRhdGUiPgogICAgICA8ZGV0YWlscyBpZD0icGF0aWVudC1vcHRpb25zIj48c3VtbWFyeT5Nb8W+bm9zdGkgcGFjaWVudGE8L3N1bW1hcnk+PGRpdiBpZD0icGF0aWVudC13ZWVrZGF5cyI+PC9kaXY+PGRpdiBjbGFzcz0icGF0aWVudC10aW1lcyI+CiAgICAgICAgPGRpdj48bGFiZWwgZm9yPSJwYXRpZW50LWZyb20iPk5lamTFmcOtdmUgb2Q8L2xhYmVsPjxpbnB1dCBpZD0icGF0aWVudC1mcm9tIiB0eXBlPSJ0aW1lIj48L2Rpdj48ZGl2PjxsYWJlbCBmb3I9InBhdGllbnQtdG8iPk5lanBvemTEm2ppIGRvPC9sYWJlbD48aW5wdXQgaWQ9InBhdGllbnQtdG8iIHR5cGU9InRpbWUiPjwvZGl2PjwvZGl2PgogICAgICAgIDxwIGNsYXNzPSJtdXRlZCI+UHLDoXpkbsO9IMSNYXMgbmVvbWV6dWplIGRhbsO9IG9rcmFqIGRuZS4gQ2Vsw6EgbsOhdsWhdMSbdmEgc2UgbXVzw60gdmVqw610IGRvIHp2b2xlbsO9Y2ggaG9kaW4gdiBQcmF6ZS4gUGxhdMOtIHBybyB0ZXJtw61ueSwgc8OpcmllIGkgYWx0ZXJuYXRpdnkuIFBvIG9ibm92ZW7DrSBzdHLDoW5reSBwb3XFvmlqdGUgT2Ju",
      "b3ZpdCBwb3NsZWRuw60gbmFzdGF2ZW7DoSBkYXRhIHBybyBuYcSNdGVuw60gcMWZZWRjaG96w61obyB6YWTDoW7DrS48L3A+PC9kZXRhaWxzPgogICAgICA8ZGl2IGNsYXNzPSJwbHVzLXN3aXRjaGVzIj48bGFiZWw+PGlucHV0IGlkPSJmaXJzdC13aXRoaW40MCIgdHlwZT0iY2hlY2tib3giPlBydm7DrSBuw6F2xaF0xJt2YSBkbyA0MCBkbsOtPC9sYWJlbD48L2Rpdj4KICAgICAgPGxhYmVsIGZvcj0idm91Y2hlci1pc3N1ZWQiPlZ5c3RhdmVuw60gRlQgcG91a2F6dTwvbGFiZWw+PGlucHV0IGlkPSJ2b3VjaGVyLWlzc3VlZCIgdHlwZT0iZGF0ZSIgYXJpYS1kZXNjcmliZWRieT0idm91Y2hlci1ub3RlIj4KICAgICAgPHAgaWQ9InZvdWNoZXItbm90ZSIgY2xhc3M9Im11dGVkIj5QxZlpIHphcG51dMOpbSBsaW1pdHUgdnliZXJ0ZSBkYXR1bSB2eXN0YXZlbsOtIEZUIHBvdWthenUuIFBydm7DrSBuw6F2xaF0xJt2YSBuZWpwb3pkxJtqaSA0MCBrYWxlbmTDocWZbsOtY2ggZG7DrSBvZCB0b2hvdG8gZGF0YSwgdsSNZXRuxJsgcG9zbGVkbsOtaG8gZG5lLiBEYWzFocOtIHRlcm3DrW55IHPDqXJpZSBtb2hvdSBiw710IHBvemTEm2ppLCB2IG5hc3RhdmVuw6ltIHJvenNhaHUgaGxlZMOhbsOtLjwvcD48cCBpZD0ic2VhcmNoLXJhbmdlLW5vdGUiIGNsYXNzPSJtdXRlZCI+PC9wPgogICAgICA8ZGl2IGlkPSJzZXJpZXMtZmllbGRzIiBoaWRkZW4+PGxhYmVsIGZvcj0ic2VyaWVzLWNvdW50Ij5Qb8SNZXQgdGVybcOtbsWvPC9sYWJlbD48aW5wdXQgaWQ9InNl",
      "cmllcy1jb3VudCIgdHlwZT0ibnVtYmVyIiBtaW49IjEiIG1heD0iMzAiIHN0ZXA9IjEiIHZhbHVlPSI1Ij4KICAgICAgICA8bGFiZWw+PGlucHV0IGlkPSJzZXJpZXMtc2luZ2xlIiB0eXBlPSJjaGVja2JveCIgY2hlY2tlZD5Qb3V6ZSB1IGplZG5vaG8gdGVyYXBldXRhPC9sYWJlbD4KICAgICAgICA8cCBjbGFzcz0ibXV0ZWQiPk5lamJsacW+xaHDrSBkb3N0dXBuw6kgdGVybcOtbnksIG1lemkgbsOhdsWhdMSbdmFtaSBhbGVzcG/FiCBqZWRlbiBjZWzDvSB2b2xuw70gZGVuLjwvcD48cCBjbGFzcz0ibXV0ZWQiPkJleiBhdXRvbWF0aWNrw6kgcmV6ZXJ2YWNlLiBQcm8ga29tYmlub3bDoW7DrSB0ZXJhcGV1dMWvIHZ5YmVydGUgdiBwb2xpIFRlcmFwZXV0IG1vxb5ub3N0IFbFoWljaG5pLiBIb2RpbmEgbsOhdsWhdMSbdiBzZSBtxa/FvmUgbGnFoWl0LjwvcD48L2Rpdj4KICAgICAgPGJ1dHRvbiBpZD0icmVzdG9yZS1zZWFyY2giIHR5cGU9ImJ1dHRvbiI+T2Jub3ZpdCBwb3NsZWRuw60gbmFzdGF2ZW7DoSBkYXRhPC9idXR0b24+CiAgICAgIDxidXR0b24gaWQ9InNlYXJjaCI+TmHEjcOtc3Qgb2Jkb2LDrSBhIG5hasOtdCB0ZXJtw61ueTwvYnV0dG9uPjxidXR0b24gaWQ9ImNhbmNlbCIgaGlkZGVuPlpydcWhaXQgaGxlZMOhbsOtPC9idXR0b24+CiAgICAgIDxwIGlkPSJtZXNzYWdlIiBhcmlhLWxpdmU9InBvbGl0ZSI+PC9wPjxwIGlkPSJzbmFwc2hvdCIgYXJpYS1saXZlPSJwb2xpdGUiPjwvcD48cCBpZD0ibmF2aWdhdGlvbiIgYXJpYS1saXZlPSJw",
      "b2xpdGUiPjwvcD48dWwgaWQ9InJlc3VsdHMiPjwvdWw+PGRpdiBpZD0iYWN0aXZpdHkiIHJvbGU9InByb2dyZXNzYmFyIiBhcmlhLWxhYmVsPSJGeXppb24rIHByYWN1amUiIGFyaWEtaGlkZGVuPSJ0cnVlIj48c3Bhbj48L3NwYW4+PC9kaXY+CiAgICAgIDxwIGNsYXNzPSJtdXRlZCI+VsO9c2xlZGt5IHBsYXTDrSBwcm8gbmHEjXRlbsOhIGRhdGEuIFDFmWVkIHJlemVydmFjw60gb2Jub3Z0ZSBrYWxlbmTDocWZIGEgcHJvdmXEj3RlIGhsZWTDoW7DrSB6bm92dS4gS29uZcSNbm91IGRvc3R1cG5vc3Qgb3bEm8WZdWplIEZ5emlvbiBwxZlpIHVsb8W+ZW7DrS48L3A+CiAgICA8L3NlY3Rpb24+PC9kaXY+YDsKICAgIGNvbnN0IGRvY2tIb3N0PWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2RpdicpOwogICAgZG9jdW1lbnQuZG9jdW1lbnRFbGVtZW50LmFwcGVuZChkb2NrSG9zdCk7CiAgICBjb25zdCBkb2NrUm9vdD1kb2NrSG9zdC5hdHRhY2hTaGFkb3coe21vZGU6J29wZW4nfSk7CiAgICBjb25zdCBkb2NrU3R5bGU9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnc3R5bGUnKTsKICAgIGRvY2tTdHlsZS50ZXh0Q29udGVudD1yb290LnF1ZXJ5U2VsZWN0b3IoJ3N0eWxlJykudGV4dENvbnRlbnQrYAogICAgICAjdGhlcmFwaXN0cy1kb2Nre3Bvc2l0aW9uOmZpeGVkO3otaW5kZXg6MjE0NzQ4MzY0NTtkaXNwbGF5OmZsZXg7ZmxleC1kaXJlY3Rpb246Y29sdW1uO2FsaWduLWl0ZW1zOmZsZXgtc3RhcnQ7Z2FwOjhweH0KICAgICAgI3RoZXJhcGlzdHMtZG9ja3tv",
      "cGFjaXR5OjE7dHJhbnNpdGlvbjpvcGFjaXR5IC4xOHMgZWFzZX0KICAgICAgQG1lZGlhKGhvdmVyOmhvdmVyKSBhbmQgKHBvaW50ZXI6ZmluZSl7CiAgICAgICAgI3RoZXJhcGlzdHMtZG9ja1tkYXRhLWF1dG8taGlkZT0idHJ1ZSJdOm5vdCg6aG92ZXIpOm5vdCg6Zm9jdXMtd2l0aGluKTpub3QoOmhhcygjdGhlcmFwaXN0cy10b2dnbGVbYXJpYS1leHBhbmRlZD0idHJ1ZSJdKSl7b3BhY2l0eTouNTU7dHJhbnNpdGlvbi1kZWxheTouMzVzfQogICAgICB9CiAgICAgIEBtZWRpYShwcmVmZXJzLXJlZHVjZWQtbW90aW9uOnJlZHVjZSl7I3RoZXJhcGlzdHMtZG9ja3t0cmFuc2l0aW9uOm5vbmUhaW1wb3J0YW50fX0KICAgICAgI3RoZXJhcGlzdHMtdG9nZ2xle3dpZHRoOmF1dG87bWF4LXdpZHRoOjEwMCU7bWluLWhlaWdodDoyOHB4O3BhZGRpbmc6NXB4IDlweDtmb250LXNpemU6MTJweDtsaW5lLWhlaWdodDoxOHB4O2JvcmRlci1yYWRpdXM6NXB4O2JveC1zaGFkb3c6bm9uZX0KICAgICAgI3RoZXJhcGlzdHMtcGFuZWx7bWF4LWhlaWdodDptaW4oNTV2aCxjYWxjKDEwMHZoIC0gMTAwcHgpKTttYXJnaW46MDtwYWRkaW5nOjEwcHg7Ym9yZGVyLXJhZGl1czo4cHg7Zm9udC1zaXplOjEycHh9CiAgICAgICN0aGVyYXBpc3RzLXBhbmVsIGJ1dHRvbntwYWRkaW5nOjdweCA4cHg7bWFyZ2luLXRvcDo1cHg7Ym9yZGVyLXJhZGl1czo1cHh9CiAgICAgICN0aGVyYXBpc3RzLXBhbmVsPnN0cm9uZ3tkaXNwbGF5Om5vbmUhaW1wb3J0YW50fQogICAgICAjdGhlcmFw",
      "aXN0cy1wYW5lbD5wLm11dGVkOm5vdCgjdGhlcmFwaXN0cy1tZXNzYWdlKXtkaXNwbGF5Om5vbmUhaW1wb3J0YW50fQogICAgICAjdGhlcmFwaXN0cy1wYW5lbD5kZXRhaWxzW2hpZGRlbl17ZGlzcGxheTpub25lIWltcG9ydGFudH0KICAgICAgI3RoZXJhcGlzdHMtcGFuZWw+ZGV0YWlsczpub3QoW2hpZGRlbl0pe2Rpc3BsYXk6YmxvY2shaW1wb3J0YW50fQogICAgICAjdGhlcmFwaXN0cy1wYW5lbCBidXR0b246Zmlyc3Qtb2YtdHlwZXttYXJnaW4tdG9wOjB9CiAgICAgICN0aGVyYXBpc3RzLXBhbmVsIHB7bWFyZ2luOjdweCAwfQogICAgICAjdGhlcmFwaXN0cy1wYW5lbCBsaXtwYWRkaW5nOjZweCAwfQogICAgYDsKICAgIGNvbnN0IGRvY2s9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnZGl2Jyk7ZG9jay5pZD0ndGhlcmFwaXN0cy1kb2NrJztkb2NrLmRhdGFzZXQuYXV0b0hpZGU9J3RydWUnO2RvY2suZGF0YXNldC5meXppb25Eb2NrQnVpbGQ9JzIuMS40LXYxMCc7ZG9jay5kYXRhc2V0LnBvc2l0aW9uU3RhdGU9J25vdC1pbml0aWFsaXplZCc7ZG9jay5oaWRkZW49dHJ1ZTsKICAgIGRvY2suYXBwZW5kKHJvb3QuZ2V0RWxlbWVudEJ5SWQoJ3RoZXJhcGlzdHMtdG9nZ2xlJykpO2RvY2suYXBwZW5kKHJvb3QuZ2V0RWxlbWVudEJ5SWQoJ3RoZXJhcGlzdHMtcGFuZWwnKSk7CiAgICBkb2NrUm9vdC5hcHBlbmQoZG9ja1N0eWxlKTtkb2NrUm9vdC5hcHBlbmQoZG9jayk7CiAgICBjb25zdCBzZXR0aW5nc0hvc3Q9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgn",
      "ZGl2Jyk7CiAgICBkb2N1bWVudC5kb2N1bWVudEVsZW1lbnQuYXBwZW5kKHNldHRpbmdzSG9zdCk7CiAgICBjb25zdCBzZXR0aW5nc1Jvb3Q9c2V0dGluZ3NIb3N0LmF0dGFjaFNoYWRvdyh7bW9kZTonb3Blbid9KSxzZXR0aW5nc1N0eWxlPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3N0eWxlJyk7CiAgICBzZXR0aW5nc1N0eWxlLnRleHRDb250ZW50PXJvb3QucXVlcnlTZWxlY3Rvcignc3R5bGUnKS50ZXh0Q29udGVudCtgCiAgICAgICNzZXR0aW5ncy1kb2Nre3Bvc2l0aW9uOmZpeGVkO3otaW5kZXg6MjE0NzQ4MzY0NztkaXNwbGF5OmZsZXg7ZmxleC1kaXJlY3Rpb246Y29sdW1uO2FsaWduLWl0ZW1zOmZsZXgtc3RhcnQ7Z2FwOjhweH0KICAgICAgI3NldHRpbmdzLXRvZ2dsZXttYXJnaW46MDt3aWR0aDozMnB4O2hlaWdodDozMnB4O3BhZGRpbmc6MDtib3JkZXI6MDtib3JkZXItcmFkaXVzOjhweDtiYWNrZ3JvdW5kOiNlZDQzNzQ7Y29sb3I6d2hpdGU7Zm9udC1zaXplOjI3cHg7bGluZS1oZWlnaHQ6MTtib3gtc2hhZG93OjAgMnB4IDhweCAjMDAwMn0KICAgICAgI3NldHRpbmdze21hcmdpbjowO3BhZGRpbmc6MTZweDt3aWR0aDptaW4oNDIwcHgsY2FsYygxMDB2dyAtIDE2cHgpKTttYXgtaGVpZ2h0OmNhbGMoMTAwdmggLSA2NXB4KTtvdmVyZmxvdzphdXRvO2JhY2tncm91bmQ6d2hpdGU7Ym9yZGVyLXJhZGl1czoxMnB4O2JveC1zaGFkb3c6MCA4cHggMzJweCAjMDAwM30KICAgICAgI3NldHRpbmdzLWhlYWRlcntkaXNwbGF5OmZsZXg7YWxpZ24t",
      "aXRlbXM6Y2VudGVyO2p1c3RpZnktY29udGVudDpzcGFjZS1iZXR3ZWVuO2dhcDoxMHB4O21hcmdpbi1ib3R0b206OHB4fQogICAgICAjc2V0dGluZ3MtaGVhZGVyIGgye21hcmdpbjowO2ZvbnQtc2l6ZToxOHB4fSNzZXR0aW5ncy1oZWFkZXIgYnV0dG9ue2JvcmRlcjowO2JhY2tncm91bmQ6bm9uZTtmb250LXNpemU6MjJweDtwYWRkaW5nOjAgNXB4fQogICAgICAjbWVldGluZy1tb2R1bGV7cGFkZGluZzoxMHB4IDA7Ym9yZGVyLWJvdHRvbToxcHggc29saWQgI2UzZDhlOTttaW4td2lkdGg6MH0KICAgICAgI21lZXRpbmctbW9kdWxlPnN1bW1hcnl7Y29sb3I6IzVkMzI3NDtwYWRkaW5nOjNweCAwfQogICAgICAjbWVldGluZy1uYXRpdmV7YmFja2dyb3VuZDojZjRmMGY4O2JvcmRlcjoxcHggc29saWQgI2UzZDhlOTtib3JkZXItcmFkaXVzOjhweDtwYWRkaW5nOjlweDttYXJnaW46NnB4IDA7Zm9udC1zaXplOjEycHh9CiAgICAgICNtZWV0aW5nLW5hdGl2ZT5zdW1tYXJ5e2ZvbnQtd2VpZ2h0OjYwMDtsaW5lLWhlaWdodDoxLjU1O292ZXJmbG93LXdyYXA6YW55d2hlcmV9CiAgICAgICNtZWV0aW5nLW5hdGl2ZS1zdW1tYXJ5LXN0YXRle2Rpc3BsYXk6aW5saW5lLWJsb2NrO21hcmdpbi1sZWZ0OjRweDtmb250LXdlaWdodDo1MDA7Y29sb3I6IzY4NWQ3MH0KICAgICAgI21lZXRpbmctbmF0aXZlLXN1bW1hcnktc3RhdGVbZGF0YS1zdGF0ZT0icmVhZHkiXXtjb2xvcjojMTY3MDQ4fQogICAgICAjbWVldGluZy1uYXRpdmUtc3VtbWFyeS1zdGF0ZVtkYXRh",
      "LXN0YXRlPSJhY3RpdmUiXXtjb2xvcjojOGE1YTEzfQogICAgICAjbWVldGluZy1uYXRpdmUgYnV0dG9uLCNtZWV0aW5nLXRyYW5zZmVyIGJ1dHRvbiwjbWVldGluZy1saXN0IGJ1dHRvbiwjbWVldGluZy1hY3Rpb25zIGJ1dHRvbntwYWRkaW5nOjdweCA5cHg7Ym9yZGVyOjFweCBzb2xpZCAjZDVjN2UyO2JvcmRlci1yYWRpdXM6NnB4O21hcmdpbjozcHggNHB4IDNweCAwO3doaXRlLXNwYWNlOm5vcm1hbH0KICAgICAgI3NldHRpbmdzICNtZWV0aW5nLXNhdmV7YmFja2dyb3VuZDojNmUzYjg3O2NvbG9yOndoaXRlO2JvcmRlci1jb2xvcjojNmUzYjg3fQogICAgICAjbWVldGluZy1saXN0IC5uYXRpdmUtc3RhdGV7Zm9udC1zaXplOjEycHg7Y29sb3I6IzVkNTA2OTtvdmVyZmxvdy13cmFwOmFueXdoZXJlfQogICAgICAjbWVldGluZy1hY3Rpb25ze2ZsZXgtd3JhcDp3cmFwfQogICAgYDsKICAgIGNvbnN0IHNldHRpbmdzRG9jaz1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdkaXYnKTtzZXR0aW5nc0RvY2suaWQ9J3NldHRpbmdzLWRvY2snOwogICAgY29uc3Qgc2V0dGluZ3NUb2dnbGU9cm9vdC5nZXRFbGVtZW50QnlJZCgnc2V0dGluZ3MtdG9nZ2xlJyk7CiAgICBzZXR0aW5nc1RvZ2dsZS5yZXBsYWNlQ2hpbGRyZW4oKTsKICAgIGNvbnN0IHBsdXNTeW1ib2w9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnc3BhbicpO3BsdXNTeW1ib2wudGV4dENvbnRlbnQ9JysnOwogICAgY29uc3QgdmVyc2lvbkJhZGdlPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3NtYWxs",
      "Jyk7dmVyc2lvbkJhZGdlLnRleHRDb250ZW50PVBMVVNfVkVSU0lPTjt2ZXJzaW9uQmFkZ2UuaWQ9J3NldHRpbmdzLXZlcnNpb24nO3ZlcnNpb25CYWRnZS5zdHlsZS5jc3NUZXh0PSdkaXNwbGF5OmlubGluZS1ibG9jazttYXJnaW4tbGVmdDo4cHg7Zm9udDo1MDAgMTJweC8xLjQgQXJpYWwsc2Fucy1zZXJpZjtjb2xvcjojNzc3O3doaXRlLXNwYWNlOm5vd3JhcCc7CiAgICBzZXR0aW5nc1RvZ2dsZS5hcHBlbmQocGx1c1N5bWJvbCk7c2V0dGluZ3NUb2dnbGUuZGF0YXNldC5meXppb25WZXJzaW9uPVBMVVNfVkVSU0lPTjsKICAgIHNldHRpbmdzVG9nZ2xlLnN0eWxlLmNzc1RleHQ9J2Rpc3BsYXk6ZmxleDthbGlnbi1pdGVtczpjZW50ZXI7anVzdGlmeS1jb250ZW50OmNlbnRlcjt3aWR0aDozMnB4O2hlaWdodDozMnB4O2ZvbnQtc2l6ZToyN3B4O2xpbmUtaGVpZ2h0OjEnOwogICAgc2V0dGluZ3NUb2dnbGUudGl0bGU9J05hc3RhdmVuw60gRnl6aW9uKyDCtyAnK1BMVVNfVkVSU0lPTjsKICAgIHNldHRpbmdzVG9nZ2xlLnNldEF0dHJpYnV0ZSgnYXJpYS1sYWJlbCcsJ090ZXbFmcOtdCBuYXN0YXZlbsOtIEZ5emlvbisgJytQTFVTX1ZFUlNJT04pO3NldHRpbmdzVG9nZ2xlLnNldEF0dHJpYnV0ZSgnYXJpYS1jb250cm9scycsJ3NldHRpbmdzJyk7CiAgICBjb25zdCBzZXR0aW5nc0JvZHk9cm9vdC5nZXRFbGVtZW50QnlJZCgnc2V0dGluZ3MnKTsKICAgIGNvbnN0IHNldHRpbmdzSGVhZGVyPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2RpdicpO3NldHRp",
      "bmdzSGVhZGVyLmlkPSdzZXR0aW5ncy1oZWFkZXInOwogICAgY29uc3Qgc2V0dGluZ3NUaXRsZT1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdoMicpO3NldHRpbmdzVGl0bGUudGV4dENvbnRlbnQ9J05hc3RhdmVuw60gRnl6aW9uKyc7c2V0dGluZ3NUaXRsZS5hcHBlbmQodmVyc2lvbkJhZGdlKTsKICAgIGNvbnN0IHNldHRpbmdzQ2xvc2U9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnYnV0dG9uJyk7c2V0dGluZ3NDbG9zZS5pZD0nc2V0dGluZ3MtY2xvc2UnO3NldHRpbmdzQ2xvc2UudHlwZT0nYnV0dG9uJztzZXR0aW5nc0Nsb3NlLnRleHRDb250ZW50PSfDlyc7c2V0dGluZ3NDbG9zZS5zZXRBdHRyaWJ1dGUoJ2FyaWEtbGFiZWwnLCdaYXbFmcOtdCBuYXN0YXZlbsOtIEZ5emlvbisnKTsKICAgIHNldHRpbmdzSGVhZGVyLmFwcGVuZChzZXR0aW5nc1RpdGxlKTtzZXR0aW5nc0hlYWRlci5hcHBlbmQoc2V0dGluZ3NDbG9zZSk7c2V0dGluZ3NCb2R5LnByZXBlbmQoc2V0dGluZ3NIZWFkZXIpOwogICAgc2V0dGluZ3NEb2NrLmFwcGVuZChzZXR0aW5nc1RvZ2dsZSk7c2V0dGluZ3NEb2NrLmFwcGVuZChzZXR0aW5nc0JvZHkpO3NldHRpbmdzUm9vdC5hcHBlbmQoc2V0dGluZ3NTdHlsZSk7c2V0dGluZ3NSb290LmFwcGVuZChzZXR0aW5nc0RvY2spOwogICAgY29uc3QgZWwgPSBpZCA9PiByb290LmdldEVsZW1lbnRCeUlkKGlkKXx8ZG9ja1Jvb3QuZ2V0RWxlbWVudEJ5SWQoaWQpfHxzZXR0aW5nc1Jvb3QuZ2V0RWxlbWVudEJ5SWQoaWQpOwogICAgY29uc3Qg",
      "cGF0aWVudERheXM9bmV3IE1hcCgpOwogICAgZm9yKGNvbnN0IFtkYXksdGV4dF1vZiBbWzEsJ1BvJ10sWzIsJ8OadCddLFszLCdTdCddLFs0LCfEjHQnXSxbNSwnUMOhJ11dKXsKICAgICAgY29uc3QgbGFiZWw9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnbGFiZWwnKSxpbnB1dD1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdpbnB1dCcpLGNhcHRpb249ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnc3BhbicpOwogICAgICBpbnB1dC50eXBlPSdjaGVja2JveCc7aW5wdXQuY2hlY2tlZD10cnVlO2NhcHRpb24udGV4dENvbnRlbnQ9dGV4dDtpbnB1dC5zZXRBdHRyaWJ1dGUoJ2FyaWEtbGFiZWwnLGBNb8W+bm9zdGkgcGFjaWVudGE6ICR7dGV4dH1gKTsKICAgICAgbGFiZWwuYXBwZW5kKGlucHV0KTtsYWJlbC5hcHBlbmQoY2FwdGlvbik7ZWwoJ3BhdGllbnQtd2Vla2RheXMnKS5hcHBlbmQobGFiZWwpO3BhdGllbnREYXlzLnNldChkYXksaW5wdXQpOwogICAgfQogICAgZnVuY3Rpb24gcmVhZFBhdGllbnRQcmVmZXJlbmNlcygpe3JldHVybiB2YWxpZGF0ZVBhdGllbnRQcmVmZXJlbmNlcyh7ZGF5czpbLi4ucGF0aWVudERheXNdLmZpbHRlcigoWyxpbnB1dF0pPT5pbnB1dC5jaGVja2VkKS5tYXAoKFtkYXldKT0+ZGF5KSxmcm9tOmVsKCdwYXRpZW50LWZyb20nKS52YWx1ZSx0bzplbCgncGF0aWVudC10bycpLnZhbHVlfSk7fQogICAgZnVuY3Rpb24gcG9zaXRpb25TZXR0aW5nc0RvY2soKXsKICAgICAgY29uc3QgbG9nb3M9Wy4uLmRvY3VtZW50LnF1ZXJ5U2Vs",
      "ZWN0b3JBbGwoJ2ltZycpXS5maWx0ZXIoaW1hZ2U9PnsKICAgICAgICBjb25zdCBib3g9aW1hZ2UuZ2V0Qm91bmRpbmdDbGllbnRSZWN0KCk7CiAgICAgICAgcmV0dXJuIGltYWdlLmdldENsaWVudFJlY3RzKCkubGVuZ3RoJiZib3gubGVmdDwzMDAmJmJveC50b3A+PTAmJmJveC50b3A8MTgwJiZib3gud2lkdGg+PTcwJiZib3guaGVpZ2h0Pj0xNSYmL2Z5emlvbnxsb2dvL2kudGVzdChgJHtpbWFnZS5hbHR9ICR7aW1hZ2UuZ2V0QXR0cmlidXRlKCdzcmMnKXx8Jyd9YCk7CiAgICAgIH0pLnNvcnQoKGEsYik9PmEuZ2V0Qm91bmRpbmdDbGllbnRSZWN0KCkudG9wLWIuZ2V0Qm91bmRpbmdDbGllbnRSZWN0KCkudG9wKTsKICAgICAgY29uc3QgbG9nbz1sb2dvc1swXT8uZ2V0Qm91bmRpbmdDbGllbnRSZWN0KCk7CiAgICAgIGNvbnN0IGxlZnQ9TWF0aC5tYXgoOCxNYXRoLm1pbihsb2dvPy5sZWZ0Pz84LGlubmVyV2lkdGgtNjApKTsKICAgICAgY29uc3QgdG9wPU1hdGgubWF4KDQsTWF0aC5taW4obG9nbz9sb2dvLnRvcC0zODo4LGlubmVySGVpZ2h0LTUyKSk7CiAgICAgIHNldHRpbmdzRG9jay5zdHlsZS5sZWZ0PWxlZnQrJ3B4JztzZXR0aW5nc0RvY2suc3R5bGUudG9wPXRvcCsncHgnOwogICAgICBzZXR0aW5nc0JvZHkuc3R5bGUud2lkdGg9TWF0aC5tYXgoMTUwLE1hdGgubWluKDQyMCxpbm5lcldpZHRoLWxlZnQtOCkpKydweCc7CiAgICAgIHNldHRpbmdzQm9keS5zdHlsZS5tYXhIZWlnaHQ9TWF0aC5tYXgoMTAwLGlubmVySGVpZ2h0LXRvcC01MCkr",
      "J3B4JzsKICAgIH0KICAgIHdpbmRvdy5hZGRFdmVudExpc3RlbmVyKCdyZXNpemUnLHBvc2l0aW9uU2V0dGluZ3NEb2NrKTt3aW5kb3cuYWRkRXZlbnRMaXN0ZW5lcignc2Nyb2xsJyxwb3NpdGlvblNldHRpbmdzRG9jayx0cnVlKTsKICAgIHBvc2l0aW9uU2V0dGluZ3NEb2NrKCk7CiAgICBsZXQgdGhlcmFwaXN0TW9kdWxlRW5hYmxlZD10cnVlOwoKICAgIC8vIEZZWklPTl9USEVSQVBJU1RfRE9DS19WMgogICAgLy8gRllaSU9OX1RIRVJBUElTVF9ET0NLX1YzOiBzZXQgYSBzYWZlIHZpc2libGUgcG9zaXRpb24gYmVmb3JlIGluc3BlY3RpbmcgbmF0aXZlIERPTS4KICAgIGNvbnN0IHRoZXJhcGlzdEFuY2hvcldhcm5pbmcgPSAnUMWvdm9kbsOtIGZpbHRyIFRlcmFwZXV0aSBuZWJ5bCBqZWRub3puYcSNbsSbIG5hbGV6ZW4uIFprb250cm9sdWp0ZSBrYWxlbmTDocWZIHRlcmFwZXV0xa8uIFbDvWLEm3IgbmVieWwgem3Em27Em24uJzsKICAgIGRvY2tTdHlsZS50ZXh0Q29udGVudCArPSAnXG4jdGhlcmFwaXN0cy1tZXNzYWdlOm5vdCg6ZW1wdHkpe2Rpc3BsYXk6YmxvY2shaW1wb3J0YW50O3doaXRlLXNwYWNlOnByZS13cmFwO292ZXJmbG93LXdyYXA6YW55d2hlcmV9JzsKICAgIGZ1bmN0aW9uIHRoZXJhcGlzdERvY2tGaWVsZHMoKXtyZXR1cm4gZnl6aW9uTmF0aXZlVGhlcmFwaXN0RmllbGRzKCk7fQogICAgZnVuY3Rpb24gcG9zaXRpb25UaGVyYXBpc3REb2NrKCl7CiAgICAgIGNvbnN0IHRvZ2dsZT1kb2NrUm9vdC5nZXRFbGVtZW50QnlJZCgndGhl",
      "cmFwaXN0cy10b2dnbGUnKTsKICAgICAgY29uc3QgbWVudT1kb2NrUm9vdC5nZXRFbGVtZW50QnlJZCgndGhlcmFwaXN0cy1wYW5lbCcpOwogICAgICBjb25zdCBtZXNzYWdlPWRvY2tSb290LmdldEVsZW1lbnRCeUlkKCd0aGVyYXBpc3RzLW1lc3NhZ2UnKTsKICAgICAgaWYoIXRoZXJhcGlzdE1vZHVsZUVuYWJsZWQgfHwgIS9eXC9jYWxlbmRhcig/OlwvfCQpLy50ZXN0KGxvY2F0aW9uLnBhdGhuYW1lKSl7CiAgICAgICAgZG9jay5oaWRkZW49dHJ1ZTttZW51LmhpZGRlbj10cnVlO3RvZ2dsZS5zZXRBdHRyaWJ1dGUoJ2FyaWEtZXhwYW5kZWQnLCdmYWxzZScpOwogICAgICAgIGRvY2suZGF0YXNldC5wb3NpdGlvblN0YXRlPXRoZXJhcGlzdE1vZHVsZUVuYWJsZWQ/J291dHNpZGUtY2FsZW5kYXInOidkaXNhYmxlZCc7cmV0dXJuOwogICAgICB9CiAgICAgIGRvY2suaGlkZGVuPWZhbHNlOwogICAgICBjb25zdCBmYWxsYmFjaz0ocmVhc29uLHdhcm5pbmc9ZmFsc2UpPT57CiAgICAgICAgY29uc3Qgd2lkdGg9TWF0aC5tYXgoMSxNYXRoLm1pbigzMDAsaW5uZXJXaWR0aC0xNikpLHRvcD1NYXRoLm1heCg4LE1hdGgubWluKDc2LGlubmVySGVpZ2h0LTEwMCkpOwogICAgICAgIGRvY2suc3R5bGUubGVmdD1NYXRoLm1heCg4LGlubmVyV2lkdGgtd2lkdGgtOCkrJ3B4Jztkb2NrLnN0eWxlLnRvcD10b3ArJ3B4Jztkb2NrLnN0eWxlLndpZHRoPXdpZHRoKydweCc7CiAgICAgICAgZG9jay5zdHlsZS5vcGFjaXR5PScxJztkb2NrLnN0eWxlLmFsaWduSXRlbXM9",
      "J2ZsZXgtZW5kJzsKICAgICAgICBtZW51LnN0eWxlLndpZHRoPXdpZHRoKydweCc7bWVudS5zdHlsZS5tYXhIZWlnaHQ9TWF0aC5tYXgoODAsaW5uZXJIZWlnaHQtdG9wLTUwKSsncHgnOwogICAgICAgIGRvY2suZGF0YXNldC5wb3NpdGlvblN0YXRlPXJlYXNvbjsKICAgICAgICBpZih3YXJuaW5nKXt0b2dnbGUudGl0bGU9dGhlcmFwaXN0QW5jaG9yV2FybmluZztpZighbWVzc2FnZS50ZXh0Q29udGVudCltZXNzYWdlLnRleHRDb250ZW50PXRoZXJhcGlzdEFuY2hvcldhcm5pbmc7fQogICAgICAgIGVsc2V7dG9nZ2xlLnJlbW92ZUF0dHJpYnV0ZSgndGl0bGUnKTtpZihtZXNzYWdlLnRleHRDb250ZW50PT09dGhlcmFwaXN0QW5jaG9yV2FybmluZyltZXNzYWdlLnRleHRDb250ZW50PScnO30KICAgICAgfTsKICAgICAgdHJ5IHsKICAgICAgICBjb25zdCBmaWVsZHM9dGhlcmFwaXN0RG9ja0ZpZWxkcygpLG1pc3Npbmc9ZmllbGRzLmxlbmd0aCE9PTE7CiAgICAgICAgZG9jay5kYXRhc2V0LmFuY2hvckNvdW50PVN0cmluZyhmaWVsZHMubGVuZ3RoKTtkb2NrLmRhdGFzZXQuYW5jaG9yTWlzc2luZz1TdHJpbmcobWlzc2luZyk7CiAgICAgICAgaWYobWlzc2luZyl7ZmFsbGJhY2soJ2ZhbGxiYWNrLW1pc3NpbmcnLHRydWUpO3JldHVybjt9CiAgICAgICAgY29uc3QgZmllbGQ9ZmllbGRzWzBdLGJveD1maWVsZC5nZXRCb3VuZGluZ0NsaWVudFJlY3QoKSxjb21ibz1maWVsZC5xdWVyeVNlbGVjdG9yKCdbcm9sZT0iY29tYm9ib3giXScpOwogICAgICAgIGlm",
      "KCFib3h8fGJveC5ib3R0b208MHx8Ym94LmJvdHRvbT5pbm5lckhlaWdodC0zNXx8Ym94LnJpZ2h0PD0wfHxib3gubGVmdD49aW5uZXJXaWR0aHx8Y29tYm8/LmdldEF0dHJpYnV0ZSgnYXJpYS1leHBhbmRlZCcpPT09J3RydWUnKXsKICAgICAgICAgIGZhbGxiYWNrKCdmYWxsYmFjay1vZmZzY3JlZW4tb3ItbWVudS1vcGVuJyk7cmV0dXJuOwogICAgICAgIH0KICAgICAgICB0b2dnbGUucmVtb3ZlQXR0cmlidXRlKCd0aXRsZScpO2lmKG1lc3NhZ2UudGV4dENvbnRlbnQ9PT10aGVyYXBpc3RBbmNob3JXYXJuaW5nKW1lc3NhZ2UudGV4dENvbnRlbnQ9Jyc7CiAgICAgICAgY29uc3Qgd2lkdGg9TWF0aC5tYXgoMSxNYXRoLm1pbihNYXRoLm1heCgxODAsYm94LndpZHRoKSxpbm5lcldpZHRoLTE2KSksbGVmdD1NYXRoLm1heCg4LE1hdGgubWluKGJveC5sZWZ0LGlubmVyV2lkdGgtd2lkdGgtOCkpOwogICAgICAgIGRvY2suc3R5bGUubGVmdD1sZWZ0KydweCc7ZG9jay5zdHlsZS50b3A9KGJveC5ib3R0b20rNCkrJ3B4Jztkb2NrLnN0eWxlLndpZHRoPXdpZHRoKydweCc7CiAgICAgICAgZG9jay5zdHlsZS5hbGlnbkl0ZW1zPSdmbGV4LXN0YXJ0JzttZW51LnN0eWxlLndpZHRoPU1hdGgubWF4KDEsTWF0aC5taW4oMzAwLGlubmVyV2lkdGgtbGVmdC04KSkrJ3B4JzsKICAgICAgICBtZW51LnN0eWxlLm1heEhlaWdodD1NYXRoLm1heCg4MCxpbm5lckhlaWdodC1ib3guYm90dG9tLTYwKSsncHgnO2RvY2suc3R5bGUub3BhY2l0eT0nJztkb2NrLmRhdGFzZXQu",
      "cG9zaXRpb25TdGF0ZT0nYW5jaG9yZWQnOwogICAgICB9IGNhdGNoIChfKSB7ZG9jay5kYXRhc2V0LmFuY2hvck1pc3Npbmc9J3RydWUnO2ZhbGxiYWNrKCdmYWxsYmFjay1lcnJvcicsdHJ1ZSk7fQogICAgfQogICAgd2luZG93LmFkZEV2ZW50TGlzdGVuZXIoJ3Jlc2l6ZScscG9zaXRpb25UaGVyYXBpc3REb2NrKTsKICAgIHdpbmRvdy5hZGRFdmVudExpc3RlbmVyKCdzY3JvbGwnLHBvc2l0aW9uVGhlcmFwaXN0RG9jayx0cnVlKTsKICAgIGNvbnN0IGRvY2tPYnNlcnZlcj1uZXcgUmVzaXplT2JzZXJ2ZXIocG9zaXRpb25UaGVyYXBpc3REb2NrKTsKICAgIGRvY2tPYnNlcnZlci5vYnNlcnZlKGRvY3VtZW50LmRvY3VtZW50RWxlbWVudCk7CiAgICBsZXQgYW5jaG9yUXVldWVkPWZhbHNlO25ldyBNdXRhdGlvbk9ic2VydmVyKCgpPT57aWYoIWFuY2hvclF1ZXVlZCl7YW5jaG9yUXVldWVkPXRydWU7cmVxdWVzdEFuaW1hdGlvbkZyYW1lKCgpPT57YW5jaG9yUXVldWVkPWZhbHNlO3Bvc2l0aW9uVGhlcmFwaXN0RG9jaygpO30pO319KS5vYnNlcnZlKGRvY3VtZW50LmRvY3VtZW50RWxlbWVudCx7c3VidHJlZTp0cnVlLGNoaWxkTGlzdDp0cnVlLGF0dHJpYnV0ZXM6dHJ1ZSxhdHRyaWJ1dGVGaWx0ZXI6WydhcmlhLWV4cGFuZGVkJywnYXJpYS1oaWRkZW4nLCdoaWRkZW4nXX0pOwogICAgcG9zaXRpb25UaGVyYXBpc3REb2NrKCk7CiAgICBlbCgnZnJvbScpLnZhbHVlID0gcGFydHMoRGF0ZS5ub3coKSkuZGF0ZTsKICAgIGxldCBwcmV2aWV3U2VxdWVuY2Ug",
      "PSAwOwogICAgYXN5bmMgZnVuY3Rpb24gb3BlblNsb3RQcmV2aWV3KHNsb3QsIHJldHVybkZvY3VzKSB7CiAgICAgIGNvbnN0IHNlcXVlbmNlID0gKytwcmV2aWV3U2VxdWVuY2UsIHByZXZpb3VzRm9jdXMgPSByZXR1cm5Gb2N1cyB8fCByb290LmFjdGl2ZUVsZW1lbnQ7CiAgICAgIGNvbnN0IG9sZCA9IHJvb3QuZ2V0RWxlbWVudEJ5SWQoJ3Nsb3QtcHJldmlldycpOyBpZihvbGQpb2xkLnJlbW92ZSgpOwogICAgICBjb25zdCBvdmVybGF5ID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnZGl2Jyk7IG92ZXJsYXkuaWQ9J3Nsb3QtcHJldmlldyc7CiAgICAgIG92ZXJsYXkuc3R5bGUuY3NzVGV4dD0ncG9zaXRpb246Zml4ZWQ7aW5zZXQ6MDtiYWNrZ3JvdW5kOiMwMDA2O3otaW5kZXg6MjE0NzQ4MzY0NztkaXNwbGF5OmZsZXg7YWxpZ24taXRlbXM6Y2VudGVyO2p1c3RpZnktY29udGVudDpjZW50ZXI7cGFkZGluZzoxMnB4JzsKICAgICAgY29uc3QgZGlhbG9nPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3NlY3Rpb24nKTtkaWFsb2cuc2V0QXR0cmlidXRlKCdyb2xlJywnZGlhbG9nJyk7ZGlhbG9nLnNldEF0dHJpYnV0ZSgnYXJpYS1tb2RhbCcsJ3RydWUnKTtkaWFsb2cuc2V0QXR0cmlidXRlKCdhcmlhLWxhYmVsJywnS29udHJvbG7DrSBuw6FobGVkIHRlcm3DrW51Jyk7CiAgICAgIGRpYWxvZy5zdHlsZS5jc3NUZXh0PSdiYWNrZ3JvdW5kOndoaXRlO2NvbG9yOiMyMDM3NDM7Ym9yZGVyLXJhZGl1czoxMnB4O3dpZHRoOm1pbig2NTBweCw5NXZ3KTttYXgt",
      "aGVpZ2h0Ojkydmg7b3ZlcmZsb3c6YXV0bztwYWRkaW5nOjIwcHg7Ym94LXNoYWRvdzowIDEycHggNTBweCAjMDAwNSc7CiAgICAgIGNvbnN0IHRpdGxlPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2gyJyk7dGl0bGUudGV4dENvbnRlbnQ9J0tvbnRyb2xuw60gbsOhaGxlZCDCtyAnK3Nsb3QudGl0bGU7CiAgICAgIGNvbnN0IGNsb3NlPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2J1dHRvbicpO2Nsb3NlLnR5cGU9J2J1dHRvbic7Y2xvc2UudGV4dENvbnRlbnQ9J1phdsWZw610IG7DoWhsZWQnOwogICAgICBjb25zdCBub3RlPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3AnKTtub3RlLnNldEF0dHJpYnV0ZSgncm9sZScsJ3N0YXR1cycpO25vdGUudGV4dENvbnRlbnQ9J05hxI3DrXTDoW0gYWt0dcOhbG7DrSByb3p2cmggYSBvYnNhemVub3N0IGRuZeKApic7CiAgICAgIGNvbnN0IGNvbnRlbnQ9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnZGl2Jyk7CiAgICAgIGNvbnN0IGdvPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2J1dHRvbicpO2dvLnR5cGU9J2J1dHRvbic7Z28udGV4dENvbnRlbnQ9J090ZXbFmcOtdCB2IGthbGVuZMOhxZlpJztnby5kaXNhYmxlZD10cnVlOwogICAgICBjb25zdCBpbmZvPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3AnKTtpbmZvLnN0eWxlLmZvbnRTaXplPScxMnB4JztpbmZvLnRleHRDb250ZW50PSdQb3V6ZSBvYnNhemVub3N0IHZ5YnJhbsOpaG8gdGVyYXBldXRhLiBCZXogam1lbiBwYWNpZW50xa8uIEtvbGl6ZSBrbGllbnRh",
      "IHUgamluw71jaCB0ZXJhcGV1dMWvIG5lanNvdSBvdsSbxZllbnkuIE7DoWhsZWQgbmljIG5lcmV6ZXJ2dWplIGFuaSBuZXDFmWVkdnlwbMWIdWplIGtsaWVudGEuJzsKICAgICAgZGlhbG9nLmFwcGVuZCh0aXRsZSxjbG9zZSxub3RlLGNvbnRlbnQsaW5mbyxnbyk7b3ZlcmxheS5hcHBlbmQoZGlhbG9nKTtyb290LmFwcGVuZChvdmVybGF5KTsKICAgICAgY29uc3QgY29udHJvbGxlcj1uZXcgQWJvcnRDb250cm9sbGVyKCk7bGV0IHRpbWVyPW51bGw7CiAgICAgIGNvbnN0IGRpc21pc3M9KCk9Pntjb250cm9sbGVyLmFib3J0KCk7Y2xlYXJJbnRlcnZhbCh0aW1lcik7b3ZlcmxheS5yZW1vdmUoKTtpZihzZXF1ZW5jZT09PXByZXZpZXdTZXF1ZW5jZSlwcmV2aWV3U2VxdWVuY2UrKztwcmV2aW91c0ZvY3VzPy5mb2N1cygpO307CiAgICAgIGNsb3NlLm9uY2xpY2s9ZGlzbWlzcztvdmVybGF5Lm9uY2xpY2s9ZT0+e2lmKGUudGFyZ2V0PT09b3ZlcmxheSlkaXNtaXNzKCk7fTsKICAgICAgb3ZlcmxheS5vbmtleWRvd249ZT0+e2lmKGUua2V5PT09J0VzY2FwZScpe2Uuc3RvcFByb3BhZ2F0aW9uKCk7ZGlzbWlzcygpO31pZihlLmtleT09PSdUYWInKXtjb25zdCBidXR0b25zPVtjbG9zZSwuLi4oIWdvLmRpc2FibGVkP1tnb106W10pXTtpZihlLnNoaWZ0S2V5JiZyb290LmFjdGl2ZUVsZW1lbnQ9PT1idXR0b25zWzBdKXtlLnByZXZlbnREZWZhdWx0KCk7YnV0dG9ucy5hdCgtMSkuZm9jdXMoKTt9ZWxzZSBpZighZS5zaGlmdEtleSYmcm9vdC5hY3RpdmVFbGVt",
      "ZW50PT09YnV0dG9ucy5hdCgtMSkpe2UucHJldmVudERlZmF1bHQoKTtidXR0b25zWzBdLmZvY3VzKCk7fX19O2Nsb3NlLmZvY3VzKCk7CiAgICAgIGNvbnN0IHRpbWVvdXQ9c2V0VGltZW91dCgoKT0+Y29udHJvbGxlci5hYm9ydCgpLFRJTUVPVVRTLnByZXZpZXcpOwogICAgICB0cnkgewogICAgICAgIGlmKCFzdGF0ZS50cmFuc3BvcnQpdGhyb3cgRXJyb3IoJ05lanBydmUgb3RldsWZZXRlIGthbGVuZMOhxZkgRnl6aW9udSBwcm8gbmHEjXRlbsOtIHDFmWlobMOhxaFlbsOtLicpOwogICAgICAgIGNvbnN0IGNoYW5nZXM9c3RhdGUuY2hhbmdlcyxsb2FkZWQ9RGF0ZS5ub3coKSxhdXRoPXN0YXRlLnRyYW5zcG9ydCxkYXRlPXBhcnRzKHNsb3Quc3RhcnQpLmRhdGU7CiAgICAgICAgY29uc3QgcmVzb3VyY2VzPWFycmF5T2YoYXdhaXQgcmVhZEFwaSgnaHR0cHM6Ly9hcGkuZnl6aW9uLmN6L3YxL2NhbGVuZGFyLXVzZXJzL3Jlc291cmNlcy8nLGF1dGgsY29udHJvbGxlci5zaWduYWwpKTsKICAgICAgICBjb25zdCByZXNvdXJjZT1yZXNvdXJjZXMuZmluZChyPT5yLmlkPT09c2xvdC5yZXNvdXJjZUlkKTtpZighcmVzb3VyY2UpdGhyb3cgRXJyb3IoJ1RlcmFwZXV0IGppxb4gbmVuw60gZG9zdHVwbsO9LicpOwogICAgICAgIGNvbnN0IHVybD1uZXcgVVJMKCdodHRwczovL2FwaS5meXppb24uY3ovdjEvY2FsZW5kYXItdXNlcnMvZXZlbnRzLycpOwogICAgICAgIHVybC5zZWFyY2hQYXJhbXMuc2V0KCdzdGFydCcsbmV3IERhdGUobG9jYWxNcyhkYXRlLCcw",
      "MDowMDowMCcpKS50b0lTT1N0cmluZygpKTt1cmwuc2VhcmNoUGFyYW1zLnNldCgnZW5kJyxuZXcgRGF0ZShsb2NhbE1zKG5leHREYXkoZGF0ZSksJzAwOjAwOjAwJykpLnRvSVNPU3RyaW5nKCkpO3VybC5zZWFyY2hQYXJhbXMuYXBwZW5kKCd1c2VyX2lkcycsc2xvdC5yZXNvdXJjZUlkKTsKICAgICAgICBjb25zdCBldmVudHM9YXZhaWxhYmlsaXR5T25seShhcnJheU9mKGF3YWl0IHJlYWRBcGkodXJsLmhyZWYsYXV0aCxjb250cm9sbGVyLnNpZ25hbCkpKTsKICAgICAgICBpZihzZXF1ZW5jZSE9PXByZXZpZXdTZXF1ZW5jZXx8IW92ZXJsYXkuaXNDb25uZWN0ZWQpcmV0dXJuOwogICAgICAgIGlmKGNoYW5nZXMhPT1zdGF0ZS5jaGFuZ2VzfHxEYXRlLm5vdygpLWxvYWRlZD49TUFYX0FHRSl0aHJvdyBFcnJvcignRGF0YSBzZSBixJtoZW0gbmHEjcOtdMOhbsOtIHptxJtuaWxhLiBPdGV2xZlldGUgbsOhaGxlZCB6bm92dS4nKTsKICAgICAgICBjb25zdCBtb2RlbD1wcmV2aWV3TW9kZWwoc2xvdCxyZXNvdXJjZSxldmVudHMsRGF0ZS5ub3coKSxwcmVmZXJlbmNlcy5pbmNsdWRlT3ZlcnRpbWUscHJlZmVyZW5jZXMpOwogICAgICAgIG5vdGUudGV4dENvbnRlbnQ9ZGF0ZSsnIMK3ICcrcGFydHMoc2xvdC5zdGFydCkudGltZS5zbGljZSgwLDUpKyfigJMnK3BhcnRzKHNsb3QuZW5kKS50aW1lLnNsaWNlKDAsNSkrJyDCtyAnKyhtb2RlbC5mcmVlPydUZXJtw61uIGplIHBvZGxlIGFrdHXDoWxuw61jaCBkYXQgdm9sbsO9Lic6J1Rlcm3DrW4gamnFviBuZW7D",
      "rSBkb3N0dXBuw70gbmVibyBqZSBtaW1vIHByYWNvdm7DrSByb3p2cmguJyk7CiAgICAgICAgbm90ZS5zdHlsZS5jb2xvcj1tb2RlbC5mcmVlPycjMTQ3MzRmJzonI2FlMzAzMCc7CiAgICAgICAgY29uc3QgaG91cnM9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgncCcpO2hvdXJzLnN0eWxlLmNzc1RleHQ9J3BhZGRpbmc6MTBweCAxMnB4O2JvcmRlcjoycHggc29saWQgIzE3NmI1MDtib3JkZXItcmFkaXVzOjZweDtiYWNrZ3JvdW5kOiNlZGY4ZjE7Y29sb3I6IzEyNGQzYTtmb250LXdlaWdodDo3MDAnOwogICAgICAgIGNvbnN0IGhvdXJUZXh0PW1zPT5tcz09PW1vZGVsLnRvPycyNDowMCc6cGFydHMobXMpLnRpbWUuc2xpY2UoMCw1KTsKICAgICAgICBob3Vycy50ZXh0Q29udGVudD0nUHJhY292bsOtIGRvYmEgwrcgJytzbG90LnRpdGxlKyc6ICcrKG1vZGVsLndvcmtpbmcubGVuZ3RoP21vZGVsLndvcmtpbmcubWFwKHBlcmlvZD0+aG91clRleHQocGVyaW9kLnN0YXJ0KSsn4oCTJytob3VyVGV4dChwZXJpb2QuZW5kKSkuam9pbignIGEgJyk6J1YgdGVudG8gZGVuIG5lbcOhIHByYWNvdm7DrSBkb2J1LicpO2NvbnRlbnQuYXBwZW5kKGhvdXJzKTsKICAgICAgICBjb25zdCBsZWdlbmQ9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgncCcpO2xlZ2VuZC5zdHlsZS5jc3NUZXh0PSdmb250LXNpemU6MTJweDtjb2xvcjojNDc1NTY5JztsZWdlbmQudGV4dENvbnRlbnQ9J1plbGVuw6kgcG96YWTDrTogcHJhY292bsOtIGRvYmEgcG9kbGUgbmFzdGF2ZW7DrSBwxZll",
      "c8SNYXPFry4gxaBlZMOpIHBvemFkw606IG1pbW8gcHJhY292bsOtIGRvYnUuIE1vZMWZZTogb2JzYXplbm8uIE9yYW7Fvm92xJs6IG9ixJtkLCBrdGVyw70gYmxva3VqZSBobGVkw6Fuw60uJztjb250ZW50LmFwcGVuZChsZWdlbmQpOwogICAgICAgIGNvbnN0IHNjcm9sbGVyPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2RpdicpO3Njcm9sbGVyLnN0eWxlLmNzc1RleHQ9J2hlaWdodDozNjBweDtvdmVyZmxvdzphdXRvO2JvcmRlcjoxcHggc29saWQgI2NiZGFkYztib3JkZXItcmFkaXVzOjhweDttYXJnaW46MTJweCAwJzsKICAgICAgICBjb25zdCB0aW1lbGluZT1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdkaXYnKTtjb25zdCB0b3RhbD0obW9kZWwudG8tbW9kZWwuZnJvbSkvTUlOO3RpbWVsaW5lLnN0eWxlLmNzc1RleHQ9J3Bvc2l0aW9uOnJlbGF0aXZlO2JhY2tncm91bmQ6I2U1ZTdlYjttYXJnaW4tbGVmdDo1MnB4O2hlaWdodDonK3RvdGFsKydweCc7c2Nyb2xsZXIuYXBwZW5kKHRpbWVsaW5lKTtjb250ZW50LmFwcGVuZChzY3JvbGxlcik7CiAgICAgICAgZm9yKGNvbnN0IHBlcmlvZCBvZiBtb2RlbC53b3JraW5nKXtjb25zdCBzaGFkZT1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdkaXYnKTtzaGFkZS5zdHlsZS5jc3NUZXh0PSdwb3NpdGlvbjphYnNvbHV0ZTtsZWZ0OjA7cmlnaHQ6MDtiYWNrZ3JvdW5kOiNlZGY4ZjE7dG9wOicrKChwZXJpb2Quc3RhcnQtbW9kZWwuZnJvbSkvTUlOKSsncHg7aGVpZ2h0OicrKChwZXJpb2QuZW5kLXBlcmlvZC5z",
      "dGFydCkvTUlOKSsncHgnO3RpbWVsaW5lLmFwcGVuZChzaGFkZSk7fQogICAgICAgIGZvcihsZXQgdD1tb2RlbC5mcm9tO3Q8bW9kZWwudG87dCs9MzAqTUlOKXtjb25zdCBsaW5lPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2RpdicpO2xpbmUuc3R5bGUuY3NzVGV4dD0ncG9zaXRpb246YWJzb2x1dGU7bGVmdDowO3JpZ2h0OjA7Ym9yZGVyLXRvcDoxcHggc29saWQgI2U0ZTllYjt0b3A6JysoKHQtbW9kZWwuZnJvbSkvTUlOKSsncHgnO2NvbnN0IGxhYmVsPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3NwYW4nKTtsYWJlbC5zdHlsZS5jc3NUZXh0PSdwb3NpdGlvbjphYnNvbHV0ZTtsZWZ0Oi00OHB4O3RvcDowO2ZvbnQtc2l6ZToxMXB4JztsYWJlbC50ZXh0Q29udGVudD1wYXJ0cyh0KS50aW1lLnNsaWNlKDAsNSk7bGluZS5hcHBlbmQobGFiZWwpO3RpbWVsaW5lLmFwcGVuZChsaW5lKTt9CiAgICAgICAgZnVuY3Rpb24gYmxvY2soc3RhcnQsZW5kLGxhYmVsLGNvbG9yLGxlZnQscmlnaHQpe2NvbnN0IGI9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnZGl2Jyk7Yi5zdHlsZS5jc3NUZXh0PSdwb3NpdGlvbjphYnNvbHV0ZTtvdmVyZmxvdzpoaWRkZW47Ym9yZGVyOjFweCBzb2xpZCAjNTc3Yjg2O2JvcmRlci1yYWRpdXM6NHB4O3BhZGRpbmc6M3B4O2ZvbnQtc2l6ZToxMnB4O3RvcDonKygoc3RhcnQtbW9kZWwuZnJvbSkvTUlOKSsncHg7aGVpZ2h0OicrKChlbmQtc3RhcnQpL01JTikrJ3B4O2JhY2tncm91bmQ6Jytjb2xvcisnO2xlZnQ6JytsZWZ0Kyc7cmln",
      "aHQ6JytyaWdodDtiLnRleHRDb250ZW50PWxhYmVsKycgJytwYXJ0cyhzdGFydCkudGltZS5zbGljZSgwLDUpKyfigJMnK3BhcnRzKGVuZCkudGltZS5zbGljZSgwLDUpO3RpbWVsaW5lLmFwcGVuZChiKTt9CiAgICAgICAgZm9yKGNvbnN0IGV2ZW50IG9mIG1vZGVsLmJ1c3kpYmxvY2soZXZlbnQuc3RhcnQsZXZlbnQuZW5kLGV2ZW50Lm1lZXRpbmdUaXRsZXx8IChldmVudC5pc0x1bmNoPydPYsSbZCc6J09ic2F6ZW5vJyksZXZlbnQubWVldGluZ1RpdGxlPycjZjFkOGZmJzpldmVudC5pc0x1bmNoPycjZmZlMGIyJzonI2RjZTlmMScsJzRweCcsJzQ4JScpOwogICAgICAgIGJsb2NrKHNsb3Quc3RhcnQsc2xvdC5lbmQsJ07DoXZyaCcsbW9kZWwuZnJlZT8nI2M4ZjRkYic6JyNmZmQyZDInLCc1NCUnLCc0cHgnKTtzY3JvbGxlci5zY3JvbGxUb3A9TWF0aC5tYXgoMCwoc2xvdC5zdGFydC1tb2RlbC5mcm9tKS9NSU4tMTAwKTsKICAgICAgICBmb3IoY29uc3QgcGVyaW9kIG9mIG1vZGVsLndvcmtpbmcpewogICAgICAgICAgZm9yKGNvbnN0IFt0aW1lLGxhYmVsLGlzU3RhcnRdIG9mIFtbcGVyaW9kLnN0YXJ0LCdaYcSNw6F0ZWsgcHJhY292bsOtIGRvYnknLHRydWVdLFtwZXJpb2QuZW5kLCdLb25lYyBwcmFjb3Zuw60gZG9ieScsZmFsc2VdXSl7CiAgICAgICAgICAgIGNvbnN0IGJvdW5kYXJ5PWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2RpdicpO2JvdW5kYXJ5LnN0eWxlLmNzc1RleHQ9J3Bvc2l0aW9uOmFic29sdXRlO2xlZnQ6MDtyaWdodDowO2JvcmRl",
      "ci10b3A6M3B4IHNvbGlkICMxNzZiNTA7ei1pbmRleDozO3BvaW50ZXItZXZlbnRzOm5vbmU7dG9wOicrKCh0aW1lLW1vZGVsLmZyb20pL01JTikrJ3B4JzsKICAgICAgICAgICAgY29uc3QgY2FwdGlvbj1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdzcGFuJyk7Y2FwdGlvbi5zdHlsZS5jc3NUZXh0PSdwb3NpdGlvbjphYnNvbHV0ZTtyaWdodDoycHg7cGFkZGluZzoycHggNnB4O2JhY2tncm91bmQ6IzE3NmI1MDtjb2xvcjp3aGl0ZTtmb250LXNpemU6MTJweDtmb250LXdlaWdodDo3MDA7Ym9yZGVyLXJhZGl1czozcHg7JysoaXNTdGFydCYmdGltZT5tb2RlbC5mcm9tfHx0aW1lPT09bW9kZWwudG8/J2JvdHRvbTozcHgnOid0b3A6MXB4Jyk7CiAgICAgICAgICAgIGNhcHRpb24udGV4dENvbnRlbnQ9bGFiZWwrJyAnK2hvdXJUZXh0KHRpbWUpO2JvdW5kYXJ5LmFwcGVuZChjYXB0aW9uKTt0aW1lbGluZS5hcHBlbmQoYm91bmRhcnkpOwogICAgICAgICAgfQogICAgICAgIH0KICAgICAgICBnby5kaXNhYmxlZD0hbW9kZWwuZnJlZTsKICAgICAgICB0aW1lcj1zZXRJbnRlcnZhbCgoKT0+e2lmKGNoYW5nZXMhPT1zdGF0ZS5jaGFuZ2VzfHxEYXRlLm5vdygpLWxvYWRlZD49TUFYX0FHRSl7Z28uZGlzYWJsZWQ9dHJ1ZTtub3RlLnN0eWxlLmNvbG9yPScjYWUzMDMwJztub3RlLnRleHRDb250ZW50PSdOw6FobGVkIGppxb4gbmVuw60gYWt0dcOhbG7DrS4gWmF2xZlldGUgamVqIGEgb3RldsWZZXRlIHpub3Z1Lic7Y2xlYXJJbnRlcnZhbCh0aW1lcik7fX0sNTAw",
      "KTsKICAgICAgICBnby5vbmNsaWNrPWFzeW5jKCk9PntpZihjaGFuZ2VzIT09c3RhdGUuY2hhbmdlc3x8RGF0ZS5ub3coKS1sb2FkZWQ+PU1BWF9BR0Upe2dvLmRpc2FibGVkPXRydWU7bm90ZS50ZXh0Q29udGVudD0nRGF0YSB6YXN0YXJhbGEuIE90ZXbFmWV0ZSBuw6FobGVkIHpub3Z1Lic7cmV0dXJuO31kaXNtaXNzKCk7bmF2aWdhdGluZz10cnVlO3JlbmRlcigpO3RyeXtlbCgnbmF2aWdhdGlvbicpLnRleHRDb250ZW50PWF3YWl0IG5hdmlnYXRlVG9TbG90KHNsb3Qsc2xvdC5yZXNvdXJjZUlkKTt9Y2F0Y2goZSl7ZWwoJ25hdmlnYXRpb24nKS50ZXh0Q29udGVudD1lLm1lc3NhZ2U7fWZpbmFsbHl7bmF2aWdhdGluZz1mYWxzZTtyZW5kZXIoKTt9fTsKICAgICAgfSBjYXRjaChlKXtpZihzZXF1ZW5jZT09PXByZXZpZXdTZXF1ZW5jZSYmb3ZlcmxheS5pc0Nvbm5lY3RlZClub3RlLnRleHRDb250ZW50PSdOw6FobGVkIG5lbHplIG92xJvFmWl0OiAnKyhjb250cm9sbGVyLnNpZ25hbC5hYm9ydGVkPydOYcSNw610w6Fuw60gYnlsbyB6cnXFoWVubyBuZWJvIHZ5cHLFoWVsIMSNYXMuJzplLm1lc3NhZ2UpO30KICAgICAgZmluYWxseXtjbGVhclRpbWVvdXQodGltZW91dCk7fQogICAgfQogICAgY29uc3QgY2xlYXIgPSAoKSA9PiB7IGVsKCdyZXN1bHRzJykucmVwbGFjZUNoaWxkcmVuKCk7IGVsKCdtZXNzYWdlJykudGV4dENvbnRlbnQgPSAnJzsgZWwoJ3NuYXBzaG90JykudGV4dENvbnRlbnQgPSAnJzsgZWwoJ25hdmlnYXRpb24nKS50ZXh0Q29udGVu",
      "dCA9ICcnOyB9OwogICAgbGV0IG5hdmlnYXRpbmcgPSBmYWxzZSwgcHJlcGFyYXRpb25Db250cm9sbGVyPW51bGw7CiAgICBjb25zdCBTRVRUSU5HU19LRVkgPSAnZnl6aW9uLWZyZWUtc2xvdHMtaGlkZGVuLXRoZXJhcGlzdHMtdjEnOwogICAgbGV0IHNldHRpbmdzRXJyb3IgPSAnJzsKICAgIGNvbnN0IHBlcm1hbmVudGx5SGlkZGVuID0gbmV3IFNldCgpOwogICAgdHJ5IHsKICAgICAgY29uc3Qgc3RvcmVkID0gSlNPTi5wYXJzZShsb2NhbFN0b3JhZ2UuZ2V0SXRlbShTRVRUSU5HU19LRVkpIHx8ICdbXScpOwogICAgICBpZiAoIUFycmF5LmlzQXJyYXkoc3RvcmVkKSB8fCBzdG9yZWQuc29tZShpZCA9PiB0eXBlb2YgaWQgIT09ICdzdHJpbmcnKSkgdGhyb3cgRXJyb3IoJ05lcGxhdG7DqSB1bG/FvmVuw6kgbmFzdGF2ZW7DrS4nKTsKICAgICAgZm9yIChjb25zdCBpZCBvZiBzdG9yZWQpIHBlcm1hbmVudGx5SGlkZGVuLmFkZChpZCk7CiAgICB9IGNhdGNoIChfKSB7IHNldHRpbmdzRXJyb3IgPSAnVWxvxb5lbsOpIG5hc3RhdmVuw60gbmVsemUgcMWZZcSNw61zdC4gWmtvbnRyb2x1anRlIHbDvWLEm3IgdGVyYXBldXTFry4nOyB9CiAgICBjb25zdCBzZXR0aW5nc0lucHV0cyA9IG5ldyBNYXAoKTsKICAgIGxldCBzZXR0aW5nc0tleSA9IG51bGw7CiAgICBmdW5jdGlvbiBzYXZlU2V0dGluZ3MoKSB7CiAgICAgIHRyeSB7CiAgICAgICAgbG9jYWxTdG9yYWdlLnNldEl0ZW0oU0VUVElOR1NfS0VZLCBKU09OLnN0cmluZ2lmeShbLi4ucGVybWFuZW50bHlI",
      "aWRkZW5dKSk7CiAgICAgICAgc2V0dGluZ3NFcnJvciA9ICdOYXN0YXZlbsOtIHVsb8W+ZW5vLic7CiAgICAgIH0gY2F0Y2ggKF8pIHsgc2V0dGluZ3NFcnJvciA9ICdQcm9obMOtxb5lxI0gbmVwb3ZvbGlsIHVsb8W+ZW7DrS4gVsO9YsSbciBwbGF0w60gamVuIGRvIG9ibm92ZW7DrSBzdHLDoW5reS4nOyB9CiAgICAgIGNsZWFyKCk7IHJlc3VsdExvYWRlZCA9IG51bGw7IHNlbGVjdGlvbktleSA9IG51bGw7IHJlbmRlcigpOwogICAgfQogICAgY29uc3QgU0VMRUNUSU9OX0tFWT0nZnl6aW9uLXBsdXMtdGhlcmFwaXN0LXNlbGVjdGlvbi12MSc7CiAgICBjb25zdCBleGNsdWRlZCA9IG5ldyBTZXQoKTsKICAgIGxldCByZW1lbWJlcmVkVGhlcmFwaXN0PSdfX2FsbF9fJzsKICAgIHRyeXsKICAgICAgY29uc3Qgc2F2ZWQ9SlNPTi5wYXJzZShsb2NhbFN0b3JhZ2UuZ2V0SXRlbShTRUxFQ1RJT05fS0VZKXx8J251bGwnKTsKICAgICAgaWYoc2F2ZWQmJkFycmF5LmlzQXJyYXkoc2F2ZWQuZXhjbHVkZWQpJiZzYXZlZC5leGNsdWRlZC5ldmVyeShpZD0+dHlwZW9mIGlkPT09J3N0cmluZycpJiZ0eXBlb2Ygc2F2ZWQuc2VsZWN0ZWQ9PT0nc3RyaW5nJyl7CiAgICAgICAgc2F2ZWQuZXhjbHVkZWQuZm9yRWFjaChpZD0+ZXhjbHVkZWQuYWRkKGlkKSk7cmVtZW1iZXJlZFRoZXJhcGlzdD1zYXZlZC5zZWxlY3RlZDsKICAgICAgfQogICAgfWNhdGNoKF8pe30KICAgIGZ1bmN0aW9uIHNhdmVUaGVyYXBpc3RTZWxlY3Rpb24oKXsKICAgICAgcmVtZW1iZXJlZFRoZXJh",
      "cGlzdD1lbCgndGhlcmFwaXN0JykudmFsdWV8fHJlbWVtYmVyZWRUaGVyYXBpc3Q7CiAgICAgIHRyeXtsb2NhbFN0b3JhZ2Uuc2V0SXRlbShTRUxFQ1RJT05fS0VZLEpTT04uc3RyaW5naWZ5KHtzZWxlY3RlZDpyZW1lbWJlcmVkVGhlcmFwaXN0LGV4Y2x1ZGVkOlsuLi5leGNsdWRlZF19KSk7fQogICAgICBjYXRjaChfKXtlbCgnbmF2aWdhdGlvbicpLnRleHRDb250ZW50PSdWw71ixJtyIHRlcmFwZXV0xa8gbmVsemUgdWxvxb5pdC4gUHJvaGzDrcW+ZcSNIG5lcG92b2xpbCB6w6FwaXMuJzt9CiAgICB9CiAgICBjb25zdCBjaGVja2JveGVzID0gbmV3IE1hcCgpOwogICAgbGV0IHNlbGVjdGlvbktleSA9IG51bGw7CiAgICBsZXQgc2VhcmNoaW5nID0gZmFsc2UsIGNvbnRyb2xsZXIgPSBudWxsLCByZXN1bHRMb2FkZWQgPSBudWxsLCBwcm9ncmVzc1RleHQgPSAnJzsKICAgIGxldCByZXN1bHRDaGFuZ2VzID0gMDsKICAgIGxldCBwbHVzTWVzc2FnZT0nJzsKICAgIGxldCBwcmVmZXJlbmNlcz17Li4uUExVU19ERUZBVUxUU307CiAgICB0cnkgewogICAgICBjb25zdCByZWNvdmVyZWQ9cmVjb3ZlclN0b3JlZFByZWZlcmVuY2VzKGxvY2FsU3RvcmFnZS5nZXRJdGVtKFBMVVNfS0VZKXx8J3t9Jyk7CiAgICAgIHByZWZlcmVuY2VzPXJlY292ZXJlZC5zZXR0aW5ncztwbHVzTWVzc2FnZT1yZWNvdmVyZWQud2FybmluZzsKICAgIH0KICAgIGNhdGNoKF8pe3BsdXNNZXNzYWdlPSdOYXN0YXZlbsOtIEZ5emlvbisgbmVsemUgcMWZZcSNw61zdDsgcG91xb7DrXbD",
      "oW0gdsO9Y2hvesOtIGhvZG5vdHkuJzt9CiAgICB1cGRhdGVBY3RpdmVNZWV0aW5ncyhwcmVmZXJlbmNlcy5tZWV0aW5nQmxvY2tzKTsKICAgIGlmKHBsdXNNZXNzYWdlKWVsKCdwbHVzLW1lc3NhZ2UnKS50ZXh0Q29udGVudD1wbHVzTWVzc2FnZTsKICAgIC8vIEplZG5vcsOhem92w70gbsOhdnJhdCBuYSBwxa92b2Ruw60gbcOtc3RvIHDFmWkgYWt0dWFsaXphY2k7IGRhbMWhw60gcnXEjW7DrSBwxZllc3VueSB6xa9zdMOhdmFqw60gbW/Fvm7DqS4KICAgIHRyeXsKICAgICAgaWYobG9jYWxTdG9yYWdlLmdldEl0ZW0oJ2Z5emlvbi1wbHVzLXBvc2l0aW9uLXJlc2V0LTEuOC4zJykhPT0nMScpewogICAgICAgIHByZWZlcmVuY2VzLnBvc2l0aW9uPW51bGw7CiAgICAgICAgaWYoIXBsdXNNZXNzYWdlKWxvY2FsU3RvcmFnZS5zZXRJdGVtKFBMVVNfS0VZLEpTT04uc3RyaW5naWZ5KHByZWZlcmVuY2VzKSk7CiAgICAgICAgbG9jYWxTdG9yYWdlLnNldEl0ZW0oJ2Z5emlvbi1wbHVzLXBvc2l0aW9uLXJlc2V0LTEuOC4zJywnMScpOwogICAgICB9CiAgICB9Y2F0Y2goXyl7cHJlZmVyZW5jZXMucG9zaXRpb249bnVsbDt9CiAgICBjb25zdCBhcHBlYXJhbmNlPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3N0eWxlJyk7CiAgICBhcHBlYXJhbmNlLmlkPSdmeXppb24tcGx1cy1hcHBlYXJhbmNlJzsKICAgIGRvY3VtZW50LmRvY3VtZW50RWxlbWVudC5hcHBlbmQoYXBwZWFyYW5jZSk7CiAgICBpbnN0YWxsTmVhcmVzdFZpc2l0KCgpPT5wcmVmZXJlbmNlcyk7CiAg",
      "ICBsZXQgY2FzaFF1ZXVlZD1mYWxzZTsKICAgIGZ1bmN0aW9uIHNjaGVkdWxlQ2FzaEV2ZW50cygpewogICAgICBpZihjYXNoUXVldWVkKXJldHVybjsKICAgICAgY2FzaFF1ZXVlZD10cnVlOwogICAgICByZXF1ZXN0QW5pbWF0aW9uRnJhbWUoKCk9PntjYXNoUXVldWVkPWZhbHNlO3N5bmNDYXNoRXZlbnRzKHByZWZlcmVuY2VzKTtzeW5jSW5zdXJhbmNlQ29kZXMocHJlZmVyZW5jZXMpO30pOwogICAgfQogICAgLy8gT2JzZXJ2ZSBjb250ZW50IGFuZCB0YWcgdGV4dDsgaWdub3JlIG91ciBvd24gY2xhc3MgY2hhbmdlcyB0byBhdm9pZCBmZWVkYmFjayBsb29wcy4KICAgIG5ldyBNdXRhdGlvbk9ic2VydmVyKHNjaGVkdWxlQ2FzaEV2ZW50cykub2JzZXJ2ZShkb2N1bWVudC5ib2R5LHtjaGlsZExpc3Q6dHJ1ZSxzdWJ0cmVlOnRydWUsY2hhcmFjdGVyRGF0YTp0cnVlfSk7CiAgICBsZXQgbGFzdEFwcGVhcmFuY2U9Jyc7CiAgICBmdW5jdGlvbiBhcHBseUFwcGVhcmFuY2UoKXsKICAgICAgc2NoZWR1bGVDYXNoRXZlbnRzKCk7CiAgICAgIGRvY2suZGF0YXNldC5hdXRvSGlkZT1TdHJpbmcocHJlZmVyZW5jZXMudGhlcmFwaXN0QXV0b0hpZGUpOwogICAgICBjb25zdCBjc3M9bWFrZUFwcGVhcmFuY2UocHJlZmVyZW5jZXMsbG9jYXRpb24uaHJlZik7CiAgICAgIGlmKGNzcyE9PWxhc3RBcHBlYXJhbmNlKXthcHBlYXJhbmNlLnRleHRDb250ZW50PWNzcztsYXN0QXBwZWFyYW5jZT1jc3M7fQogICAgfQogICAgZnVuY3Rpb24gc3luY1ByZWZlcmVuY2VDb250",
      "cm9scygpewogICAgICBmb3IoY29uc3Qga2V5IG9mIFsnbmVhcmVzdFZpc2l0Jywndm91Y2hlckNvdW50ZXInLCd0aGVyYXBpc3RBdXRvSGlkZScsJ2NhbGVuZGFyV2Vla0xhYmVsJywnaW5jbHVkZU92ZXJ0aW1lJywnc2VyaWVzTW9kdWxlJywndGhlcmFwaXN0c01vZHVsZScsJ2Jvb2tpbmdNb2R1bGUnLCdoaWRlTmF0aXZlVmlzaXRCdXR0b24nLCdzaG93UHJlcGFyYXRpb25NZXNzYWdlcycsJ2NvbnRyYXN0JywnaGlkZVBvcHVwJywndGltZUxhYmVscycsJ2hpZGVWaXNpdFN0YXR1cycsJ2luc3VyYW5jZUNvZGVzJywnaGF0Y2gnLCdjYXNoSGlnaGxpZ2h0J10pIGVsKCdwbHVzLScra2V5KS5jaGVja2VkPXByZWZlcmVuY2VzW2tleV07CiAgICAgIGZvcihjb25zdCBrZXkgb2YgWydvZmZDb2xvcicsJ2hhdGNoQ29sb3InLCdjYXNoQ29sb3InLCdkdXJhdGlvbicsJ2RheXMnXSkgZWwoa2V5PT09J2RheXMnPydkYXlzJzoncGx1cy0nK2tleSkudmFsdWU9U3RyaW5nKHByZWZlcmVuY2VzW2tleV0pOwogICAgICBlbCgnZmlyc3Qtd2l0aGluNDAnKS5jaGVja2VkPXByZWZlcmVuY2VzLmZpcnN0V2l0aGluNDA7CiAgICAgIGVsKCdzZXJpZXMtY291bnQnKS52YWx1ZT1TdHJpbmcocHJlZmVyZW5jZXMuc2VyaWVzQ291bnQpO2VsKCdzZXJpZXMtc2luZ2xlJykuY2hlY2tlZD1wcmVmZXJlbmNlcy5zZXJpZXNTaW5nbGU7CiAgICAgIHRoZXJhcGlzdE1vZHVsZUVuYWJsZWQ9cHJlZmVyZW5jZXMudGhlcmFwaXN0c01vZHVsZTtwb3NpdGlvblRoZXJhcGlzdERvY2so",
      "KTsKICAgIH0KICAgIGZ1bmN0aW9uIHBlcnNpc3RQcmVmZXJlbmNlcygpewogICAgICB0cnl7bG9jYWxTdG9yYWdlLnNldEl0ZW0oUExVU19LRVksSlNPTi5zdHJpbmdpZnkocHJlZmVyZW5jZXMpKTtwbHVzTWVzc2FnZT0nTmFzdGF2ZW7DrSBGeXppb24rIHVsb8W+ZW5vLic7fQogICAgICBjYXRjaChfKXtwbHVzTWVzc2FnZT0nTmFzdGF2ZW7DrSBuZWx6ZSB1bG/Fvml0LiBabcSbbnkgcGxhdMOtIHBvdXplIGRvIG9ibm92ZW7DrSBzdHLDoW5reS4nO30KICAgICAgdXBkYXRlQWN0aXZlTWVldGluZ3MocHJlZmVyZW5jZXMubWVldGluZ0Jsb2Nrcyk7CiAgICAgIGVsKCdwbHVzLW1lc3NhZ2UnKS50ZXh0Q29udGVudD1wbHVzTWVzc2FnZTsKICAgICAgdGhlcmFwaXN0TW9kdWxlRW5hYmxlZD1wcmVmZXJlbmNlcy50aGVyYXBpc3RzTW9kdWxlO3Bvc2l0aW9uVGhlcmFwaXN0RG9jaygpOwogICAgICBhcHBseUFwcGVhcmFuY2UoKTsKICAgIH0KICAgIHN5bmNQcmVmZXJlbmNlQ29udHJvbHMoKTsKICAgIGVsKCdkdXJhdGlvbicpLnZhbHVlPVN0cmluZyhwcmVmZXJlbmNlcy5kdXJhdGlvbik7ZWwoJ2RheXMnKS52YWx1ZT1TdHJpbmcocHJlZmVyZW5jZXMuZGF5cyk7CiAgICBhcHBseUFwcGVhcmFuY2UoKTsKICAgIGZvcihjb25zdCBrZXkgb2YgWyduZWFyZXN0VmlzaXQnLCd2b3VjaGVyQ291bnRlcicsJ3RoZXJhcGlzdEF1dG9IaWRlJywnY2FsZW5kYXJXZWVrTGFiZWwnLCdpbmNsdWRlT3ZlcnRpbWUnLCdzZXJpZXNNb2R1bGUnLCd0aGVyYXBpc3RzTW9k",
      "dWxlJywnYm9va2luZ01vZHVsZScsJ2hpZGVOYXRpdmVWaXNpdEJ1dHRvbicsJ3Nob3dQcmVwYXJhdGlvbk1lc3NhZ2VzJywnY29udHJhc3QnLCdoaWRlUG9wdXAnLCd0aW1lTGFiZWxzJywnaGlkZVZpc2l0U3RhdHVzJywnaW5zdXJhbmNlQ29kZXMnLCdoYXRjaCcsJ2Nhc2hIaWdobGlnaHQnLCdvZmZDb2xvcicsJ2hhdGNoQ29sb3InLCdjYXNoQ29sb3InLCdkdXJhdGlvbicsJ2RheXMnXSl7CiAgICAgIGVsKGtleT09PSdkYXlzJz8nZGF5cyc6J3BsdXMtJytrZXkpLm9uY2hhbmdlPSgpPT57CiAgICAgICAgdHJ5ewogICAgICAgICAgbGV0IHZhbHVlPWVsKGtleT09PSdkYXlzJz8nZGF5cyc6J3BsdXMtJytrZXkpLnZhbHVlOwogICAgICAgICAgaWYodHlwZW9mIFBMVVNfREVGQVVMVFNba2V5XT09PSdib29sZWFuJyl2YWx1ZT1lbCgncGx1cy0nK2tleSkuY2hlY2tlZDsKICAgICAgICAgIGlmKGtleT09PSdkdXJhdGlvbid8fGtleT09PSdkYXlzJyl2YWx1ZT1OdW1iZXIodmFsdWUpOwogICAgICAgICAgcHJlZmVyZW5jZXM9dmFsaWRhdGVQcmVmZXJlbmNlcyh7Li4ucHJlZmVyZW5jZXMsW2tleV06dmFsdWV9KTsKICAgICAgICAgIGlmKGtleT09PSdzZXJpZXNNb2R1bGUnfHxrZXk9PT0naW5jbHVkZU92ZXJ0aW1lJyl7Y2xlYXIoKTtyZXN1bHRMb2FkZWQ9bnVsbDtyZW5kZXIoKTt9CiAgICAgICAgICBpZihrZXk9PT0nYm9va2luZ01vZHVsZSd8fGtleT09PSdoaWRlTmF0aXZlVmlzaXRCdXR0b24nKXtzeW5jUGF0aWVudFRpbGUoKTtyZW5kZXIoKTt9",
      "CiAgICAgICAgICBpZihrZXk9PT0nc2hvd1ByZXBhcmF0aW9uTWVzc2FnZXMnKXJlbmRlcigpOwogICAgICAgICAgaWYoa2V5PT09J3ZvdWNoZXJDb3VudGVyJylzeW5jVmlzaXRWb3VjaGVyQ291bnRlcigpOwogICAgICAgICAgaWYoa2V5PT09J2NhbGVuZGFyV2Vla0xhYmVsJylzeW5jQ2FsZW5kYXJXZWVrTGFiZWwoKTsKICAgICAgICAgIGlmKGtleT09PSdkdXJhdGlvbid8fGtleT09PSdkYXlzJyl7ZWwoa2V5KS52YWx1ZT1TdHJpbmcodmFsdWUpO2NsZWFyKCk7cmVzdWx0TG9hZGVkPW51bGw7fQogICAgICAgICAgcGVyc2lzdFByZWZlcmVuY2VzKCk7CiAgICAgICAgfWNhdGNoKGUpe2VsKCdwbHVzLW1lc3NhZ2UnKS50ZXh0Q29udGVudD1lLm1lc3NhZ2U7c3luY1ByZWZlcmVuY2VDb250cm9scygpO30KICAgICAgfTsKICAgIH0KICAgIGVsKCdwbHVzLWV4cG9ydCcpLm9uY2xpY2s9KCk9PnsKICAgICAgY29uc3QgYm9keT17YXBwOidGeXppb24rJyxzY2hlbWE6MSx2ZXJzaW9uOlBMVVNfVkVSU0lPTixzZXR0aW5nczpwcmVmZXJlbmNlcyxoaWRkZW5UaGVyYXBpc3RJZHM6Wy4uLnBlcm1hbmVudGx5SGlkZGVuXSxtb2R1bGVTZXR0aW5nczpyZWFkTW9kdWxlU2V0dGluZ3MobG9jYWxTdG9yYWdlKX07CiAgICAgIGNvbnN0IHVybD1VUkwuY3JlYXRlT2JqZWN0VVJMKG5ldyBCbG9iKFtKU09OLnN0cmluZ2lmeShib2R5LG51bGwsMildLHt0eXBlOidhcHBsaWNhdGlvbi9qc29uJ30pKTsKICAgICAgY29uc3QgbGluaz1kb2N1bWVudC5jcmVhdGVFbGVt",
      "ZW50KCdhJyk7bGluay5ocmVmPXVybDtsaW5rLmRvd25sb2FkPSdmeXppb24tcGx1cy1uYXN0YXZlbmkuanNvbic7CiAgICAgIHJvb3QuYXBwZW5kKGxpbmspO2xpbmsuY2xpY2soKTtsaW5rLnJlbW92ZSgpO3NldFRpbWVvdXQoKCk9PlVSTC5yZXZva2VPYmplY3RVUkwodXJsKSwxMDAwKTsKICAgICAgZWwoJ3BsdXMtbWVzc2FnZScpLnRleHRDb250ZW50PSdFeHBvcnQgb2JzYWh1amUgbmFzdGF2ZW7DrSwgYmxva2FjZSBwb3JhZCBhIElEIHRlcmFwZXV0xa8sIG5pa29saXYgw7pkYWplIHBhY2llbnTFry4nOwogICAgfTsKICAgIGFzeW5jIGZ1bmN0aW9uIGltcG9ydFByZWZlcmVuY2VzKGJvZHkpewogICAgICBpZihzZWFyY2hpbmd8fG5hdmlnYXRpbmcpdGhyb3cgRXJyb3IoJ05lanBydmUgZG9rb27EjWV0ZSBobGVkw6Fuw60gbmVibyBwxZllY2hvZCBuYSB0ZXJtw61uLicpOwogICAgICBjb25zdCBidW5kbGU9dmFsaWRhdGVCdW5kbGUoYm9keSk7CiAgICAgIC8vIE9sZCBleHBvcnRzIGNhbm5vdCBhY2NpZGVudGFsbHkgY2xlYXIgbmV3bHkgY3JlYXRlZCBtZWV0aW5nIGJsb2NrcyBvciBuZXcgbW9kdWxlIHNldHRpbmdzLgogICAgICBpZighT2JqZWN0Lmhhc093bihib2R5LnNldHRpbmdzLCdtZWV0aW5nQmxvY2tzJykpYnVuZGxlLnNldHRpbmdzLm1lZXRpbmdCbG9ja3M9cHJlZmVyZW5jZXMubWVldGluZ0Jsb2NrczsKICAgICAgY29uc3QgZW50cmllcz1bW1BMVVNfS0VZLEpTT04uc3RyaW5naWZ5KGJ1bmRsZS5zZXR0aW5ncyldLFtTRVRUSU5H",
      "U19LRVksSlNPTi5zdHJpbmdpZnkoYnVuZGxlLmhpZGRlblRoZXJhcGlzdElkcyldXTsKICAgICAgaWYoYnVuZGxlLm1vZHVsZVNldHRpbmdzKWVudHJpZXMucHVzaCguLi5tb2R1bGVTZXR0aW5nRW50cmllcyhidW5kbGUubW9kdWxlU2V0dGluZ3MpKTsKICAgICAgd3JpdGVTZXR0aW5nc0F0b21pY2FsbHkobG9jYWxTdG9yYWdlLGVudHJpZXMpOwogICAgICBwcmVmZXJlbmNlcz1idW5kbGUuc2V0dGluZ3M7dXBkYXRlQWN0aXZlTWVldGluZ3MocHJlZmVyZW5jZXMubWVldGluZ0Jsb2Nrcyk7c3RhdGUuY2hhbmdlcysrO3N0YXRlLnJldmlzaW9uKys7cGVybWFuZW50bHlIaWRkZW4uY2xlYXIoKTtleGNsdWRlZC5jbGVhcigpO3NhdmVUaGVyYXBpc3RTZWxlY3Rpb24oKTsKICAgICAgZm9yKGNvbnN0IGlkIG9mIGJ1bmRsZS5oaWRkZW5UaGVyYXBpc3RJZHMpcGVybWFuZW50bHlIaWRkZW4uYWRkKGlkKTsKICAgICAgc2V0dGluZ3NLZXk9bnVsbDtzZWxlY3Rpb25LZXk9bnVsbDtjbGVhcigpO3Jlc3VsdExvYWRlZD1udWxsOwogICAgICBzeW5jUHJlZmVyZW5jZUNvbnRyb2xzKCk7ZWwoJ2R1cmF0aW9uJykudmFsdWU9U3RyaW5nKHByZWZlcmVuY2VzLmR1cmF0aW9uKTtlbCgnZGF5cycpLnZhbHVlPVN0cmluZyhwcmVmZXJlbmNlcy5kYXlzKTsKICAgICAgaWYoYnVuZGxlLm1vZHVsZVNldHRpbmdzKXdpbmRvdy5kaXNwYXRjaEV2ZW50KG5ldyBFdmVudCgnZnl6aW9uLXBsdXMtbW9kdWxlLXNldHRpbmdzLWltcG9ydGVkJykpOwogICAgICByZXN0b3JlUG9z",
      "aXRpb24oKTthcHBseUFwcGVhcmFuY2UoKTtyZW5kZXIoKTsKICAgICAgZWwoJ3BsdXMtbWVzc2FnZScpLnRleHRDb250ZW50PSdOYXN0YXZlbsOtIGJ5bG8gaW1wb3J0b3bDoW5vLiBPYm5vdnRlIHN0csOhbmt1IChDdHJsK0Y1KSwgYWJ5IHNlIG5hxI1ldGxvIGkgbmFzdGF2ZW7DrSByeWNobMOpaG8gaGxlZMOhbsOtLCBGVCBwb3VrYXrFryBhIHRpc2t1Lic7CiAgICB9CiAgICBlbCgncGx1cy1pbXBvcnQnKS5vbmNsaWNrPSgpPT5lbCgncGx1cy1maWxlJykuY2xpY2soKTsKICAgIGVsKCdwbHVzLWZpbGUnKS5vbmNoYW5nZT1hc3luYygpPT57CiAgICAgIHRyeXsKICAgICAgICBjb25zdCBmaWxlPWVsKCdwbHVzLWZpbGUnKS5maWxlc1swXTtpZighZmlsZSlyZXR1cm47CiAgICAgICAgaWYoZmlsZS5zaXplPjEwNDg1NzYpdGhyb3cgRXJyb3IoJ1NvdWJvciBuYXN0YXZlbsOtIGplIHDFmcOtbGnFoSB2ZWxrw70gKG1heGltdW0gMSBNQikuJyk7CiAgICAgICAgYXdhaXQgaW1wb3J0UHJlZmVyZW5jZXMoSlNPTi5wYXJzZShhd2FpdCBmaWxlLnRleHQoKSkpOwogICAgICB9Y2F0Y2goZSl7ZWwoJ3BsdXMtbWVzc2FnZScpLnRleHRDb250ZW50PWBJbXBvcnQgc2UgbmV6ZGHFmWlsOiAke2UubWVzc2FnZX1gO30KICAgICAgZmluYWxseXtlbCgncGx1cy1maWxlJykudmFsdWU9Jyc7fQogICAgfTsKICAgIGZ1bmN0aW9uIHJlc3RvcmVQb3NpdGlvbigpewogICAgICBpZighcHJlZmVyZW5jZXMucG9zaXRpb24pewogICAgICAgIGVsKCd3aWRnZXQnKS5zdHls",
      "ZS5sZWZ0PScyMHB4JztlbCgnd2lkZ2V0Jykuc3R5bGUudG9wPSdhdXRvJztlbCgnd2lkZ2V0Jykuc3R5bGUuYm90dG9tPScyMHB4JzsKICAgICAgICBrZWVwSW5zaWRlKGVsKCd3aWRnZXQnKSk7cmV0dXJuOwogICAgICB9CiAgICAgIGVsKCd3aWRnZXQnKS5zdHlsZS5sZWZ0PXByZWZlcmVuY2VzLnBvc2l0aW9uLngrJ3B4JztlbCgnd2lkZ2V0Jykuc3R5bGUudG9wPXByZWZlcmVuY2VzLnBvc2l0aW9uLnkrJ3B4JztlbCgnd2lkZ2V0Jykuc3R5bGUuYm90dG9tPSdhdXRvJzsKICAgICAga2VlcEluc2lkZShlbCgnd2lkZ2V0JykpOwogICAgfQogICAgcmVzdG9yZVBvc2l0aW9uKCk7CiAgICBlbCgncGx1cy1yZXNldC1wb3NpdGlvbicpLm9uY2xpY2s9KCk9PnsKICAgICAgcHJlZmVyZW5jZXMucG9zaXRpb249bnVsbDtlbCgnd2lkZ2V0Jykuc3R5bGUubGVmdD0nMjBweCc7ZWwoJ3dpZGdldCcpLnN0eWxlLnRvcD0nYXV0byc7ZWwoJ3dpZGdldCcpLnN0eWxlLmJvdHRvbT0nMjBweCc7CiAgICAgIGtlZXBJbnNpZGUoZWwoJ3dpZGdldCcpKTtwZXJzaXN0UHJlZmVyZW5jZXMoKTsKICAgIH07CgogICAgLy8gTWVldGluZ3MgZWRpdG9yOiBzYXZlIG9ubHkgZXhwbGljaXRseSBjb25maXJtZWQgb25lLW9mZiBibG9ja3MsIHJldGFpbiBuYW1lL2RhdGUvdGltZSB3aGlsZSBlZGl0aW5nLgogICAgbGV0IG1lZXRpbmdFZGl0aW5nPW51bGwsbWVldGluZ1NlbGVjdGVkPW5ldyBTZXQoKSxtZWV0aW5nUmVzb3VyY2VzU2lnbmF0dXJlPScnLG1lZXRpbmdMaXN0U2ln",
      "bmF0dXJlPScnOwogICAgY29uc3QgbWVldGluZ0lucHV0cz1bJ21lZXRpbmctdGl0bGUnLCdtZWV0aW5nLWRhdGUnLCdtZWV0aW5nLXN0YXJ0JywnbWVldGluZy1lbmQnLCdtZWV0aW5nLXNjb3BlJ107CiAgICBjb25zdCBtZWV0aW5nTXNnPW1lc3NhZ2U9PntlbCgnbWVldGluZy1tZXNzYWdlJykudGV4dENvbnRlbnQ9bWVzc2FnZTt9OwogICAgbGV0IG1lZXRpbmdTZXJ2ZXJCdXN5PWZhbHNlO2NvbnN0IG1lZXRpbmdTZXJ2ZXJTdGF0ZXM9bmV3IE1hcCgpOwogICAgZnVuY3Rpb24gbmF0aXZlUHJvZmlsZVJlYWR5KCl7cmV0dXJuICEhY3VycmVudE5hdGl2ZU1lZXRpbmdQcm9maWxlKCkmJiEhc3RhdGUudHJhbnNwb3J0O30KICAgIGZ1bmN0aW9uIHN5bmNOYXRpdmVNZWV0aW5nQ29udHJvbHMoKXsKICAgICAgaWYobmF0aXZlTWVldGluZ1RyYWluaW5nJiYhbmF0aXZlTWVldGluZ1RyYWluaW5nQWN0aXZlKCkpe25hdGl2ZU1lZXRpbmdUcmFpbmluZz1udWxsO25hdGl2ZU1lZXRpbmdUcmFpbmluZ01lc3NhZ2U9J8SMYXMgbmEgbmF1xI1lbsOtIHZ5cHLFoWVsLiBaa29udHJvbHVqdGUgbmF0aXZuw60ga2FsZW5kw6HFmSBhIHprdXN0ZSB6bm92dS4nO30KICAgICAgY29uc3QgYWN0aXZlPSEhbmF0aXZlTWVldGluZ1RyYWluaW5nQWN0aXZlKCk7CiAgICAgIGNvbnN0IHJlYWR5PW5hdGl2ZVByb2ZpbGVSZWFkeSgpLHN1bW1hcnk9ZWwoJ21lZXRpbmctbmF0aXZlLXN1bW1hcnktc3RhdGUnKTsKICAgICAgc3VtbWFyeS50ZXh0Q29udGVudD1hY3RpdmU/J8K3",
      "IG5hdcSNZW7DrSBha3Rpdm7DrSc6cmVhZHk/J8K3IHDFmWlwcmF2ZW4nOifCtyBuZW5hdcSNZW4nOwogICAgICBzdW1tYXJ5LmRhdGFzZXQuc3RhdGU9YWN0aXZlPydhY3RpdmUnOnJlYWR5PydyZWFkeSc6J21pc3NpbmcnOwogICAgICBlbCgnbWVldGluZy1uYXRpdmUtc3RhdHVzJykudGV4dENvbnRlbnQ9KGFjdGl2ZT8nTmF1xI1lbsOtIGFrdGl2bsOtLiAnOnJlYWR5PydOYXRpdm7DrSB6w6FwaXMgcMWZaXByYXZlbi4gJzonTmF0aXZuw60gesOhcGlzIHphdMOtbSBuZW7DrSBwxZlpcHJhdmVuLiAnKStuYXRpdmVNZWV0aW5nVHJhaW5pbmdNZXNzYWdlOwogICAgICBlbCgnbWVldGluZy1uYXRpdmUtbGVhcm4nKS5kaXNhYmxlZD1tZWV0aW5nU2VydmVyQnVzeXx8c2VhcmNoaW5nfHxuYXZpZ2F0aW5nfHwhc3RhdGUudHJhbnNwb3J0fHxhY3RpdmU7CiAgICAgIGVsKCdtZWV0aW5nLW5hdGl2ZS1jYW5jZWwnKS5oaWRkZW49IWFjdGl2ZTsKICAgICAgZWwoJ21lZXRpbmctbmF0aXZlLWNhbmNlbCcpLmRpc2FibGVkPW1lZXRpbmdTZXJ2ZXJCdXN5OwogICAgfQogICAgcmVkcmF3TmF0aXZlTWVldGluZ1N0YXRlPSgpPT57bWVldGluZ0xpc3RTaWduYXR1cmU9Jyc7c3luY01lZXRpbmdFZGl0b3IoKTt9OwogICAgZWwoJ21lZXRpbmctbmF0aXZlLWRpYWdub3N0aWMnKS5vbmNsaWNrPWFzeW5jKCk9PnsKICAgICAgY29uc3QgdGV4dD1KU09OLnN0cmluZ2lmeShuYXRpdmVNZWV0aW5nRGlhZ25vc3RpY3x8e3ZlcnNpb246UExVU19WRVJTSU9OLHN0YXR1czon",
      "WmF0w61tIG5lYnlsIHphY2h5Y2VuIMW+w6FkbsO9IHBvxb5hZGF2ZWsgbmEgemFsb8W+ZW7DrSBuZWJvIMO6cHJhdnUgVm9sbmEuJyxuYXVjZW5pOiEhbmF0aXZlTWVldGluZ1RyYWluaW5nQWN0aXZlKCl9LG51bGwsMik7CiAgICAgIHRyeXthd2FpdCBuYXZpZ2F0b3IuY2xpcGJvYXJkLndyaXRlVGV4dCh0ZXh0KTttZWV0aW5nTXNnKCdEaWFnbm9zdGlrYSB6a29ww61yb3bDoW5hLiBNxa/FvmV0ZSBqaSB2bG/Fvml0IGRvIGNoYXR1LiBOZW9ic2FodWplIHRva2VuLCDDumRhamUga2xpZW50xa8gYW5pIGhvZG5vdHkgcG9sw60uJyk7fQogICAgICBjYXRjaChfKXt3aW5kb3cucHJvbXB0KCdaa29ww61ydWp0ZSB0dXRvIGFub255bWl6b3Zhbm91IGRpYWdub3N0aWt1OicsdGV4dCk7fQogICAgfTsKICAgIGVsKCdtZWV0aW5nLW5hdGl2ZS1sZWFybicpLm9uY2xpY2s9YXN5bmMoKT0+ewogICAgICB0cnl7CiAgICAgICAgaWYobWVldGluZ1NlcnZlckJ1c3l8fHNlYXJjaGluZ3x8bmF2aWdhdGluZyl0aHJvdyBFcnJvcignTmVqZMWZw612IGRva29uxI1ldGUgcHJvYsOtaGFqw61jw60gYWtjaS4nKTsKICAgICAgICBpZighc3RhdGUudHJhbnNwb3J0KXRocm93IEVycm9yKCdOZWpkxZnDrXYgb3RldsWZZXRlIGthbGVuZMOhxZkuJyk7CiAgICAgICAgaWYoZWwoJ21lZXRpbmctc2NvcGUnKS52YWx1ZSE9PSdzZWxlY3RlZCd8fG1lZXRpbmdTZWxlY3RlZC5zaXplIT09MSl0aHJvdyBFcnJvcignUHJvIG5hdcSNZW7DrSB6dm9sdGUgcG91emUgamVkbm9obyB0",
      "ZXJhcGV1dGEuJyk7CiAgICAgICAgY29uc3QgaWQ9Wy4uLm1lZXRpbmdTZWxlY3RlZF1bMF07CiAgICAgICAgY29uc3QgYmxvY2s9dmFsaWRhdGVNZWV0aW5nQmxvY2tzKFt7aWQ6J25hdGl2ZS10cmFpbmluZycsdGl0bGU6J1BvcmFkYScsZGF0ZTplbCgnbWVldGluZy1kYXRlJykudmFsdWUsc3RhcnQ6ZWwoJ21lZXRpbmctc3RhcnQnKS52YWx1ZSxlbmQ6ZWwoJ21lZXRpbmctZW5kJykudmFsdWUsdGhlcmFwaXN0SWRzOltpZF19XSlbMF07CiAgICAgICAgY29uc3QgcmVzb3VyY2VzPWFycmF5T2YoYXdhaXQgcmVhZEFwaSgnaHR0cHM6Ly9hcGkuZnl6aW9uLmN6L3YxL2NhbGVuZGFyLXVzZXJzL3Jlc291cmNlcy8nLHN0YXRlLnRyYW5zcG9ydCxBYm9ydFNpZ25hbC50aW1lb3V0KDIwMDAwKSkpLm1hcChyPT4oe2lkOnIuaWQsdGl0bGU6ci50aXRsZX0pKTsKICAgICAgICBpZighcmVzb3VyY2VzLnNvbWUocj0+ci5pZD09PWlkKXx8bmF0aXZlUHJvZmlsZVNjb3BlKHJlc291cmNlcykhPT1uYXRpdmVQcm9maWxlU2NvcGUoc3RhdGUucmVzb3VyY2VzKSl0aHJvdyBFcnJvcignU2V6bmFtIHRlcmFwZXV0xa8gc2Ugem3Em25pbC4gTmHEjXTEm3RlIGthbGVuZMOhxZkgem5vdnUuJyk7CiAgICAgICAgY29uc3QgYmVmb3JlPWF3YWl0IG5hdGl2ZU1lZXRpbmdSZWFkKGJsb2NrLFtpZF0pO2lmKGJlZm9yZS5zb21lKGU9Pm5hdGl2ZU1lZXRpbmdFdmVudE1hdGNoZXMoZSxibG9jayxpZCkpKXRocm93IEVycm9yKCdOYSB0ZW50byBwxZllc27DvSB0ZXJtw61uIGpp",
      "xb4gZXhpc3R1amUgUG9yYWRhLiBWeWJlcnRlIGppbm91IHNrdXRlxI1ub3UgcG9yYWR1IHBybyBuYXXEjWVuw60uJyk7CiAgICAgICAgbmF0aXZlTWVldGluZ0RpYWdub3N0aWM9bnVsbDtuYXRpdmVNZWV0aW5nVHJhaW5pbmc9e2Jsb2NrLGlkLHJlc291cmNlcyxleHBpcmVzOkRhdGUubm93KCkrMTAqNjAwMDAscHJvY2Vzc2luZzpmYWxzZX07CiAgICAgICAgc2V0TmF0aXZlTWVldGluZ01lc3NhZ2UoJ1YgbmF0aXZuw61tIGthbGVuZMOhxZlpIHZ5dHZvxZl0ZSDDunBsbsSbIE5PVsOJIFZvbG5vIChEb3ZvbGVuw6EpLCBuaWtvbGl2IHVwcmF2aXQgZXhpc3R1asOtY8OtLiBWeXBuxJt0ZSBDZWzDvSBkZW47IFBvcGlzID0gUG9yYWRhLiBaYWRlanRlICcrYmxvY2suZGF0ZSsnICcrYmxvY2suc3RhcnQrJ+KAkycrYmxvY2suZW5kKycsICcrcmVzb3VyY2VzLmZpbmQocj0+ci5pZD09PWlkKS50aXRsZSsnLiBCZXoga2xpZW50YSBhIG9wYWtvdsOhbsOtLiBVbG/FvnRlLiDEjGFzIG5hIG5hdcSNZW7DrTogMTAgbWludXQuJyk7CiAgICAgICAgZWwoJ21lZXRpbmctbmF0aXZlLWNhbmNlbCcpLmhpZGRlbj1mYWxzZTsKICAgICAgfWNhdGNoKGUpe3NldE5hdGl2ZU1lZXRpbmdNZXNzYWdlKGUubWVzc2FnZSk7fQogICAgfTsKICAgIGVsKCdtZWV0aW5nLW5hdGl2ZS1jYW5jZWwnKS5vbmNsaWNrPSgpPT57bmF0aXZlTWVldGluZ1RyYWluaW5nPW51bGw7c2V0TmF0aXZlTWVldGluZ01lc3NhZ2UoJ05hdcSNZW7DrSB6cnXFoWVuby4gSmnFviB1bG/FvmVuw6kg",
      "bmF0aXZuw60gdWTDoWxvc3RpIHNlIG5lbcSbbsOtLicpO307CiAgICBhc3luYyBmdW5jdGlvbiBzeW5jTWVldGluZ1RvU2VydmVyKGJsb2NrKXsKICAgICAgaWYobWVldGluZ1NlcnZlckJ1c3l8fHNlYXJjaGluZ3x8bmF2aWdhdGluZ3x8cHJlcGFyYXRpb25Db250cm9sbGVyKXJldHVybjsKICAgICAgaWYoIW5hdGl2ZVByb2ZpbGVSZWFkeSgpKXsKICAgICAgICBtZWV0aW5nU2VydmVyU3RhdGVzLnNldChibG9jay5pZCwnUG91emUgbcOtc3Ruw60gYmxva2FjZSDigJMgbmF1xI10ZSBuYXRpdm7DrSB6w6FwaXMgYSBwb3RvbSBwb3XFvmlqdGUgT3bEm8WZaXQgLyB2eXR2b8WZaXQuJyk7CiAgICAgICAgbWVldGluZ0xpc3RTaWduYXR1cmU9Jyc7c3luY01lZXRpbmdFZGl0b3IoKTttZWV0aW5nTXNnKCdNw61zdG7EmyB1bG/FvmVubzogJytibG9jay5kYXRlKycgJytibG9jay5zdGFydCsn4oCTJytibG9jay5lbmQrJyDCtyAnK2NhbGVuZGFyV2Vla0xhYmVsKFtibG9jay5kYXRlXSkrJy4gTmF0aXZuw60gesOhcGlzIG5lYnlsIHByb3ZlZGVuOyBuZWpwcnZlIG5hdcSNdGUgesOhcGlzLicpO3JldHVybjsKICAgICAgfQogICAgICBjb25zdCB0YXJnZXRJZHM9YmxvY2sudGhlcmFwaXN0SWRzPT09bnVsbD9zdGF0ZS5yZXNvdXJjZXMubWFwKHI9PnIuaWQpOmJsb2NrLnRoZXJhcGlzdElkczsKICAgICAgY29uc3QgbmFtZXM9dGFyZ2V0SWRzLm1hcChpZD0+c3RhdGUucmVzb3VyY2VzLmZpbmQocj0+ci5pZD09PWlkKT8udGl0bGV8fCdOZWRvc3R1cG7DvSB0",
      "ZXJhcGV1dCcpOwogICAgICBpZighY29uZmlybSgnVnl0dm/FmWl0IG5lYm8gb3bEm8WZaXQgYmxva3Vqw61jw60gbmF0aXZuw60gdWTDoWxvc3Qg4oCeUG9yYWRh4oCcIGRuZSAnK2Jsb2NrLmRhdGUrJyAnK2Jsb2NrLnN0YXJ0KyfigJMnK2Jsb2NrLmVuZCsnIHBybyAnK25hbWVzLmxlbmd0aCsnIHRlcmFwZXV0xa8/XG4nK25hbWVzLmpvaW4oJywgJykrJ1xuRXhpc3R1asOtY8OtIG7DoXbFoXTEm3Z5IHNlIG5lenJ1xaHDrS4gU3Rlam7DoSBvdsSbxZllbsOhIFBvcmFkYSBzZSB6bm92dSBuZXZ5dHZvxZnDrS4nKSlyZXR1cm47CiAgICAgIG1lZXRpbmdTZXJ2ZXJCdXN5PXRydWU7bmF2aWdhdGluZz10cnVlO21lZXRpbmdMaXN0U2lnbmF0dXJlPScnO3N5bmNNZWV0aW5nRWRpdG9yKCk7cmVuZGVyKCk7CiAgICAgIGNvbnN0IHBhdGg9bG9jYXRpb24ucGF0aG5hbWU7CiAgICAgIHRyeXsKICAgICAgICBjb25zdCBwcm9maWxlPWN1cnJlbnROYXRpdmVNZWV0aW5nUHJvZmlsZSgpOwogICAgICAgIGNvbnN0IHJlc291cmNlcz1hcnJheU9mKGF3YWl0IHJlYWRBcGkoJ2h0dHBzOi8vYXBpLmZ5emlvbi5jei92MS9jYWxlbmRhci11c2Vycy9yZXNvdXJjZXMvJyxzdGF0ZS50cmFuc3BvcnQsQWJvcnRTaWduYWwudGltZW91dCgyMDAwMCkpKS5tYXAocj0+KHtpZDpyLmlkLHRpdGxlOnIudGl0bGV9KSk7CiAgICAgICAgY29uc3QgZ3VhcmQ9KCk9PntpZihsb2NhdGlvbi5wYXRobmFtZSE9PXBhdGh8fG5hdGl2ZVByb2ZpbGVTY29wZShzdGF0ZS5yZXNvdXJjZXMp",
      "IT09cHJvZmlsZS5zY29wZXx8bmF0aXZlUHJvZmlsZVNjb3BlKHJlc291cmNlcykhPT1wcm9maWxlLnNjb3BlKXRocm93IEVycm9yKCdLYWxlbmTDocWZIG5lYm8gcG9ib8SNa2Egc2Ugem3Em25pbHkuIFrDoXBpcyB6YXN0YXZlbi4nKTt9OwogICAgICAgIGd1YXJkKCk7CiAgICAgICAgY29uc3QgcnVuPSgpPT5zeW5jaHJvbml6ZU5hdGl2ZU1lZXRpbmcoYmxvY2sscmVzb3VyY2VzLHByb2ZpbGUsCiAgICAgICAgICBhc3luYyhiLGlkcyk9PntndWFyZCgpO2NvbnN0IHJlc3VsdD1hd2FpdCBuYXRpdmVNZWV0aW5nUmVhZChiLGlkcyk7Z3VhcmQoKTtyZXR1cm4gcmVzdWx0O30sCiAgICAgICAgICBhc3luYyByZXE9PntndWFyZCgpO3JldHVybiBuYXRpdmVNZWV0aW5nV3JpdGUocmVxKTt9LAogICAgICAgICAgKG4sdG90YWwpPT5tZWV0aW5nTXNnKCdPdsSbxZllbm8gbmEgc2VydmVydTogJytuKycvJyt0b3RhbCsnIHRlcmFwZXV0xa/igKYnKSwKICAgICAgICAgICgpPT5uZXcgUHJvbWlzZShyZXNvbHZlPT5zZXRUaW1lb3V0KHJlc29sdmUsNTAwKSkpOwogICAgICAgIGNvbnN0IHJlc3VsdD1uYXZpZ2F0b3IubG9ja3M/LnJlcXVlc3Q/YXdhaXQgbmF2aWdhdG9yLmxvY2tzLnJlcXVlc3QoJ2Z5emlvbi1wbHVzLW1lZXRpbmctd3JpdGUnLHttb2RlOidleGNsdXNpdmUnLGlmQXZhaWxhYmxlOnRydWV9LGxvY2s9PntpZighbG9jayl0aHJvdyBFcnJvcignSmluw6Ega2FydGEgcHLDoXbEmyB6YXBpc3VqZSBwb3JhZHUuIFprdXN0ZSB6bm92dSBwb3pkxJtq",
      "aS4nKTtyZXR1cm4gcnVuKCk7fSk6YXdhaXQgcnVuKCk7CiAgICAgICAgY29uc3Qgc3RhdHVzPSdTZXJ2ZXIgRnl6aW9uOiBvdsSbxZllbm8gJytyZXN1bHQudmVyaWZpZWQubGVuZ3RoKycvJytyZXN1bHQudG90YWwrJyDCtyBub3bEmyAnK3Jlc3VsdC52ZXJpZmllZC5maWx0ZXIoeD0+eC5zdGF0dXM9PT0nY3JlYXRlZCcpLmxlbmd0aCsnIMK3IGV4aXN0dWrDrWPDrSAnK3Jlc3VsdC52ZXJpZmllZC5maWx0ZXIoeD0+eC5zdGF0dXM9PT0nZXhpc3RpbmcnKS5sZW5ndGg7CiAgICAgICAgY29uc3QgZmFpbHVyZT1yZXN1bHQuZmFpbGVkLmxlbmd0aD8nIMK3IFphc3RhdmVubyB1ICcrKHJlc291cmNlcy5maW5kKHI9PnIuaWQ9PT1yZXN1bHQuZmFpbGVkWzBdLmlkKT8udGl0bGV8fCd0ZXJhcGV1dGEnKSsnOiAnK3Jlc3VsdC5mYWlsZWRbMF0ubWVzc2FnZSsnIE5lb3bEm8WZZW5vICcrKHJlc3VsdC50b3RhbC1yZXN1bHQudmVyaWZpZWQubGVuZ3RoKSsnLiBQbyBrb250cm9sZSBwb3XFvmlqdGUgT3bEm8WZaXQgLyB2eXR2b8WZaXQuJzonIMK3IG9ibm92dGUgbmF0aXZuw60ga2FsZW5kw6HFmSwgYWJ5IHNlIHVkw6Fsb3N0aSB6b2JyYXppbHkuJzsKICAgICAgICBtZWV0aW5nU2VydmVyU3RhdGVzLnNldChibG9jay5pZCxzdGF0dXMrZmFpbHVyZSk7bWVldGluZ01zZyhzdGF0dXMrZmFpbHVyZSk7CiAgICAgIH1jYXRjaChlKXttZWV0aW5nU2VydmVyU3RhdGVzLnNldChibG9jay5pZCwnTmF0aXZuw60gesOhcGlzIG5lb3bEm8WZZW46ICcrZS5tZXNzYWdl",
      "KTttZWV0aW5nTXNnKCdNw61zdG7DrSBibG9rYWNlIHrFr3N0w6F2w6EuICcrZS5tZXNzYWdlKTt9CiAgICAgIGZpbmFsbHl7bWVldGluZ1NlcnZlckJ1c3k9ZmFsc2U7bmF2aWdhdGluZz1mYWxzZTttZWV0aW5nTGlzdFNpZ25hdHVyZT0nJztyZW5kZXIoKTt9CiAgICB9CgogICAgZnVuY3Rpb24gc3luY01lZXRpbmdXZWVrKCl7CiAgICAgIGNvbnN0IGRhdGU9ZWwoJ21lZXRpbmctZGF0ZScpLnZhbHVlOwogICAgICBjb25zdCBsYWJlbD1jYWxlbmRhcldlZWtMYWJlbChbZGF0ZV0pOwogICAgICBlbCgnbWVldGluZy13ZWVrJykudGV4dENvbnRlbnQ9bGFiZWx8fCdWeWJlcnRlIGRhdHVtIHBvcmFkeSc7CiAgICB9CiAgICBmdW5jdGlvbiBzeW5jTWVldGluZ0VkaXRvcigpewogICAgICBjb25zdCBsb2NrZWQ9c2VhcmNoaW5nfHxuYXZpZ2F0aW5nfHwhIXByZXBhcmF0aW9uQ29udHJvbGxlcnx8bWVldGluZ1NlcnZlckJ1c3k7CiAgICAgIHN5bmNOYXRpdmVNZWV0aW5nQ29udHJvbHMoKTsKICAgICAgY29uc3QgbGlzdD1zdGF0ZS5yZXNvdXJjZXN8fFtdOwogICAgICBjb25zdCByZXNvdXJjZVNpZ25hdHVyZT1KU09OLnN0cmluZ2lmeShsaXN0Lm1hcChyPT5bci5pZCxyLnRpdGxlXSkpOwogICAgICBpZihyZXNvdXJjZVNpZ25hdHVyZSE9PW1lZXRpbmdSZXNvdXJjZXNTaWduYXR1cmUpewogICAgICAgIG1lZXRpbmdSZXNvdXJjZXNTaWduYXR1cmU9cmVzb3VyY2VTaWduYXR1cmU7CiAgICAgICAgY29uc3QgY29udGFpbmVyPWVsKCdtZWV0aW5nLXRoZXJh",
      "cGlzdHMnKTtjb250YWluZXIucmVwbGFjZUNoaWxkcmVuKCk7CiAgICAgICAgY29uc3QgYWxsPVsuLi5uZXcgU2V0KFsuLi5saXN0Lm1hcChyPT5yLmlkKSwuLi5tZWV0aW5nU2VsZWN0ZWRdKV07CiAgICAgICAgaWYoIWFsbC5sZW5ndGgpe2NvbnN0IHA9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgncCcpO3AuY2xhc3NOYW1lPSdtdXRlZCc7cC50ZXh0Q29udGVudD0nTmVqcHJ2ZSBvdGV2xZlldGUga2FsZW5kw6HFmSBhIG5hxI10xJt0ZSB0ZXJhcGV1dHkuJztjb250YWluZXIuYXBwZW5kKHApO30KICAgICAgICBmb3IoY29uc3QgaWQgb2YgYWxsKXsKICAgICAgICAgIGNvbnN0IHJlc291cmNlPWxpc3QuZmluZChyPT5yLmlkPT09aWQpOwogICAgICAgICAgY29uc3QgbGFiZWw9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnbGFiZWwnKSxpbnB1dD1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdpbnB1dCcpLGNhcHRpb249ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnc3BhbicpOwogICAgICAgICAgaW5wdXQudHlwZT0nY2hlY2tib3gnO2lucHV0LmRhdGFzZXQubWVldGluZ1Jlc291cmNlPWlkO2lucHV0LmNoZWNrZWQ9bWVldGluZ1NlbGVjdGVkLmhhcyhpZCk7CiAgICAgICAgICBjYXB0aW9uLnRleHRDb250ZW50PXJlc291cmNlPy50aXRsZXx8J055bsOtIG5lZG9zdHVwbsO9IHRlcmFwZXV0ICgnK2lkKycpJzsKICAgICAgICAgIGlucHV0Lm9uY2hhbmdlPSgpPT57aWYoaW5wdXQuY2hlY2tlZCltZWV0aW5nU2VsZWN0ZWQuYWRkKGlkKTtlbHNlIG1lZXRpbmdT",
      "ZWxlY3RlZC5kZWxldGUoaWQpO307CiAgICAgICAgICBsYWJlbC5hcHBlbmQoaW5wdXQsY2FwdGlvbik7Y29udGFpbmVyLmFwcGVuZChsYWJlbCk7CiAgICAgICAgfQogICAgICB9CiAgICAgIGVsKCdtZWV0aW5nLXRoZXJhcGlzdHMnKS5oaWRkZW49ZWwoJ21lZXRpbmctc2NvcGUnKS52YWx1ZSE9PSdzZWxlY3RlZCc7CiAgICAgIGZvcihjb25zdCBpZCBvZiBbLi4ubWVldGluZ0lucHV0cywnbWVldGluZy1zYXZlJywnbWVldGluZy1jYW5jZWwnLCdtZWV0aW5nLWV4cG9ydCcsJ21lZXRpbmctaW1wb3J0J10pZWwoaWQpLmRpc2FibGVkPWxvY2tlZDsKICAgICAgZm9yKGNvbnN0IGlucHV0IG9mIGVsKCdtZWV0aW5nLXRoZXJhcGlzdHMnKS5xdWVyeVNlbGVjdG9yQWxsKCdpbnB1dCcpKXtpbnB1dC5kaXNhYmxlZD1sb2NrZWQ7aW5wdXQuY2hlY2tlZD1tZWV0aW5nU2VsZWN0ZWQuaGFzKGlucHV0LmRhdGFzZXQubWVldGluZ1Jlc291cmNlKTt9CiAgICAgIGNvbnN0IHNpZ25hdHVyZT1KU09OLnN0cmluZ2lmeShbcHJlZmVyZW5jZXMubWVldGluZ0Jsb2NrcyxyZXNvdXJjZVNpZ25hdHVyZSxbLi4ubWVldGluZ1NlcnZlclN0YXRlc11dKTsKICAgICAgaWYoc2lnbmF0dXJlIT09bWVldGluZ0xpc3RTaWduYXR1cmUpewogICAgICAgIG1lZXRpbmdMaXN0U2lnbmF0dXJlPXNpZ25hdHVyZTsKICAgICAgICBjb25zdCBjb250YWluZXI9ZWwoJ21lZXRpbmctbGlzdCcpO2NvbnRhaW5lci5yZXBsYWNlQ2hpbGRyZW4oKTsKICAgICAgICBjb25zdCBibG9ja3M9Wy4u",
      "LnByZWZlcmVuY2VzLm1lZXRpbmdCbG9ja3NdLnNvcnQoKGEsYik9PihhLmRhdGUrYS5zdGFydCkubG9jYWxlQ29tcGFyZShiLmRhdGUrYi5zdGFydCkpOwogICAgICAgIGlmKCFibG9ja3MubGVuZ3RoKXtjb25zdCBwPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3AnKTtwLmNsYXNzTmFtZT0nbXV0ZWQnO3AudGV4dENvbnRlbnQ9J1phdMOtbSDFvsOhZG7DoSBibG9rYWNlLic7Y29udGFpbmVyLmFwcGVuZChwKTt9CiAgICAgICAgZm9yKGNvbnN0IGJsb2NrIG9mIGJsb2Nrcyl7CiAgICAgICAgICBjb25zdCByb3c9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnZGl2JyksdGl0bGU9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnc3Ryb25nJyksbWV0YT1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdkaXYnKSxuYW1lcz1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdkaXYnKSxhY3Rpb25zPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2RpdicpOwogICAgICAgICAgcm93LnN0eWxlLmNzc1RleHQ9J3BhZGRpbmc6MTBweCAwO2JvcmRlci1ib3R0b206MXB4IHNvbGlkICNlM2Q4ZTk7ZGlzcGxheTpncmlkO2dhcDo1cHgnOwogICAgICAgICAgdGl0bGUudGV4dENvbnRlbnQ9YmxvY2sudGl0bGU7CiAgICAgICAgICBtZXRhLnRleHRDb250ZW50PW5ldyBJbnRsLkRhdGVUaW1lRm9ybWF0KCdjcy1DWicse3RpbWVab25lOidVVEMnLGRhdGVTdHlsZTonbWVkaXVtJ30pLmZvcm1hdChuZXcgRGF0ZShibG9jay5kYXRlKydUMTI6MDA6MDBaJykpKycgwrcgJytibG9jay5zdGFydCsn",
      "4oCTJytibG9jay5lbmQrJyDCtyAnK2NhbGVuZGFyV2Vla0xhYmVsKFtibG9jay5kYXRlXSk7CiAgICAgICAgICBuYW1lcy5jbGFzc05hbWU9J211dGVkJztuYW1lcy50ZXh0Q29udGVudD1ibG9jay50aGVyYXBpc3RJZHM9PT1udWxsPydWxaFpY2huaSB0ZXJhcGV1dGknOmJsb2NrLnRoZXJhcGlzdElkcy5tYXAoaWQ9Pmxpc3QuZmluZChyPT5yLmlkPT09aWQpPy50aXRsZXx8KCdOZWRvc3R1cG7DvSB0ZXJhcGV1dCAoJytpZCsnKScpKS5qb2luKCcsICcpOwogICAgICAgICAgY29uc3QgZWRpdD1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdidXR0b24nKSxyZW1vdmU9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnYnV0dG9uJyksc3luYz1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdidXR0b24nKSxuYXRpdmVTdGF0dXM9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnZGl2Jyk7CiAgICAgICAgICBlZGl0LnR5cGU9cmVtb3ZlLnR5cGU9c3luYy50eXBlPSdidXR0b24nO2VkaXQudGV4dENvbnRlbnQ9J1VwcmF2aXQnO3JlbW92ZS50ZXh0Q29udGVudD0nT2RzdHJhbml0JztzeW5jLnRleHRDb250ZW50PSdPdsSbxZlpdCAvIHZ5dHZvxZlpdCB2ZSBGeXppb251JztzeW5jLm9uY2xpY2s9KCk9PnN5bmNNZWV0aW5nVG9TZXJ2ZXIoYmxvY2spO25hdGl2ZVN0YXR1cy5jbGFzc05hbWU9J25hdGl2ZS1zdGF0ZSc7bmF0aXZlU3RhdHVzLnRleHRDb250ZW50PW1lZXRpbmdTZXJ2ZXJTdGF0ZXMuZ2V0KGJsb2NrLmlkKXx8J05hdGl2bsOtIHN0YXYgemF0w61tIG5lb3bEm8WZ",
      "ZW4uJzsKICAgICAgICAgIGVkaXQub25jbGljaz0oKT0+bG9hZE1lZXRpbmdFZGl0b3IoYmxvY2spO3JlbW92ZS5vbmNsaWNrPSgpPT57aWYoc2VhcmNoaW5nfHxuYXZpZ2F0aW5nKXJldHVybjtpZighY29uZmlybSgnT2RzdHJhbml0IG3DrXN0bsOtIGJsb2thY2kg4oCeJytibG9jay50aXRsZSsn4oCcIGRuZSAnK2Jsb2NrLmRhdGUrJz8gTmF0aXZuw60gesOhem5hbXkgUG9yYWRhIHrFr3N0YW5vdSB2ZSBGeXppb251OyBwxZnDrXBhZG7EmyBqZSBvZHN0cmHFiHRlIHDFmcOtbW8gdiBrYWxlbmTDocWZaS4nKSlyZXR1cm47CiAgICAgICAgICAgIHRyeXtjb21taXRNZWV0aW5ncyhwcmVmZXJlbmNlcy5tZWV0aW5nQmxvY2tzLmZpbHRlcihiPT5iLmlkIT09YmxvY2suaWQpKTtpZihtZWV0aW5nRWRpdGluZz09PWJsb2NrLmlkKXJlc2V0TWVldGluZ0VkaXRvcigpO21lZXRpbmdNc2coJ0Jsb2thY2Ugb2RzdHJhbsSbbmEuJyk7fWNhdGNoKGUpe21lZXRpbmdNc2coZS5tZXNzYWdlKTt9fTsKICAgICAgICAgIGFjdGlvbnMuYXBwZW5kKGVkaXQscmVtb3ZlLHN5bmMpO3Jvdy5hcHBlbmQodGl0bGUsbWV0YSxuYW1lcyxuYXRpdmVTdGF0dXMsYWN0aW9ucyk7Y29udGFpbmVyLmFwcGVuZChyb3cpOwogICAgICAgIH0KICAgICAgfQogICAgICBmb3IoY29uc3QgYnV0dG9uIG9mIGVsKCdtZWV0aW5nLWxpc3QnKS5xdWVyeVNlbGVjdG9yQWxsKCdidXR0b24nKSlidXR0b24uZGlzYWJsZWQ9bG9ja2VkOwogICAgfQogICAgZnVuY3Rpb24gcmVzZXRNZWV0aW5nRWRp",
      "dG9yKCl7CiAgICAgIG1lZXRpbmdFZGl0aW5nPW51bGw7bWVldGluZ1NlbGVjdGVkLmNsZWFyKCk7ZWwoJ21lZXRpbmctdGl0bGUnKS52YWx1ZT0nUG9yYWRhJztlbCgnbWVldGluZy1kYXRlJykudmFsdWU9cGFydHMoRGF0ZS5ub3coKSkuZGF0ZTsKICAgICAgZWwoJ21lZXRpbmctc3RhcnQnKS52YWx1ZT0nMTI6MDAnO2VsKCdtZWV0aW5nLWVuZCcpLnZhbHVlPScxMzowMCc7ZWwoJ21lZXRpbmctc2NvcGUnKS52YWx1ZT0nYWxsJzsKICAgICAgZWwoJ21lZXRpbmctc2F2ZScpLnRleHRDb250ZW50PSdQxZlpZGF0IGJsb2thY2kgKyB6YXBzYXQgUG9yYWR1JztlbCgnbWVldGluZy1jYW5jZWwnKS5oaWRkZW49dHJ1ZTttZWV0aW5nUmVzb3VyY2VzU2lnbmF0dXJlPScnO3N5bmNNZWV0aW5nV2VlaygpO3N5bmNNZWV0aW5nRWRpdG9yKCk7CiAgICB9CiAgICBmdW5jdGlvbiBsb2FkTWVldGluZ0VkaXRvcihibG9jayl7CiAgICAgIGlmKHNlYXJjaGluZ3x8bmF2aWdhdGluZ3x8cHJlcGFyYXRpb25Db250cm9sbGVyKXJldHVybjsKICAgICAgbWVldGluZ0VkaXRpbmc9YmxvY2suaWQ7bWVldGluZ1NlbGVjdGVkPW5ldyBTZXQoYmxvY2sudGhlcmFwaXN0SWRzfHxbXSk7CiAgICAgIGVsKCdtZWV0aW5nLXRpdGxlJykudmFsdWU9YmxvY2sudGl0bGU7ZWwoJ21lZXRpbmctZGF0ZScpLnZhbHVlPWJsb2NrLmRhdGU7ZWwoJ21lZXRpbmctc3RhcnQnKS52YWx1ZT1ibG9jay5zdGFydDtlbCgnbWVldGluZy1lbmQnKS52YWx1ZT1ibG9jay5lbmQ7CiAgICAgIGVsKCdt",
      "ZWV0aW5nLXNjb3BlJykudmFsdWU9YmxvY2sudGhlcmFwaXN0SWRzPT09bnVsbD8nYWxsJzonc2VsZWN0ZWQnO2VsKCdtZWV0aW5nLXNhdmUnKS50ZXh0Q29udGVudD0nVWxvxb5pdCB6bcSbbnknO2VsKCdtZWV0aW5nLWNhbmNlbCcpLmhpZGRlbj1mYWxzZTsKICAgICAgbWVldGluZ1Jlc291cmNlc1NpZ25hdHVyZT0nJzttZWV0aW5nTXNnKCdVcHJhdnVqZXRlIG3DrXN0bsOtIGJsb2thY2kuIFDFr3ZvZG7DrSBuYXRpdm7DrSB1ZMOhbG9zdCB6xa9zdMOhdsOhOyBwxZnDrXBhZG5vdSB6bcSbbnUgxI1pIG9kc3RyYW7Em27DrSBvdsSbxZl0ZSB2IGthbGVuZMOhxZlpLicpO3N5bmNNZWV0aW5nV2VlaygpO3N5bmNNZWV0aW5nRWRpdG9yKCk7ZWwoJ21lZXRpbmctdGl0bGUnKS5mb2N1cygpOwogICAgfQogICAgZnVuY3Rpb24gY29tbWl0TWVldGluZ3MoYmxvY2tzKXsKICAgICAgaWYoc2VhcmNoaW5nfHxuYXZpZ2F0aW5nfHxwcmVwYXJhdGlvbkNvbnRyb2xsZXIpdGhyb3cgRXJyb3IoJ05lanBydmUgZG9rb27EjWV0ZSBwcm9iw61oYWrDrWPDrSBvcGVyYWNpLicpOwogICAgICBjb25zdCBuZXh0PXZhbGlkYXRlUHJlZmVyZW5jZXMoey4uLnByZWZlcmVuY2VzLG1lZXRpbmdCbG9ja3M6YmxvY2tzfSk7CiAgICAgIC8vIElmIHN0b3JhZ2UgaXMgdW5hdmFpbGFibGUsIGRvIG5vdCBjbGFpbSBhIHBlcm1hbmVudCBjYWxlbmRhciBibG9jayB3YXMgY3JlYXRlZC4KICAgICAgbG9jYWxTdG9yYWdlLnNldEl0ZW0oUExVU19LRVksSlNPTi5zdHJpbmdpZnkobmV4",
      "dCkpO3ByZWZlcmVuY2VzPW5leHQ7dXBkYXRlQWN0aXZlTWVldGluZ3MobmV4dC5tZWV0aW5nQmxvY2tzKTsKICAgICAgc3RhdGUuY2hhbmdlcysrO3N0YXRlLnJldmlzaW9uKys7Y2xlYXIoKTtyZXN1bHRMb2FkZWQ9bnVsbDttZWV0aW5nTGlzdFNpZ25hdHVyZT0nJztyZW5kZXIoKTsKICAgIH0KICAgIGVsKCdtZWV0aW5nLWRhdGUnKS5vbmlucHV0PXN5bmNNZWV0aW5nV2VlazsKICAgIGVsKCdtZWV0aW5nLXNjb3BlJykub25jaGFuZ2U9c3luY01lZXRpbmdFZGl0b3I7CiAgICBlbCgnbWVldGluZy1jYW5jZWwnKS5vbmNsaWNrPSgpPT57cmVzZXRNZWV0aW5nRWRpdG9yKCk7bWVldGluZ01zZygnw5pwcmF2YSB6cnXFoWVuYS4nKTt9OwogICAgZWwoJ21lZXRpbmctc2F2ZScpLm9uY2xpY2s9YXN5bmMoKT0+ewogICAgICB0cnl7CiAgICAgICAgY29uc3QgaWQ9bWVldGluZ0VkaXRpbmd8fChnbG9iYWxUaGlzLmNyeXB0bz8ucmFuZG9tVVVJRD8uKCl8fCgnbWVldGluZy0nK0RhdGUubm93KCkrJy0nK01hdGgucmFuZG9tKCkudG9TdHJpbmcoMzYpLnNsaWNlKDIpKSk7CiAgICAgICAgaWYobWVldGluZ0VkaXRpbmcmJiFwcmVmZXJlbmNlcy5tZWV0aW5nQmxvY2tzLnNvbWUoYj0+Yi5pZD09PW1lZXRpbmdFZGl0aW5nKSl0aHJvdyBFcnJvcignVGF0byBibG9rYWNlIGJ5bGEgbWV6aXTDrW0gb2RzdHJhbsSbbmEuIFpydcWhdGUgw7pwcmF2dS4nKTsKICAgICAgICBjb25zdCBibG9jaz17aWQsdGl0bGU6ZWwoJ21lZXRpbmctdGl0bGUnKS52YWx1ZSxkYXRl",
      "OmVsKCdtZWV0aW5nLWRhdGUnKS52YWx1ZSxzdGFydDplbCgnbWVldGluZy1zdGFydCcpLnZhbHVlLGVuZDplbCgnbWVldGluZy1lbmQnKS52YWx1ZSwKICAgICAgICAgIHRoZXJhcGlzdElkczplbCgnbWVldGluZy1zY29wZScpLnZhbHVlPT09J2FsbCc/bnVsbDpbLi4ubWVldGluZ1NlbGVjdGVkXX07CiAgICAgICAgY29uc3QgY2hlY2tlZD12YWxpZGF0ZU1lZXRpbmdCbG9ja3MoW2Jsb2NrXSlbMF07CiAgICAgICAgaWYoY3pQdWJsaWNIb2xpZGF5KGNoZWNrZWQuZGF0ZSkmJiFjb25maXJtKCdUZW50byBkZW4gamUgamnFviB6YWJsb2tvdsOhbiBqYWtvIMSNZXNrw70gc3bDoXRlay4gUMWZaWRhdCBpIGJsb2thY2kgcG9yYWR5PycpKXJldHVybjsKICAgICAgICBpZighbWVldGluZ0VkaXRpbmcmJnByZWZlcmVuY2VzLm1lZXRpbmdCbG9ja3Muc29tZShiPT5iLmRhdGU9PT1jaGVja2VkLmRhdGUmJmIuc3RhcnQ9PT1jaGVja2VkLnN0YXJ0JiZiLmVuZD09PWNoZWNrZWQuZW5kJiZKU09OLnN0cmluZ2lmeShiLnRoZXJhcGlzdElkcz8uc2xpY2UoKS5zb3J0KCk/P251bGwpPT09SlNPTi5zdHJpbmdpZnkoY2hlY2tlZC50aGVyYXBpc3RJZHM/LnNsaWNlKCkuc29ydCgpPz9udWxsKSkpdGhyb3cgRXJyb3IoJ1N0ZWpuw70gxI1hcyBhIHbDvWLEm3IgdGVyYXBldXTFryBqZSBqacW+IHphYmxva292w6FuLicpOwogICAgICAgIGlmKG1lZXRpbmdFZGl0aW5nJiYhY29uZmlybSgnVWxvxb5pdCBtw61zdG7DrSB6bcSbbnU/IFDFr3ZvZG7DrSBuYXRpdm7DrSB1",
      "ZMOhbG9zdCBuZWJ1ZGUgYXV0b21hdGlja3kgb2RzdHJhbsSbbmEgYW5pIHVwcmF2ZW5hLiBQb2t1ZCBzZSBkYXR1bSwgxI1hcyDEjWkgdGVyYXBldXQgem3Em25pbCwgdXByYXZ0ZSBzdGFyb3UgUG9yYWR1IHYgbmF0aXZuw61tIGthbGVuZMOhxZlpLicpKXJldHVybjsKICAgICAgICBjb25zdCBuZXh0PXByZWZlcmVuY2VzLm1lZXRpbmdCbG9ja3MuZmlsdGVyKGI9PmIuaWQhPT1pZCk7bmV4dC5wdXNoKGNoZWNrZWQpOwogICAgICAgIGNvbW1pdE1lZXRpbmdzKG5leHQpOwogICAgICAgIHJlc2V0TWVldGluZ0VkaXRvcigpO21lZXRpbmdNc2coJ03DrXN0bsSbIHVsb8W+ZW5vOiAnK2NoZWNrZWQudGl0bGUrJyDCtyAnK2NoZWNrZWQuZGF0ZSsnIMK3ICcrY2hlY2tlZC5zdGFydCsn4oCTJytjaGVja2VkLmVuZCsnIMK3ICcrY2FsZW5kYXJXZWVrTGFiZWwoW2NoZWNrZWQuZGF0ZV0pKycuJyk7CiAgICAgICAgYXdhaXQgc3luY01lZXRpbmdUb1NlcnZlcihjaGVja2VkKTsKICAgICAgfWNhdGNoKGUpe21lZXRpbmdNc2coJ0Jsb2thY2kgbmVsemUgdWxvxb5pdDogJytlLm1lc3NhZ2UpO30KICAgIH07CiAgICBlbCgnbWVldGluZy1leHBvcnQnKS5vbmNsaWNrPSgpPT57CiAgICAgIGNvbnN0IHBheWxvYWQ9e2FwcDonRnl6aW9uKycsdHlwZTonbWVldGluZy1ibG9ja3MnLHNjaGVtYToxLG1lZXRpbmdCbG9ja3M6cHJlZmVyZW5jZXMubWVldGluZ0Jsb2Nrc307CiAgICAgIGNvbnN0IHVybD1VUkwuY3JlYXRlT2JqZWN0VVJMKG5ldyBCbG9iKFtKU09OLnN0",
      "cmluZ2lmeShwYXlsb2FkLG51bGwsMildLHt0eXBlOidhcHBsaWNhdGlvbi9qc29uJ30pKTsKICAgICAgY29uc3QgbGluaz1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdhJyk7bGluay5ocmVmPXVybDtsaW5rLmRvd25sb2FkPSdmeXppb24tcGx1cy1ibG9rYWNlLXBvcmFkLmpzb24nOwogICAgICBzZXR0aW5nc1Jvb3QuYXBwZW5kKGxpbmspO2xpbmsuY2xpY2soKTtsaW5rLnJlbW92ZSgpO3NldFRpbWVvdXQoKCk9PlVSTC5yZXZva2VPYmplY3RVUkwodXJsKSwxMDAwKTsKICAgICAgbWVldGluZ01zZygnRXhwb3J0b3bDoW5vICcrcHJlZmVyZW5jZXMubWVldGluZ0Jsb2Nrcy5sZW5ndGgrJyBibG9rYWPDrSBwb3JhZC4gT3N0YXRuw60gbmFzdGF2ZW7DrSBzZSBuZXDFmWVuw6HFocOtLicpOwogICAgfTsKICAgIGVsKCdtZWV0aW5nLWltcG9ydCcpLm9uY2xpY2s9KCk9PmVsKCdtZWV0aW5nLWZpbGUnKS5jbGljaygpOwogICAgZWwoJ21lZXRpbmctZmlsZScpLm9uY2hhbmdlPWFzeW5jKCk9PnsKICAgICAgdHJ5ewogICAgICAgIGNvbnN0IGZpbGU9ZWwoJ21lZXRpbmctZmlsZScpLmZpbGVzPy5bMF07aWYoIWZpbGUpcmV0dXJuOwogICAgICAgIGlmKGZpbGUuc2l6ZT4xMDQ4NTc2KXRocm93IEVycm9yKCdTb3Vib3IgamUgcMWZw61sacWhIHZlbGvDvSAobWF4aW11bSAxIE1CKS4nKTsKICAgICAgICBjb25zdCBidW5kbGU9SlNPTi5wYXJzZShhd2FpdCBmaWxlLnRleHQoKSk7CiAgICAgICAgaWYoYnVuZGxlPy5hcHAhPT0nRnl6aW9uKyd8fGJ1bmRsZS50",
      "eXBlIT09J21lZXRpbmctYmxvY2tzJ3x8YnVuZGxlLnNjaGVtYSE9PTEpdGhyb3cgRXJyb3IoJ1Z5YmVydGUgc291Ym9yIGV4cG9ydHUgYmxva2Fjw60gcG9yYWQuJyk7CiAgICAgICAgY29uc3QgYmxvY2tzPXZhbGlkYXRlTWVldGluZ0Jsb2NrcyhidW5kbGUubWVldGluZ0Jsb2Nrcyk7CiAgICAgICAgaWYoIWNvbmZpcm0oJ05haHJhZGl0IHpkZWrFocOtIHNlem5hbSBwb3JhZCAoJytwcmVmZXJlbmNlcy5tZWV0aW5nQmxvY2tzLmxlbmd0aCsnKSBpbXBvcnRvdmFuw71taSBibG9rYWNlbWkgKCcrYmxvY2tzLmxlbmd0aCsnKT8gT3N0YXRuw60gbmFzdGF2ZW7DrSB6xa9zdGFub3UgYmV6ZSB6bcSbbnkuJykpcmV0dXJuOwogICAgICAgIGNvbW1pdE1lZXRpbmdzKGJsb2Nrcyk7cmVzZXRNZWV0aW5nRWRpdG9yKCk7bWVldGluZ01zZygnSW1wb3J0b3bDoW5vICcrYmxvY2tzLmxlbmd0aCsnIGJsb2thY8OtIHBvcmFkLicpOwogICAgICB9Y2F0Y2goZSl7bWVldGluZ01zZygnSW1wb3J0IGJsb2thY8OtIHNlIG5lemRhxZlpbDogJytlLm1lc3NhZ2UpO30KICAgICAgZmluYWxseXtlbCgnbWVldGluZy1maWxlJykudmFsdWU9Jyc7fQogICAgfTsKICAgIC8vIE9wZW5pbmcvY2xvc2luZyB0aGUgc2V0dGluZ3Mgc2VjdGlvbiBpcyBwdXJlbHkgdmlzdWFsOyBuZXZlciBjaGFuZ2UgYmxvY2tzLCBwcm9maWxlCiAgICAvLyBvciB0cmFpbmluZyBzdGF0ZS4gTmF0aXZlIGRldGFpbHMgcmVtYWluIGNvbGxhcHNlZCB1bnRpbCBleHBsaWNpdGx5IG9wZW5lZC4KICAg",
      "IGVsKCdtZWV0aW5nLW1vZHVsZScpLm9udG9nZ2xlPSgpPT57aWYoZWwoJ21lZXRpbmctbW9kdWxlJykub3BlbilzeW5jTWVldGluZ0VkaXRvcigpO307CiAgICB3aW5kb3cuYWRkRXZlbnRMaXN0ZW5lcignc3RvcmFnZScsZXZlbnQ9PnsKICAgICAgaWYoZXZlbnQua2V5IT09UExVU19LRVkpcmV0dXJuOwogICAgICB0cnl7CiAgICAgICAgY29uc3QgYmxvY2tzPXZhbGlkYXRlTWVldGluZ0Jsb2NrcyhKU09OLnBhcnNlKGV2ZW50Lm5ld1ZhbHVlfHwne30nKS5tZWV0aW5nQmxvY2tzfHxbXSk7CiAgICAgICAgaWYoSlNPTi5zdHJpbmdpZnkoYmxvY2tzKT09PUpTT04uc3RyaW5naWZ5KHByZWZlcmVuY2VzLm1lZXRpbmdCbG9ja3MpKXJldHVybjsKICAgICAgICBwcmVmZXJlbmNlcz17Li4ucHJlZmVyZW5jZXMsbWVldGluZ0Jsb2NrczpibG9ja3N9O3VwZGF0ZUFjdGl2ZU1lZXRpbmdzKGJsb2Nrcyk7c3RhdGUuY2hhbmdlcysrO3N0YXRlLnJldmlzaW9uKys7CiAgICAgICAgbWVldGluZ0xpc3RTaWduYXR1cmU9Jyc7Y2xlYXIoKTtyZXN1bHRMb2FkZWQ9bnVsbDtjb250cm9sbGVyPy5hYm9ydCgpO3ByZXBhcmF0aW9uQ29udHJvbGxlcj8uYWJvcnQoKTtyZW5kZXIoKTsKICAgICAgICBtZWV0aW5nTXNnKCdCbG9rYWNlIHBvcmFkIGFrdHVhbGl6b3bDoW55IHogamluw6kga2FydHkgcHJvaGzDrcW+ZcSNZS4nKTsKICAgICAgfWNhdGNoKGUpe21lZXRpbmdNc2coJ1ptxJtudSBibG9rYWPDrSB6IGppbsOpIGthcnR5IHNlIG5lcG9kYcWZaWxvIG5hxI3DrXN0",
      "LicpO30KICAgIH0pOwogICAgcmVzZXRNZWV0aW5nRWRpdG9yKCk7CgogICAgcmVuZGVyID0gKCkgPT4gewogICAgICBzeW5jQ2FsZW5kYXJXZWVrTGFiZWwoKTsKICAgICAgc3luY01lZXRpbmdFZGl0b3IoKTsKICAgICAgY29uc3QgYnVzeT1zZWFyY2hpbmd8fG5hdmlnYXRpbmd8fHN0YXRlLnBlbmRpbmcuc2l6ZT4wOwogICAgICBlbCgnYWN0aXZpdHknKS5kYXRhc2V0LmFjdGl2ZT1TdHJpbmcoYnVzeSk7CiAgICAgIGVsKCdhY3Rpdml0eScpLnNldEF0dHJpYnV0ZSgnYXJpYS1oaWRkZW4nLFN0cmluZyghYnVzeSkpOwogICAgICBlbCgnYWN0aXZpdHknKS5zZXRBdHRyaWJ1dGUoJ2FyaWEtdmFsdWV0ZXh0JyxzZWFyY2hpbmc/cHJvZ3Jlc3NUZXh0Om5hdmlnYXRpbmc/J0Z5emlvbisgcHJhY3VqZeKApic6c3RhdGUucGVuZGluZy5zaXplPydLYWxlbmTDocWZIG5hxI3DrXTDoSBkYXRh4oCmJzonUMWZaXByYXZlbm8nKTsKICAgICAgZm9yKGNvbnN0IGlucHV0IG9mIHBhdGllbnREYXlzLnZhbHVlcygpKWlucHV0LmRpc2FibGVkPXNlYXJjaGluZ3x8bmF2aWdhdGluZzsKICAgICAgZWwoJ3BhdGllbnQtZnJvbScpLmRpc2FibGVkPXNlYXJjaGluZ3x8bmF2aWdhdGluZztlbCgncGF0aWVudC10bycpLmRpc2FibGVkPXNlYXJjaGluZ3x8bmF2aWdhdGluZzsKICAgICAgcG9zaXRpb25TZXR0aW5nc0RvY2soKTsKICAgICAgcG9zaXRpb25UaGVyYXBpc3REb2NrKCk7CiAgICAgIGFwcGx5QXBwZWFyYW5jZSgpOwogICAgICBmb3IoY29uc3QgaWQgb2YgWyd0",
      "aGVyYXBpc3RzLW5vdycsJ3RoZXJhcGlzdHMtdG9kYXknLCd0aGVyYXBpc3RzLWFsbCcsJ3RoZXJhcGlzdHMtbm9uZSddKWVsKGlkKS5kaXNhYmxlZD1zZWFyY2hpbmd8fG5hdmlnYXRpbmc7CiAgICAgIGVsKCdwbHVzLWltcG9ydCcpLmRpc2FibGVkPXNlYXJjaGluZ3x8bmF2aWdhdGluZzsKICAgICAgZm9yKGNvbnN0IGsgb2YgWyduZWFyZXN0VmlzaXQnLCd2b3VjaGVyQ291bnRlcicsJ3RoZXJhcGlzdEF1dG9IaWRlJywnY2FsZW5kYXJXZWVrTGFiZWwnLCdpbmNsdWRlT3ZlcnRpbWUnLCdzZXJpZXNNb2R1bGUnLCd0aGVyYXBpc3RzTW9kdWxlJywnYm9va2luZ01vZHVsZScsJ2hpZGVOYXRpdmVWaXNpdEJ1dHRvbicsJ3Nob3dQcmVwYXJhdGlvbk1lc3NhZ2VzJywnY29udHJhc3QnLCdoaWRlUG9wdXAnLCd0aW1lTGFiZWxzJywnaGlkZVZpc2l0U3RhdHVzJywnaW5zdXJhbmNlQ29kZXMnLCdoYXRjaCcsJ2Nhc2hIaWdobGlnaHQnLCdvZmZDb2xvcicsJ2hhdGNoQ29sb3InLCdjYXNoQ29sb3InLCdkdXJhdGlvbicsJ2RheXMnXSllbChrPT09J2RheXMnPydkYXlzJzoncGx1cy0nK2spLmRpc2FibGVkPXNlYXJjaGluZ3x8bmF2aWdhdGluZzsKICAgICAgZWwoJ2ZpcnN0LXdpdGhpbjQwJykuZGlzYWJsZWQ9c2VhcmNoaW5nfHxuYXZpZ2F0aW5nOwogICAgICBlbCgncmVzdG9yZS1zZWFyY2gnKS5kaXNhYmxlZD1zZWFyY2hpbmd8fG5hdmlnYXRpbmc7CiAgICAgIGVsKCd2b3VjaGVyLWlzc3VlZCcpLmRpc2FibGVkPXNlYXJjaGluZ3x8bmF2aWdhdGluZzsK",
      "ICAgICAgZWwoJ3NlYXJjaC1yYW5nZS1ub3RlJykudGV4dENvbnRlbnQ9YFJvenNhaCBobGVkw6Fuw606ICR7cHJlZmVyZW5jZXMuZGF5c30ga2FsZW5kw6HFmW7DrWNoIGRuw60uIFptxJtuw610ZSBwxZllcyArIOKGkiBWw71jaG96w60gaGxlZMOhbsOtLmA7CiAgICAgIGVsKCd3b3JrLXNjb3BlLW5vdGUnKS50ZXh0Q29udGVudD0ocHJlZmVyZW5jZXMuaW5jbHVkZU92ZXJ0aW1lPydUw71kZW5uw60gcm96dnJoIHbEjWV0bsSbIG5lcHJhdmlkZWxuw6kgcHJhY292bsOtIGRvYnkgKHDFmWVzxI1hc8WvKS4nOidQb3V6ZSBwcmF2aWRlbG7DvSB0w71kZW5uw60gcm96dnJoOyBwxZllc8SNYXN5IGpzb3UgdnlwbnV0w6kuJykrJyBQcmFoYS4gWmHEjcOhdGt5IHBvIDE1IG1pbnV0w6FjaC4gxIxlc2vDqSBzdsOhdGt5IGEgbmFwbMOhbm92YW7DqSBibG9rYWNlIHBvcmFkIGpzb3Ugdnlsb3XEjWVueS4gTmljIHNlIGF1dG9tYXRpY2t5IG5lcmV6ZXJ2dWplLic7CiAgICAgIGhvc3QuY2xhc3NMaXN0LnRvZ2dsZSgnYm9va2luZy1kaXNhYmxlZCcsIXByZWZlcmVuY2VzLmJvb2tpbmdNb2R1bGUpOwogICAgICBob3N0LmNsYXNzTGlzdC50b2dnbGUoJ25vLWJvb2tpbmctY29udGV4dCcsIXBhdGllbnRDYXJkS2V5KGxvY2F0aW9uLnBhdGhuYW1lKSk7CiAgICAgIGVsKCd0b2dnbGUnKS5oaWRkZW49IS9eXC9jYWxlbmRhcig/OlwvfCQpLy50ZXN0KGxvY2F0aW9uLnBhdGhuYW1lKTsKICAgICAgZWwoJ3RpbGUtcm93JykuaGlkZGVuPWVsKCd0b2dnbGUnKS5oaWRk",
      "ZW47ZWwoJ21lZXRpbmctbW9kdWxlJykuaGlkZGVuPWVsKCd0b2dnbGUnKS5oaWRkZW47aWYoZWwoJ21lZXRpbmctbW9kdWxlJykuaGlkZGVuKWVsKCdtZWV0aW5nLW1vZHVsZScpLm9wZW49ZmFsc2U7CiAgICAgIGNvbnN0IHByZXBhcmF0aW9uU3RhdHVzPWRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdmeXppb24tcGx1cy1wcmVwYXJhdGlvbi1zdGF0dXMnKTsKICAgICAgaWYocHJlcGFyYXRpb25TdGF0dXMmJiFwcmVmZXJlbmNlcy5zaG93UHJlcGFyYXRpb25NZXNzYWdlcyYmcHJlcGFyYXRpb25TdGF0dXMuZGF0YXNldC5vdXRjb21lIT09J3RydWUnKXByZXBhcmF0aW9uU3RhdHVzLnJlbW92ZSgpOwogICAgICBpZighcHJlZmVyZW5jZXMuc2hvd1ByZXBhcmF0aW9uTWVzc2FnZXMmJmVsKCduYXZpZ2F0aW9uJykuZGF0YXNldC5wcmVwYXJhdGlvbj09PSd0cnVlJyYmZWwoJ25hdmlnYXRpb24nKS5kYXRhc2V0Lm91dGNvbWUhPT0ndHJ1ZScpZWwoJ25hdmlnYXRpb24nKS50ZXh0Q29udGVudD0nJzsKICAgICAgZWwoJ3Nlcmllcy1maWVsZHMnKS5oaWRkZW49IXByZWZlcmVuY2VzLnNlcmllc01vZHVsZTsKICAgICAgZWwoJ3Nlcmllcy1jb3VudCcpLmRpc2FibGVkPXNlYXJjaGluZ3x8bmF2aWdhdGluZztlbCgnc2VyaWVzLXNpbmdsZScpLmRpc2FibGVkPXNlYXJjaGluZ3x8bmF2aWdhdGluZzsKICAgICAgZWwoJ3NlYXJjaCcpLnRleHRDb250ZW50PSdOYWrDrXQgdGVybcOtbnknOwogICAgICBpZiAoc2VhcmNoaW5nICYmIHJlc3VsdENoYW5nZXMgIT09",
      "IHN0YXRlLmNoYW5nZXMpIGNvbnRyb2xsZXI/LmFib3J0KCk7CiAgICAgIGNvbnN0IHNlbGVjdGVkID0gZWwoJ3RoZXJhcGlzdCcpLnZhbHVlfHxyZW1lbWJlcmVkVGhlcmFwaXN0OwogICAgICBjb25zdCBhbGxSZXNvdXJjZXMgPSBzdGF0ZS5yZXNvdXJjZXMgfHwgW107CiAgICAgIGNvbnN0IG9wdGlvbnMgPSBhbGxSZXNvdXJjZXMuZmlsdGVyKHIgPT4gIXBlcm1hbmVudGx5SGlkZGVuLmhhcyhyLmlkKSk7CiAgICAgIGNvbnN0IG5ld1NldHRpbmdzS2V5ID0gYWxsUmVzb3VyY2VzLm1hcChyID0+IGAke3IuaWR9OiR7ci50aXRsZX1gKS5qb2luKCd8Jyk7CiAgICAgIGlmIChzdGF0ZS5yZXNvdXJjZXMgJiYgbmV3U2V0dGluZ3NLZXkgIT09IHNldHRpbmdzS2V5KSB7CiAgICAgICAgc2V0dGluZ3NJbnB1dHMuY2xlYXIoKTsgZWwoJ3NldHRpbmdzLWxpc3QnKS5yZXBsYWNlQ2hpbGRyZW4oKTsKICAgICAgICBmb3IgKGNvbnN0IHIgb2YgYWxsUmVzb3VyY2VzKSB7CiAgICAgICAgICBjb25zdCBsYWJlbCA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2xhYmVsJyksIGlucHV0ID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnaW5wdXQnKSwgbmFtZSA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3NwYW4nKTsKICAgICAgICAgIGlucHV0LnR5cGUgPSAnY2hlY2tib3gnOyBpbnB1dC5jaGVja2VkID0gIXBlcm1hbmVudGx5SGlkZGVuLmhhcyhyLmlkKTsgbmFtZS50ZXh0Q29udGVudCA9IHIudGl0bGU7CiAgICAgICAgICBpbnB1dC5vbmNoYW5nZSA9ICgpID0+",
      "IHsgaWYgKGlucHV0LmNoZWNrZWQpIHBlcm1hbmVudGx5SGlkZGVuLmRlbGV0ZShyLmlkKTsgZWxzZSBwZXJtYW5lbnRseUhpZGRlbi5hZGQoci5pZCk7IHNhdmVTZXR0aW5ncygpOyB9OwogICAgICAgICAgbGFiZWwuYXBwZW5kKGlucHV0KTsgbGFiZWwuYXBwZW5kKG5hbWUpOyBlbCgnc2V0dGluZ3MtbGlzdCcpLmFwcGVuZChsYWJlbCk7IHNldHRpbmdzSW5wdXRzLnNldChyLmlkLCBpbnB1dCk7CiAgICAgICAgfQogICAgICAgIHNldHRpbmdzS2V5ID0gbmV3U2V0dGluZ3NLZXk7CiAgICAgIH0KICAgICAgZm9yIChjb25zdCBpbnB1dCBvZiBzZXR0aW5nc0lucHV0cy52YWx1ZXMoKSkgaW5wdXQuZGlzYWJsZWQgPSBzZWFyY2hpbmcgfHwgbmF2aWdhdGluZzsKICAgICAgZWwoJ3NldHRpbmdzLXJlc2V0JykuZGlzYWJsZWQgPSBzZWFyY2hpbmcgfHwgbmF2aWdhdGluZzsKICAgICAgZWwoJ3NldHRpbmdzLW1lc3NhZ2UnKS50ZXh0Q29udGVudCA9IHNldHRpbmdzRXJyb3IgfHwgKGFsbFJlc291cmNlcy5sZW5ndGggPyAnWm3Em255IHNlIHVrbMOhZGFqw60gYXV0b21hdGlja3kuJyA6ICdOZWpwcnZlIG90ZXbFmWV0ZSBrYWxlbmTDocWZIHBybyBuYcSNdGVuw60gdGVyYXBldXTFry4nKTsKICAgICAgY29uc3QgbmV3U2VsZWN0aW9uS2V5ID0gb3B0aW9ucy5tYXAociA9PiBgJHtyLmlkfToke3IudGl0bGV9YCkuam9pbignfCcpOwogICAgICBpZiAoIXNlYXJjaGluZyAmJiAhbmF2aWdhdGluZyAmJiBzdGF0ZS5yZXNvdXJjZXMgJiYgbmV3U2VsZWN0aW9u",
      "S2V5ICE9PSBzZWxlY3Rpb25LZXkpIHsKICAgICAgICBjaGVja2JveGVzLmNsZWFyKCk7IGVsKCd0aGVyYXBpc3QtbGlzdCcpLnJlcGxhY2VDaGlsZHJlbigpOwogICAgICAgIGZvciAoY29uc3QgciBvZiBvcHRpb25zKSB7CiAgICAgICAgICBjb25zdCBsYWJlbCA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2xhYmVsJyksIGlucHV0ID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnaW5wdXQnKSwgbmFtZSA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3NwYW4nKTsKICAgICAgICAgIGlucHV0LnR5cGUgPSAnY2hlY2tib3gnOyBpbnB1dC5jaGVja2VkID0gIWV4Y2x1ZGVkLmhhcyhyLmlkKTsgbmFtZS50ZXh0Q29udGVudCA9IHIudGl0bGU7CiAgICAgICAgICBpbnB1dC5vbmNoYW5nZSA9ICgpID0+IHsKICAgICAgICAgICAgaWYgKGlucHV0LmNoZWNrZWQpIGV4Y2x1ZGVkLmRlbGV0ZShyLmlkKTsgZWxzZSBleGNsdWRlZC5hZGQoci5pZCk7CiAgICAgICAgICAgIHNhdmVUaGVyYXBpc3RTZWxlY3Rpb24oKTsKICAgICAgICAgICAgY2xlYXIoKTsgcmVzdWx0TG9hZGVkID0gbnVsbDsgcmVuZGVyKCk7CiAgICAgICAgICB9OwogICAgICAgICAgbGFiZWwuYXBwZW5kKGlucHV0KTsgbGFiZWwuYXBwZW5kKG5hbWUpOyBlbCgndGhlcmFwaXN0LWxpc3QnKS5hcHBlbmQobGFiZWwpOyBjaGVja2JveGVzLnNldChyLmlkLCBpbnB1dCk7CiAgICAgICAgfQogICAgICAgIHNlbGVjdGlvbktleSA9IG5ld1NlbGVjdGlvbktleTsKICAgICAgfQogICAgICBpZiAoIXNl",
      "YXJjaGluZyAmJiBzdGF0ZS5yZXNvdXJjZXMgJiYgZWwoJ3RoZXJhcGlzdCcpLmRhdGFzZXQuaWRzICE9PSBvcHRpb25zLm1hcChyID0+IHIuaWQpLmpvaW4oJywnKSkgewogICAgICAgIGNvbnN0IGFsbCA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ29wdGlvbicpOyBhbGwudmFsdWUgPSAnX19hbGxfXyc7IGFsbC50ZXh0Q29udGVudCA9ICdWxaFpY2huaSc7CiAgICAgICAgZWwoJ3RoZXJhcGlzdCcpLnJlcGxhY2VDaGlsZHJlbiguLi5vcHRpb25zLm1hcChyID0+IHsgY29uc3QgbyA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ29wdGlvbicpOyBvLnZhbHVlID0gci5pZDsgby50ZXh0Q29udGVudCA9IHIudGl0bGU7IHJldHVybiBvOyB9KSwgYWxsKTsKICAgICAgICBlbCgndGhlcmFwaXN0JykuZGF0YXNldC5pZHMgPSBvcHRpb25zLm1hcChyID0+IHIuaWQpLmpvaW4oJywnKTsKICAgICAgICBpZiAoc2VsZWN0ZWQgPT09ICdfX2FsbF9fJyB8fCBvcHRpb25zLnNvbWUociA9PiByLmlkID09PSBzZWxlY3RlZCkpIGVsKCd0aGVyYXBpc3QnKS52YWx1ZSA9IHNlbGVjdGVkOwogICAgICB9CiAgICAgIGNvbnN0IHJlYWR5ID0gISFzdGF0ZS5yZXNvdXJjZXMgJiYgISFzdGF0ZS50cmFuc3BvcnQgJiYgIXN0YXRlLnBlbmRpbmcuc2l6ZTsKICAgICAgY29uc3QgYWxsTW9kZSA9IGVsKCd0aGVyYXBpc3QnKS52YWx1ZSA9PT0gJ19fYWxsX18nOwogICAgICBjb25zdCBpbmNsdWRlZENvdW50ID0gb3B0aW9ucy5maWx0ZXIociA9PiAhZXhjbHVkZWQuaGFzKHIu",
      "aWQpKS5sZW5ndGg7CiAgICAgIGVsKCd0aGVyYXBpc3Qtc2VsZWN0aW9uJykuaGlkZGVuID0gIWFsbE1vZGU7CiAgICAgIGVsKCdzZWxlY3Rpb24tY291bnQnKS50ZXh0Q29udGVudCA9IGBWeWJyw6FubyAke2luY2x1ZGVkQ291bnR9IHogJHtvcHRpb25zLmxlbmd0aH0gdGVyYXBldXTFry5gOwogICAgICBmb3IgKGNvbnN0IGlucHV0IG9mIGNoZWNrYm94ZXMudmFsdWVzKCkpIGlucHV0LmRpc2FibGVkID0gc2VhcmNoaW5nIHx8IG5hdmlnYXRpbmc7CiAgICAgIGVsKCdzZWxlY3QtYWxsJykuZGlzYWJsZWQgPSBzZWFyY2hpbmcgfHwgbmF2aWdhdGluZzsKICAgICAgZWwoJ3NlbGVjdC1ub25lJykuZGlzYWJsZWQgPSBzZWFyY2hpbmcgfHwgbmF2aWdhdGluZzsKICAgICAgZWwoJ3NlYXJjaCcpLmRpc2FibGVkID0gc2VhcmNoaW5nIHx8IG5hdmlnYXRpbmcgfHwgIXJlYWR5IHx8ICFvcHRpb25zLmxlbmd0aCB8fCBhbGxNb2RlICYmICFpbmNsdWRlZENvdW50OwogICAgICBmb3IgKGNvbnN0IGlkIG9mIFsndGhlcmFwaXN0JywgJ2R1cmF0aW9uJywgJ2Zyb20nLCAnZGF5cyddKSBlbChpZCkuZGlzYWJsZWQgPSBzZWFyY2hpbmcgfHwgbmF2aWdhdGluZzsKICAgICAgZWwoJ2NhbmNlbCcpLmhpZGRlbiA9ICFzZWFyY2hpbmcmJiFwcmVwYXJhdGlvbkNvbnRyb2xsZXI7CiAgICAgIGVsKCdzdGF0dXMnKS50ZXh0Q29udGVudCA9IHNlYXJjaGluZyA/IHByb2dyZXNzVGV4dCA6IHN0YXRlLnBlbmRpbmcuc2l6ZSA/ICdLYWxlbmTDocWZIG5hxI3DrXTDoSBkYXRh",
      "4oCmJyA6IHN0YXRlLmVycm9yIHx8CiAgICAgICAgKCFyZWFkeSA/ICfEjGVrw6FtIG5hIHDFmWlobMOhxaFlbsO9IGthbGVuZMOhxZkuIE9ibm92dGUgRnl6aW9uIGEgem9icmF6dGUgdnlicmFuw6kgdGVyYXBldXR5LicgOgogICAgICAgICAgJ1DFmWlwcmF2ZW5vLiBIbGVkw6Fuw60gbmHEjXRlIHp2b2xlbsOpIG9iZG9iw60gcMWZw61tbyB6IEZ5emlvbnUsIG5lesOhdmlzbGUgbmEgem9icmF6ZW7DqW0gdMO9ZG51LicpOwogICAgICBpZiAocmVzdWx0TG9hZGVkICE9PSBudWxsICYmIERhdGUubm93KCkgLSByZXN1bHRMb2FkZWQgPj0gTUFYX0FHRSkgewogICAgICAgIGVsKCdzbmFwc2hvdCcpLnRleHRDb250ZW50ID0gJ1bDvXNsZWRreSB6xa9zdMOhdmFqw60gem9icmF6ZW7DqSwgYWxlIGpzb3Ugc3RhcsWhw60gbmXFviAyIG1pbnV0eS4gUMWZZWQgcmV6ZXJ2YWPDrSBzcHVzxaV0ZSBub3bDqSBobGVkw6Fuw60uJzsKICAgICAgfSBlbHNlIGlmIChyZXN1bHRMb2FkZWQgIT09IG51bGwpIGVsKCdzbmFwc2hvdCcpLnRleHRDb250ZW50ID0gcmVzdWx0Q2hhbmdlcyAhPT0gc3RhdGUuY2hhbmdlcyA/CiAgICAgICAgJ1ZlIEZ5emlvbnUgcHJvYsSbaGxhIHptxJtuYS4gWm9icmF6ZW7DqSB2w71zbGVka3kgcG9uZWNow6F2w6FtOyBwxZllZCByZXplcnZhY8OtIGplIHpub3Z1IG92xJvFmXRlIGhsZWTDoW7DrW0uJyA6CiAgICAgICAgJ1bDvXNsZWRreSBqc291IHogcG9zbGVkbsOtaG8gaGxlZMOhbsOtLiBQcm9jaMOhemVuw60ga2FsZW5kw6HFmWUg",
      "amUgbmVzbWHFvmUuJzsKICAgIH07CiAgICBmdW5jdGlvbiBrZWVwSW5zaWRlKGVsZW1lbnQpIHsKICAgICAgaWYgKGVsZW1lbnQuaGlkZGVuKSByZXR1cm47CiAgICAgIGlmKGVsZW1lbnQ9PT1lbCgnd2lkZ2V0JykmJiFwcmVmZXJlbmNlcy5wb3NpdGlvbiYmZWxlbWVudC5zdHlsZS5ib3R0b20hPT0nYXV0bycpewogICAgICAgIGVsZW1lbnQuc3R5bGUubGVmdD1NYXRoLm1pbigyMCxNYXRoLm1heCgwLGlubmVyV2lkdGgtZWxlbWVudC5nZXRCb3VuZGluZ0NsaWVudFJlY3QoKS53aWR0aCkpKydweCc7CiAgICAgICAgZWxlbWVudC5zdHlsZS50b3A9J2F1dG8nO2VsZW1lbnQuc3R5bGUuYm90dG9tPScyMHB4JztyZXR1cm47CiAgICAgIH0KICAgICAgY29uc3QgYm94ID0gZWxlbWVudC5nZXRCb3VuZGluZ0NsaWVudFJlY3QoKTsKICAgICAgZWxlbWVudC5zdHlsZS5sZWZ0ID0gYCR7TWF0aC5tYXgoMCwgTWF0aC5taW4oYm94LmxlZnQsIGlubmVyV2lkdGggLSBib3gud2lkdGgpKX1weGA7CiAgICAgIGVsZW1lbnQuc3R5bGUudG9wID0gYCR7TWF0aC5tYXgoMCwgTWF0aC5taW4oYm94LnRvcCwgaW5uZXJIZWlnaHQgLSBNYXRoLm1pbihib3guaGVpZ2h0LCBpbm5lckhlaWdodCkpKX1weGA7CiAgICAgIGVsZW1lbnQuc3R5bGUuYm90dG9tID0gJ2F1dG8nOwogICAgfQogICAgZnVuY3Rpb24gc3luY0NhbGVuZGFyV2Vla0xhYmVsKCl7CiAgICAgIGNvbnN0IGV4aXN0aW5nPVsuLi5kb2N1bWVudC5xdWVyeVNlbGVjdG9yQWxsKCdbZGF0YS1meXppb24td2Vl",
      "ay1sYWJlbF0sI2Z5emlvbi1wbHVzLWNhbGVuZGFyLXdlZWsnKV07CiAgICAgIGlmKCFwcmVmZXJlbmNlcy5jYWxlbmRhcldlZWtMYWJlbCl7ZXhpc3RpbmcuZm9yRWFjaChsYWJlbD0+bGFiZWwucmVtb3ZlKCkpO3JldHVybjt9CiAgICAgIGlmKCEvXlwvY2FsZW5kYXIoPzpcL3wkKS8udGVzdChsb2NhdGlvbi5wYXRobmFtZSkpe2V4aXN0aW5nLmZvckVhY2gobGFiZWw9PmxhYmVsLnJlbW92ZSgpKTtyZXR1cm47fQogICAgICBjb25zdCB2aXNpYmxlPWU9PmUuZ2V0Q2xpZW50UmVjdHMoKS5sZW5ndGg+MDsKICAgICAgbGV0IGhlYWRlcnM9Wy4uLmRvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGwoJy5kYXktaGVhZGVyX19kYXRlJyldLmZpbHRlcih2aXNpYmxlKTsKICAgICAgaWYoIWhlYWRlcnMubGVuZ3RoKWhlYWRlcnM9Wy4uLmRvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGwoJy5mYy1jb2wtaGVhZGVyLWNlbGxbZGF0YS1kYXRlXSAuZmMtY29sLWhlYWRlci1jZWxsLWN1c2hpb24nKV0uZmlsdGVyKHZpc2libGUpOwogICAgICBjb25zdCBkYXRlcz1bLi4uZG9jdW1lbnQucXVlcnlTZWxlY3RvckFsbCgnLmZjLXRpbWVncmlkLWNvbFtkYXRhLWRhdGVdLC5mYy1jb2wtaGVhZGVyLWNlbGxbZGF0YS1kYXRlXSwuZmMtZGF5Z3JpZC1kYXlbZGF0YS1kYXRlXScpXS5maWx0ZXIodmlzaWJsZSkubWFwKGU9PmUuZGF0YXNldC5kYXRlKTsKICAgICAgY29uc3QgdXNlZD1uZXcgU2V0KCk7CiAgICAgIGZvcihjb25zdCBoZWFkZXIgb2YgaGVhZGVycyl7CiAgICAgICAg",
      "Y29uc3Qgb2xkPWV4aXN0aW5nLmZpbmQobGFiZWw9PmxhYmVsLnBhcmVudEVsZW1lbnQ9PT1oZWFkZXIpOwogICAgICAgIGNvbnN0IG93bkRhdGU9aGVhZGVyLmNsb3Nlc3QoJ1tkYXRhLWRhdGVdJyk/LmRhdGFzZXQuZGF0ZTsKICAgICAgICBjb25zdCBjb3B5PWhlYWRlci5jbG9uZU5vZGUodHJ1ZSk7Y29weS5xdWVyeVNlbGVjdG9yQWxsKCdbZGF0YS1meXppb24td2Vlay1sYWJlbF0sI2Z5emlvbi1wbHVzLWNhbGVuZGFyLXdlZWsnKS5mb3JFYWNoKGxhYmVsPT5sYWJlbC5yZW1vdmUoKSk7CiAgICAgICAgY29uc3QgbWF0Y2g9LyhcZHsxLDJ9KVwuXHMqKFxkezEsMn0pXC4vLmV4ZWMoY29weS50ZXh0Q29udGVudCk7CiAgICAgICAgY29uc3QgbWF0Y2hlZD1tYXRjaD9kYXRlcy5maWx0ZXIoZGF0ZT0+TnVtYmVyKGRhdGUuc2xpY2UoOCwxMCkpPT09TnVtYmVyKG1hdGNoWzFdKSYmTnVtYmVyKGRhdGUuc2xpY2UoNSw3KSk9PT1OdW1iZXIobWF0Y2hbMl0pKTpbXTsKICAgICAgICBjb25zdCB0ZXh0PWNhbGVuZGFyV2Vla0xhYmVsKG93bkRhdGU/W293bkRhdGVdOm1hdGNoZWQubGVuZ3RoP21hdGNoZWQ6aGVhZGVycy5sZW5ndGg9PT0xP2RhdGVzOltdKTsKICAgICAgICBpZighdGV4dCljb250aW51ZTsKICAgICAgICBjb25zdCBsYWJlbD1vbGR8fGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3NwYW4nKTsKICAgICAgICBsYWJlbC5kYXRhc2V0LmZ5emlvbldlZWtMYWJlbD0ndHJ1ZSc7CiAgICAgICAgbGFiZWwuc3R5bGUuY3NzVGV4dD0nZGlzcGxheTpp",
      "bmxpbmUtYmxvY2s7bWFyZ2luLWxlZnQ6MTJweDtmb250LXNpemU6MTNweDtmb250LXdlaWdodDo2MDA7d2hpdGUtc3BhY2U6bm93cmFwO3ZlcnRpY2FsLWFsaWduOm1pZGRsZTtjb2xvcjojODQyMzQ0JzsKICAgICAgICBsYWJlbC50aXRsZT0nTGljaG9zdCBhIHN1ZG9zdCBwb2RsZSBJU08gxI3DrXNsYSB0w71kbmUuIFTDvWRlbiB6YcSNw61uw6EgcG9uZMSbbMOtbS4nOwogICAgICAgIGlmKGxhYmVsLnRleHRDb250ZW50IT09dGV4dClsYWJlbC50ZXh0Q29udGVudD10ZXh0OwogICAgICAgIGlmKGxhYmVsLnBhcmVudEVsZW1lbnQhPT1oZWFkZXIpaGVhZGVyLmFwcGVuZChsYWJlbCk7CiAgICAgICAgdXNlZC5hZGQobGFiZWwpOwogICAgICB9CiAgICAgIGV4aXN0aW5nLmZpbHRlcihsYWJlbD0+IXVzZWQuaGFzKGxhYmVsKSkuZm9yRWFjaChsYWJlbD0+bGFiZWwucmVtb3ZlKCkpOwogICAgfQogICAgY29uc3QgdG9nZ2xlID0gKCkgPT4geyBlbCgncGFuZWwnKS5oaWRkZW4gPSAhZWwoJ3BhbmVsJykuaGlkZGVuOyBrZWVwSW5zaWRlKGVsKCd3aWRnZXQnKSk7IHJlbmRlcigpOyB9OwogICAgZWwoJ3RvZ2dsZScpLm9uY2xpY2sgPSB0b2dnbGU7IGVsKCdjbG9zZScpLm9uY2xpY2sgPSB0b2dnbGU7CiAgICAvLyBEbGHFvmRpY2UgcG91xb7DrXbDoSBwb3V6ZSByb3pwb3puYW5vdSBjZXN0dSBkZXRhaWx1LCBuZcSNdGUgam3DqW5hIGFuaSB6ZHJhdm90bsOtIMO6ZGFqZS4KICAgIGNvbnN0IGNhcmRUaWxlSG9zdD1kb2N1bWVudC5jcmVhdGVFbGVtZW50",
      "KCdkaXYnKTtjYXJkVGlsZUhvc3QuaWQ9J2Z5emlvbi1wbHVzLXBhdGllbnQtdGlsZSc7CiAgICBjb25zdCB0aWxlUm9vdD1jYXJkVGlsZUhvc3QuYXR0YWNoU2hhZG93KHttb2RlOidvcGVuJ30pOwogICAgdGlsZVJvb3QuaW5uZXJIVE1MPWA8c3R5bGU+CiAgICAgIDpob3N0e2Rpc3BsYXk6YmxvY2s7Zm9udC1mYW1pbHk6QXJpYWwsc2Fucy1zZXJpZjttYXgtd2lkdGg6MTAwJX0KICAgICAgYnV0dG9ue2JveC1zaXppbmc6Ym9yZGVyLWJveDt3aWR0aDoxMDAlO21pbi1oZWlnaHQ6NDRweDtkaXNwbGF5OmZsZXg7YWxpZ24taXRlbXM6Y2VudGVyO2p1c3RpZnktY29udGVudDpjZW50ZXI7Z2FwOjEwcHg7cGFkZGluZzo4cHggMTNweDtib3JkZXI6MXB4IHNvbGlkICNlOGI1YzU7Ym9yZGVyLXJhZGl1czoxMHB4O2JhY2tncm91bmQ6bGluZWFyLWdyYWRpZW50KDEyMGRlZywjZmZmN2ZhLCNmY2VhZjApO2NvbG9yOiM4NDIzNDQ7Zm9udDo3MDAgMTNweC8yMHB4IEFyaWFsLHNhbnMtc2VyaWY7Y3Vyc29yOnBvaW50ZXI7Ym94LXNoYWRvdzowIDJweCA1cHggIzg0MjM0NDBjLGluc2V0IDAgMXB4IDAgI2ZmZmZmZjt0cmFuc2l0aW9uOmJhY2tncm91bmQgLjE2cyBlYXNlLGJvcmRlci1jb2xvciAuMTZzIGVhc2UsYm94LXNoYWRvdyAuMTZzIGVhc2UsdHJhbnNmb3JtIC4xNnMgZWFzZX0KICAgICAgYnV0dG9uOmhvdmVye2JhY2tncm91bmQ6bGluZWFyLWdyYWRpZW50KDEyMGRlZywjZmZmMGY1LCNmOWRjZTcpO2JvcmRlci1jb2xvcjojZDc3YzliO2JveC1zaGFk",
      "b3c6MCA0cHggMTBweCAjODQyMzQ0MWE7dHJhbnNmb3JtOnRyYW5zbGF0ZVkoLTFweCl9CiAgICAgIGJ1dHRvbjphY3RpdmV7dHJhbnNmb3JtOnRyYW5zbGF0ZVkoMCk7Ym94LXNoYWRvdzowIDFweCAzcHggIzg0MjM0NDE2fQogICAgICBidXR0b246Zm9jdXMtdmlzaWJsZXtvdXRsaW5lOjNweCBzb2xpZCAjYTUyMzUyO291dGxpbmUtb2Zmc2V0OjNweH0KICAgICAgLmljb257ZGlzcGxheTpmbGV4O2FsaWduLWl0ZW1zOmNlbnRlcjtqdXN0aWZ5LWNvbnRlbnQ6Y2VudGVyO2ZsZXg6MCAwIDI4cHg7d2lkdGg6MjhweDtoZWlnaHQ6MjhweDtib3JkZXItcmFkaXVzOjhweDtiYWNrZ3JvdW5kOiNhNTIzNTI7Y29sb3I6d2hpdGU7Ym94LXNoYWRvdzowIDJweCA0cHggIzg0MjM0NDIwfQogICAgICAuaWNvbiBzdmd7d2lkdGg6MTdweDtoZWlnaHQ6MTdweDtkaXNwbGF5OmJsb2NrfQogICAgICAuYXJyb3d7Zm9udC1zaXplOjE3cHg7Zm9udC13ZWlnaHQ6NDAwO2NvbG9yOiNhNTIzNTI7bGluZS1oZWlnaHQ6MTt0cmFuc2l0aW9uOnRyYW5zZm9ybSAuMTZzIGVhc2V9CiAgICAgIGJ1dHRvbjpob3ZlciAuYXJyb3d7dHJhbnNmb3JtOnRyYW5zbGF0ZVgoMnB4KX0KICAgICAgQG1lZGlhKHByZWZlcnMtcmVkdWNlZC1tb3Rpb246cmVkdWNlKXtidXR0b24sLmFycm93e3RyYW5zaXRpb246bm9uZX1idXR0b246aG92ZXIsYnV0dG9uOmFjdGl2ZSxidXR0b246aG92ZXIgLmFycm93e3RyYW5zZm9ybTpub25lfX0KICAgICAgQG1lZGlhKGZvcmNlZC1jb2xvcnM6YWN0aXZl",
      "KXtidXR0b257Ym9yZGVyLWNvbG9yOkJ1dHRvblRleHQ7YmFja2dyb3VuZDpCdXR0b25GYWNlO2NvbG9yOkJ1dHRvblRleHR9Lmljb24sLmFycm93e2JhY2tncm91bmQ6QnV0dG9uRmFjZTtjb2xvcjpCdXR0b25UZXh0fX0KICAgIDwvc3R5bGU+PGJ1dHRvbiB0eXBlPSJidXR0b24iIHRpdGxlPSJWb2xuw6kgdGVybcOtbnksIHPDqXJpZSBhIGtvbnRyb2xuw60gbsOhaGxlZCBrYWxlbmTDocWZZSI+PHNwYW4gY2xhc3M9Imljb24iIGFyaWEtaGlkZGVuPSJ0cnVlIj48c3ZnIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0ibm9uZSIgc3Ryb2tlPSJjdXJyZW50Q29sb3IiIHN0cm9rZS13aWR0aD0iMS44IiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiPjxyZWN0IHg9IjMiIHk9IjUiIHdpZHRoPSIxOCIgaGVpZ2h0PSIxNiIgcng9IjMiLz48cGF0aCBkPSJNNyAzdjRtMTAtNHY0TTMgMTBoMThtLTEzIDUgMyAzIDUtNSIvPjwvc3ZnPjwvc3Bhbj48c3Bhbj5OYWrDrXQgdGVybcOtbjwvc3Bhbj48c3BhbiBjbGFzcz0iYXJyb3ciIGFyaWEtaGlkZGVuPSJ0cnVlIj7ihpI8L3NwYW4+PC9idXR0b24+YDsKICAgIGxldCBjYXJkQnV0dG9uU3RhY2s9bnVsbDsKICAgIGZ1bmN0aW9uIGRldGFjaENhcmRUaWxlKCl7CiAgICAgIGNhcmRUaWxlSG9zdC5yZW1vdmUoKTsKICAgICAgaWYoY2FyZEJ1dHRvblN0YWNrKXsKICAgICAgICBjb25zdCBwYXJlbnQ9Y2FyZEJ1dHRvblN0YWNrLnBhcmVudE5vZGU7CiAgICAgICAgaWYocGFyZW50",
      "KXt3aGlsZShjYXJkQnV0dG9uU3RhY2suZmlyc3RDaGlsZClwYXJlbnQuaW5zZXJ0QmVmb3JlKGNhcmRCdXR0b25TdGFjay5maXJzdENoaWxkLGNhcmRCdXR0b25TdGFjayk7Y2FyZEJ1dHRvblN0YWNrLnJlbW92ZSgpO30KICAgICAgICBjYXJkQnV0dG9uU3RhY2s9bnVsbDsKICAgICAgfQogICAgfQoKICAgIGNvbnN0IGNhcmRDb250ZXh0PWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3AnKTtjYXJkQ29udGV4dC5zdHlsZS5jc3NUZXh0PSdwYWRkaW5nOjEwcHg7YmFja2dyb3VuZDojZWRmOGY2O2JvcmRlci1yYWRpdXM6N3B4O2ZvbnQtc2l6ZToxMnB4JztjYXJkQ29udGV4dC5oaWRkZW49dHJ1ZTsKICAgIGVsKCdoZWFkaW5nJykuYWZ0ZXIoY2FyZENvbnRleHQpOwogICAgbGV0IGFjdGl2ZUNhcmRQYXRoPW51bGwsIGJvb2tpbmdQYXRpZW50SWQ9bnVsbCwgdm91Y2hlclBhdGllbnRJZD1udWxsOwogICAgY29uc3Qgdm91Y2hlckNvdW50ZXJzPW5ldyBXZWFrTWFwKCk7bGV0IHZvdWNoZXJDb3VudGVyU2VxdWVuY2U9MDsKICAgIGZ1bmN0aW9uIHN5bmNWaXNpdFZvdWNoZXJDb3VudGVyKCl7CiAgICAgIGlmKCFwcmVmZXJlbmNlcy52b3VjaGVyQ291bnRlcil7ZG9jdW1lbnQucXVlcnlTZWxlY3RvckFsbCgnW2RhdGEtZnl6aW9uLXZvdWNoZXItY291bnRlcl0nKS5mb3JFYWNoKGJveD0+Ym94LnJlbW92ZSgpKTtyZXR1cm47fQogICAgICBsZXQgZm9ybTt0cnl7Zm9ybT12aXNpdEZvcm0oKTt9Y2F0Y2goXyl7cmV0dXJuO30KICAgICAgaWYoIWZvcm0pcmV0",
      "dXJuOwogICAgICBjb25zdCBncm91cD1mb3JtLnF1ZXJ5U2VsZWN0b3IoJy5kYXRlLXRpbWVfX2lucHV0LWdyb3VwJyksZGF0ZUlucHV0PWdyb3VwPy5xdWVyeVNlbGVjdG9yKCdpbnB1dC5xLWZpZWxkX19uYXRpdmUnKTsKICAgICAgaWYoIWRhdGVJbnB1dClyZXR1cm47CiAgICAgIGxldCBmaWVsZElkPW51bGw7dHJ5e2ZpZWxkSWQ9dmlzaXRQYXRpZW50SWQoZm9ybSk7fWNhdGNoKF8pe3JldHVybjt9CiAgICAgIGNvbnN0IHJvdXRlSWQ9cGF0aWVudENhcmRLZXkobG9jYXRpb24ucGF0aG5hbWUpLHF1ZXJ5SWQ9bmV3IFVSTFNlYXJjaFBhcmFtcyhsb2NhdGlvbi5zZWFyY2gpLmdldCgncGF0aWVudElkJyk7CiAgICAgIGNvbnN0IGlkcz1bZmllbGRJZCxyb3V0ZUlkLHF1ZXJ5SWRdLmZpbHRlcihCb29sZWFuKTtsZXQga2V5PWlkcy5sZW5ndGgmJm5ldyBTZXQoaWRzKS5zaXplPT09MT9pZHNbMF06bnVsbDsKICAgICAgbGV0IGNsaWVudE5hbWU9Jyc7dHJ5e2NsaWVudE5hbWU9dmlzaXRGaWVsZChmb3JtLCdLbGllbnQnKS5xdWVyeVNlbGVjdG9yKCcucS1maWVsZF9fbmF0aXZlIC5lbGxpcHNpcycpPy50ZXh0Q29udGVudC50cmltKCl8fCcnO31jYXRjaChfKXt9CiAgICAgIGxldCBjb3VudGVyPXZvdWNoZXJDb3VudGVycy5nZXQoZm9ybSk7CiAgICAgIGlmKGNvdW50ZXI/LmNsaWVudE5hbWUmJmNsaWVudE5hbWUmJmNvdW50ZXIuY2xpZW50TmFtZSE9PWNsaWVudE5hbWUmJiFmaWVsZElkKWNvdW50ZXIudW52ZXJpZmllZEtleT1rZXk7CiAgICAgIGlm",
      "KGNvdW50ZXI/LnVudmVyaWZpZWRLZXkmJmNvdW50ZXIudW52ZXJpZmllZEtleT09PWtleSYmIWZpZWxkSWQpa2V5PW51bGw7CiAgICAgIGNvbnN0IHNpZ25hdHVyZT0oa2V5fHwndW5rbm93bicpKyd8JytjbGllbnROYW1lOwogICAgICBpZighY291bnRlcil7CiAgICAgICAgY29uc3QgYm94PWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3NlY3Rpb24nKTtib3guZGF0YXNldC5meXppb25Wb3VjaGVyQ291bnRlcj0ndHJ1ZSc7Ym94LnN0eWxlLmNzc1RleHQ9J2Rpc3BsYXk6YmxvY2s7cG9zaXRpb246c3RhdGljO2JveC1zaXppbmc6Ym9yZGVyLWJveDtmbGV4OjAgMCBhdXRvO2FsaWduLXNlbGY6c3RyZXRjaDtncmlkLWNvbHVtbjoxIC8gLTE7d2lkdGg6MTAwJTttaW4td2lkdGg6MDttYXgtd2lkdGg6MTAwJTttYXJnaW46OHB4IDAgMTRweDtwYWRkaW5nOjEycHg7Ym9yZGVyOjFweCBzb2xpZCAjYjVkNGM3O2JvcmRlci1yYWRpdXM6OHB4O2JhY2tncm91bmQ6I2YxZmFmNjtjbGVhcjpib3RoO292ZXJmbG93LXdyYXA6YW55d2hlcmUnOwogICAgICAgIGNvbnN0IGxhYmVsPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2xhYmVsJyk7bGFiZWwudGV4dENvbnRlbnQ9J1Z5c3RhdmVuw60gRlQgcG91a2F6dSc7bGFiZWwuaHRtbEZvcj0nZnl6aW9uLXZpc2l0LXZvdWNoZXItaXNzdWVkLScrKCsrdm91Y2hlckNvdW50ZXJTZXF1ZW5jZSk7bGFiZWwuc3R5bGUuY3NzVGV4dD0nZGlzcGxheTpibG9jaztmb250LXNpemU6MTNweDttYXJnaW4tYm90dG9tOjVweCc7CiAg",
      "ICAgICAgY29uc3QgaW5wdXQ9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnaW5wdXQnKTtpbnB1dC50eXBlPSdkYXRlJztpbnB1dC5pZD1sYWJlbC5odG1sRm9yO2lucHV0LnN0eWxlLmNzc1RleHQ9J3BhZGRpbmc6N3B4O2JvcmRlcjoxcHggc29saWQgI2I1YzVjZTtib3JkZXItcmFkaXVzOjVweDtiYWNrZ3JvdW5kOndoaXRlO2NvbG9yOiMyMDM3NDMnOwogICAgICAgIGNvbnN0IG91dHB1dD1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdwJyk7b3V0cHV0LnNldEF0dHJpYnV0ZSgncm9sZScsJ3N0YXR1cycpO291dHB1dC5zZXRBdHRyaWJ1dGUoJ2FyaWEtbGl2ZScsJ3BvbGl0ZScpO291dHB1dC5zdHlsZS5jc3NUZXh0PSdtYXJnaW46OHB4IDAgMDtmb250LXNpemU6MTRweDtmb250LXdlaWdodDo2MDAnOwogICAgICAgIGNvbnN0IGhpbnQ9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgncCcpO2hpbnQudGV4dENvbnRlbnQ9J0xpbWl0IDQwIGRuw60gc2Ugdnp0YWh1amUgbmEgcHJ2bsOtIG7DoXbFoXTEm3Z1LiBVIGRhbMWhw61jaCBuw6F2xaF0xJt2IHPDqXJpZSBtxa/FvmUgYsO9dCBwb8SNZXQgZG7DrSB2ecWhxaHDrS4nO2hpbnQuc3R5bGUuY3NzVGV4dD0nZm9udC1zaXplOjEycHg7bWFyZ2luOjZweCAwIDA7Y29sb3I6IzQ3NTU2OSc7CiAgICAgICAgYm94LmFwcGVuZChsYWJlbCxpbnB1dCxvdXRwdXQsaGludCk7Y291bnRlcj17Ym94LGlucHV0LG91dHB1dCxzaWduYXR1cmU6bnVsbCxrZXk6bnVsbH07dm91Y2hlckNvdW50ZXJzLnNldChmb3JtLGNvdW50",
      "ZXIpOwogICAgICAgIGlucHV0LmFkZEV2ZW50TGlzdGVuZXIoJ2lucHV0JywoKT0+ewogICAgICAgICAgaWYoY291bnRlci5rZXkpe2VsKCd2b3VjaGVyLWlzc3VlZCcpLnZhbHVlPWlucHV0LnZhbHVlO3ZvdWNoZXJQYXRpZW50SWQ9Y291bnRlci5rZXk7cmVtZW1iZXJTZWFyY2hEcmFmdCgpO30KICAgICAgICAgIHN5bmNWaXNpdFZvdWNoZXJDb3VudGVyKCk7CiAgICAgICAgfSk7CiAgICAgICAgZm9ybS5hZGRFdmVudExpc3RlbmVyKCdpbnB1dCcsc3luY1Zpc2l0Vm91Y2hlckNvdW50ZXIpO2Zvcm0uYWRkRXZlbnRMaXN0ZW5lcignY2hhbmdlJyxzeW5jVmlzaXRWb3VjaGVyQ291bnRlcik7CiAgICAgIH0KICAgICAgaWYoY2xpZW50TmFtZSljb3VudGVyLmNsaWVudE5hbWU9Y2xpZW50TmFtZTsKICAgICAgY29uc3QgZGF0ZVJvdz1ncm91cC5jbG9zZXN0KCcuZGF0ZS10aW1lJyksYW5jaG9yPWRhdGVSb3cmJmZvcm0uY29udGFpbnMoZGF0ZVJvdyk/ZGF0ZVJvdzpncm91cDsKICAgICAgaWYoY291bnRlci5ib3gucHJldmlvdXNFbGVtZW50U2libGluZyE9PWFuY2hvcilhbmNob3IuYWZ0ZXIoY291bnRlci5ib3gpOwogICAgICBpZihjb3VudGVyLnNpZ25hdHVyZSE9PXNpZ25hdHVyZSl7CiAgICAgICAgY291bnRlci5zaWduYXR1cmU9c2lnbmF0dXJlO2NvdW50ZXIua2V5PWtleTtjb3VudGVyLmlucHV0LnZhbHVlPScnOwogICAgICAgIGlmKGtleSYma2V5PT09dm91Y2hlclBhdGllbnRJZCljb3VudGVyLmlucHV0LnZhbHVlPWVsKCd2b3VjaGVyLWlz",
      "c3VlZCcpLnZhbHVlOwogICAgICAgIGVsc2UgaWYoa2V5KXRyeXtjb25zdCBzYXZlZD1KU09OLnBhcnNlKHNlc3Npb25TdG9yYWdlLmdldEl0ZW0oJ2Z5emlvbi1wbHVzLXNlYXJjaC1kcmFmdC12MTonK2tleSl8fCdudWxsJyk7aWYoc2F2ZWQ/LnNjaGVtYT09PTEmJnZvdWNoZXJWaXNpdFN0YXR1cyhzYXZlZC52b3VjaGVyLHNhdmVkLnZvdWNoZXIpLmtpbmQ9PT0nb2snKWNvdW50ZXIuaW5wdXQudmFsdWU9c2F2ZWQudm91Y2hlcjt9Y2F0Y2goXyl7fQogICAgICB9CiAgICAgIGlmKGtleSYma2V5PT09dm91Y2hlclBhdGllbnRJZCl7CiAgICAgICAgaWYoY291bnRlci5sYXN0UGFuZWxWYWx1ZSE9PWVsKCd2b3VjaGVyLWlzc3VlZCcpLnZhbHVlKWNvdW50ZXIuaW5wdXQudmFsdWU9ZWwoJ3ZvdWNoZXItaXNzdWVkJykudmFsdWU7CiAgICAgICAgY291bnRlci5sYXN0UGFuZWxWYWx1ZT1lbCgndm91Y2hlci1pc3N1ZWQnKS52YWx1ZTsKICAgICAgfWVsc2UgY291bnRlci5sYXN0UGFuZWxWYWx1ZT1udWxsOwogICAgICBjb25zdCByZXN1bHQ9dm91Y2hlclZpc2l0U3RhdHVzKGNvdW50ZXIuaW5wdXQudmFsdWUsZGF0ZUlucHV0LnZhbHVlKSx3YXJuaW5nPVsnbGF0ZScsJ2JlZm9yZScsJ2ludmFsaWQnXS5pbmNsdWRlcyhyZXN1bHQua2luZCk7CiAgICAgIGNvdW50ZXIuYm94LmRhdGFzZXQuc3RhdHVzPXJlc3VsdC5raW5kO2NvdW50ZXIuYm94LnN0eWxlLmJhY2tncm91bmQ9d2FybmluZz8nI2ZmZjBlZSc6JyNmMWZhZjYnO2NvdW50ZXIuYm94LnN0eWxl",
      "LmJvcmRlckNvbG9yPXdhcm5pbmc/JyNjMzQ2MzInOicjYjVkNGM3JzsKICAgICAgY291bnRlci5vdXRwdXQuc3R5bGUuY29sb3I9d2FybmluZz8nI2E0MjMxOCc6JyMxNzZiNTAnO2lmKGNvdW50ZXIub3V0cHV0LnRleHRDb250ZW50IT09cmVzdWx0LnRleHQpY291bnRlci5vdXRwdXQudGV4dENvbnRlbnQ9cmVzdWx0LnRleHQ7CiAgICB9CiAgICB0aWxlUm9vdC5xdWVyeVNlbGVjdG9yKCdidXR0b24nKS5vbmNsaWNrPSgpPT57CiAgICAgIGNvbnN0IGtleT1wYXRpZW50Q2FyZEtleShsb2NhdGlvbi5wYXRobmFtZSk7aWYoIWtleSlyZXR1cm47CiAgICAgIGlmKHZvdWNoZXJQYXRpZW50SWQhPT1rZXkpe2VsKCd2b3VjaGVyLWlzc3VlZCcpLnZhbHVlPScnO2NsZWFyKCk7cmVzdWx0TG9hZGVkPW51bGw7fQogICAgICB2b3VjaGVyUGF0aWVudElkPWtleTsKICAgICAgYWN0aXZlQ2FyZFBhdGg9bG9jYXRpb24ucGF0aG5hbWU7Ym9va2luZ1BhdGllbnRJZD1rZXk7CiAgICAgIGNhcmRDb250ZXh0LnRleHRDb250ZW50PSdPdGV2xZllbm8geiBrYXJ0eSBrbGllbnRhIMSNLiAnK2tleSsnLiBWeWJlcnRlIHRlcm3DrW4gYSBrbGlrbsSbdGUgbmEgUMWZaXByYXZpdCBuw6F2xaF0xJt2dS4gRnl6aW9uKyBvdGV2xZllICsgTsOhdsWhdMSbdmEsIHBvxI1rw6EgbmEga2xpZW50YSBhIGRvcGxuw60gw7pkYWplIHRlcm3DrW51Lic7CiAgICAgIGNhcmRDb250ZXh0LmhpZGRlbj1mYWxzZTtlbCgncGFuZWwnKS5oaWRkZW49ZmFsc2U7a2VlcEluc2lkZShlbCgnd2lk",
      "Z2V0JykpO3JlbmRlcigpOwogICAgICBpZighc3RhdGUudHJhbnNwb3J0KWVsKCduYXZpZ2F0aW9uJykudGV4dENvbnRlbnQ9J1BybyBuYcSNdGVuw60gZG9zdHVwbm9zdGkgbmVqcHJ2ZSBvdGV2xZlldGUgYsSbxb5uw70ga2FsZW5kw6HFmSBGeXppb251LiBQb3TDqSBzZSB2cmHFpXRlIG5hIGthcnR1IGtsaWVudGEuJzsKICAgICAgZWwoJ2Nsb3NlJykuZm9jdXMoKTsKICAgIH07CiAgICBjb25zdCBuYXRpdmVWaXNpdFNlYXJjaEJ1dHRvbnM9bmV3IE1hcCgpOwogICAgZnVuY3Rpb24gc3luY05hdGl2ZVZpc2l0U2VhcmNoKCl7CiAgICAgIGxldCBmb3JtOwogICAgICB0cnl7Zm9ybT12aXNpdEZvcm0oKTt9Y2F0Y2goXyl7cmV0dXJuO30KICAgICAgY29uc3QgdGFyZ2V0cz1uZXcgU2V0KGZvcm0/Wy4uLmZvcm0ucXVlcnlTZWxlY3RvckFsbCgnYnV0dG9uLGFbcm9sZT0iYnV0dG9uIl0sYS5xLWJ0bicpXQogICAgICAgIC5maWx0ZXIoYnV0dG9uPT5uZXdWaXNpdEJ1dHRvblRleHQoYnV0dG9uKT09PSduYWppdCB0ZXJtaW4nKTpbXSk7CiAgICAgIGZvcihjb25zdCBbYnV0dG9uLHByZXZpb3VzXSBvZiBuYXRpdmVWaXNpdFNlYXJjaEJ1dHRvbnMpewogICAgICAgIGlmKHRhcmdldHMuaGFzKGJ1dHRvbikpY29udGludWU7CiAgICAgICAgaWYocHJldmlvdXMudmFsdWUpYnV0dG9uLnN0eWxlLnNldFByb3BlcnR5KCdkaXNwbGF5JyxwcmV2aW91cy52YWx1ZSxwcmV2aW91cy5wcmlvcml0eSk7CiAgICAgICAgZWxzZSBidXR0b24uc3R5bGUucmVtb3ZlUHJv",
      "cGVydHkoJ2Rpc3BsYXknKTsKICAgICAgICBuYXRpdmVWaXNpdFNlYXJjaEJ1dHRvbnMuZGVsZXRlKGJ1dHRvbik7CiAgICAgIH0KICAgICAgZm9yKGNvbnN0IGJ1dHRvbiBvZiB0YXJnZXRzKXsKICAgICAgICBpZighbmF0aXZlVmlzaXRTZWFyY2hCdXR0b25zLmhhcyhidXR0b24pKW5hdGl2ZVZpc2l0U2VhcmNoQnV0dG9ucy5zZXQoYnV0dG9uLHsKICAgICAgICAgIHZhbHVlOmJ1dHRvbi5zdHlsZS5nZXRQcm9wZXJ0eVZhbHVlKCdkaXNwbGF5JykscHJpb3JpdHk6YnV0dG9uLnN0eWxlLmdldFByb3BlcnR5UHJpb3JpdHkoJ2Rpc3BsYXknKQogICAgICAgIH0pOwogICAgICAgIGJ1dHRvbi5zdHlsZS5zZXRQcm9wZXJ0eSgnZGlzcGxheScsJ25vbmUnLCdpbXBvcnRhbnQnKTsKICAgICAgfQogICAgfQogICAgY29uc3QgaGlkZGVuTmF0aXZlVmlzaXRCdXR0b25zPW5ldyBNYXAoKTsKICAgIGZ1bmN0aW9uIHN5bmNOYXRpdmVWaXNpdEJ1dHRvbigpewogICAgICBjb25zdCBvbkNhcmQ9ISFwYXRpZW50Q2FyZEtleShsb2NhdGlvbi5wYXRobmFtZSkmJiEvXC9uZXdcLz8kLy50ZXN0KGxvY2F0aW9uLnBhdGhuYW1lKTsKICAgICAgY29uc3QgdGFyZ2V0cz1uZXcgU2V0KHByZWZlcmVuY2VzLmhpZGVOYXRpdmVWaXNpdEJ1dHRvbiYmb25DYXJkP1suLi5kb2N1bWVudC5xdWVyeVNlbGVjdG9yQWxsKCdidXR0b24sYScpXS5maWx0ZXIoYnV0dG9uPT4KICAgICAgICAodmlzaXRWaXNpYmxlKGJ1dHRvbil8fGhpZGRlbk5hdGl2ZVZpc2l0QnV0dG9ucy5oYXMoYnV0",
      "dG9uKSkmJiFidXR0b24uY2xvc2VzdCgnZm9ybSxbcm9sZT0iZGlhbG9nIl0sLnEtZGlhbG9nJykmJgogICAgICAgIFsnbm92YSBuYXZzdGV2YScsJ25hdnN0ZXZhJ10uaW5jbHVkZXMobmV3VmlzaXRCdXR0b25UZXh0KGJ1dHRvbikpKTpbXSk7CiAgICAgIGZvcihjb25zdCBbYnV0dG9uLHByZXZpb3VzXSBvZiBoaWRkZW5OYXRpdmVWaXNpdEJ1dHRvbnMpewogICAgICAgIGlmKHRhcmdldHMuaGFzKGJ1dHRvbikpY29udGludWU7CiAgICAgICAgaWYocHJldmlvdXMudmFsdWUpYnV0dG9uLnN0eWxlLnNldFByb3BlcnR5KCdkaXNwbGF5JyxwcmV2aW91cy52YWx1ZSxwcmV2aW91cy5wcmlvcml0eSk7CiAgICAgICAgZWxzZSBidXR0b24uc3R5bGUucmVtb3ZlUHJvcGVydHkoJ2Rpc3BsYXknKTsKICAgICAgICBidXR0b24ucmVtb3ZlQXR0cmlidXRlKCdkYXRhLWZ5emlvbi1wbHVzLWhpZGRlbi1uZXctdmlzaXQnKTtoaWRkZW5OYXRpdmVWaXNpdEJ1dHRvbnMuZGVsZXRlKGJ1dHRvbik7CiAgICAgIH0KICAgICAgZm9yKGNvbnN0IGJ1dHRvbiBvZiB0YXJnZXRzKXsKICAgICAgICBpZighaGlkZGVuTmF0aXZlVmlzaXRCdXR0b25zLmhhcyhidXR0b24pKWhpZGRlbk5hdGl2ZVZpc2l0QnV0dG9ucy5zZXQoYnV0dG9uLHt2YWx1ZTpidXR0b24uc3R5bGUuZ2V0UHJvcGVydHlWYWx1ZSgnZGlzcGxheScpLHByaW9yaXR5OmJ1dHRvbi5zdHlsZS5nZXRQcm9wZXJ0eVByaW9yaXR5KCdkaXNwbGF5Jyl9KTsKICAgICAgICBidXR0b24uc2V0QXR0cmlidXRlKCdkYXRh",
      "LWZ5emlvbi1wbHVzLWhpZGRlbi1uZXctdmlzaXQnLCcnKTtidXR0b24uc3R5bGUuc2V0UHJvcGVydHkoJ2Rpc3BsYXknLCdub25lJywnaW1wb3J0YW50Jyk7CiAgICAgIH0KICAgIH0KICAgIGZ1bmN0aW9uIHN5bmNQYXRpZW50VGlsZSgpewogICAgICBzeW5jVmlzaXRWb3VjaGVyQ291bnRlcigpOwogICAgICBzeW5jTmF0aXZlVmlzaXRTZWFyY2goKTtzeW5jTmF0aXZlVmlzaXRCdXR0b24oKTsKICAgICAgaWYoIXByZWZlcmVuY2VzLmJvb2tpbmdNb2R1bGUpe2RldGFjaENhcmRUaWxlKCk7Ym9va2luZ1BhdGllbnRJZD1udWxsO2FjdGl2ZUNhcmRQYXRoPW51bGw7Y2FyZENvbnRleHQuaGlkZGVuPXRydWU7Y2FyZENvbnRleHQudGV4dENvbnRlbnQ9Jyc7cmV0dXJuO30KICAgICAgY29uc3Qga2V5PXBhdGllbnRDYXJkS2V5KGxvY2F0aW9uLnBhdGhuYW1lKTsKICAgICAgaWYoa2V5JiZ2b3VjaGVyUGF0aWVudElkJiZrZXkhPT12b3VjaGVyUGF0aWVudElkKXtlbCgndm91Y2hlci1pc3N1ZWQnKS52YWx1ZT0nJzt2b3VjaGVyUGF0aWVudElkPW51bGw7Y2xlYXIoKTtyZXN1bHRMb2FkZWQ9bnVsbDt9CiAgICAgIGlmKGtleSYmYm9va2luZ1BhdGllbnRJZCYma2V5IT09Ym9va2luZ1BhdGllbnRJZCl7Ym9va2luZ1BhdGllbnRJZD1udWxsO2FjdGl2ZUNhcmRQYXRoPW51bGw7Y2FyZENvbnRleHQuaGlkZGVuPXRydWU7Y2FyZENvbnRleHQudGV4dENvbnRlbnQ9Jyc7fQogICAgICBpZigha2V5KXtkZXRhY2hDYXJkVGlsZSgpO3JldHVybjt9CiAgICAgIGNv",
      "bnN0IGJ1dHRvbnM9Wy4uLmRvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGwoJ2J1dHRvbixhJyldLmZpbHRlcihidXR0b249Pih2aXNpdFZpc2libGUoYnV0dG9uKXx8YnV0dG9uLmhhc0F0dHJpYnV0ZSgnZGF0YS1meXppb24tcGx1cy1oaWRkZW4tbmV3LXZpc2l0JykpJiYKICAgICAgICAhYnV0dG9uLmNsb3Nlc3QoJ2Zvcm0sW3JvbGU9ImRpYWxvZyJdLC5xLWRpYWxvZycpJiZbJ25vdmEgbmF2c3RldmEnLCduYXZzdGV2YSddLmluY2x1ZGVzKG5ld1Zpc2l0QnV0dG9uVGV4dChidXR0b24pKSk7CiAgICAgIGlmKGJ1dHRvbnMubGVuZ3RoIT09MSl7ZGV0YWNoQ2FyZFRpbGUoKTtyZXR1cm47fQogICAgICBjb25zdCBhbmNob3I9YnV0dG9uc1swXTsKICAgICAgaWYoY2FyZEJ1dHRvblN0YWNrJiZhbmNob3IucGFyZW50RWxlbWVudD09PWNhcmRCdXR0b25TdGFjayl7CiAgICAgICAgaWYoY2FyZFRpbGVIb3N0LnBhcmVudEVsZW1lbnQhPT1jYXJkQnV0dG9uU3RhY2spY2FyZEJ1dHRvblN0YWNrLnByZXBlbmQoY2FyZFRpbGVIb3N0KTtyZXR1cm47CiAgICAgIH0KICAgICAgZGV0YWNoQ2FyZFRpbGUoKTsKICAgICAgY2FyZEJ1dHRvblN0YWNrPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2RpdicpO2NhcmRCdXR0b25TdGFjay5jbGFzc05hbWU9J2Z5emlvbi1wbHVzLXZpc2l0LXN0YWNrJzsKICAgICAgY2FyZEJ1dHRvblN0YWNrLnN0eWxlLmNzc1RleHQ9J2Rpc3BsYXk6aW5saW5lLWZsZXg7ZmxleC1kaXJlY3Rpb246Y29sdW1uO2FsaWduLWl0ZW1zOnN0cmV0",
      "Y2g7Z2FwOjZweDttYXgtd2lkdGg6MTAwJTt2ZXJ0aWNhbC1hbGlnbjp0b3AnOwogICAgICBhbmNob3IuYmVmb3JlKGNhcmRCdXR0b25TdGFjayk7Y2FyZEJ1dHRvblN0YWNrLmFwcGVuZChjYXJkVGlsZUhvc3QsYW5jaG9yKTsKCiAgICB9CiAgICBzeW5jUGF0aWVudFRpbGUoKTtzZXRJbnRlcnZhbChzeW5jUGF0aWVudFRpbGUsODAwKTsKCiAgICBmdW5jdGlvbiBkcmFnZ2FibGUoaGFuZGxlLCB0YXJnZXQpIHsKICAgICAgbGV0IGRyYWcgPSBudWxsLCBzdXBwcmVzcyA9IGZhbHNlOwogICAgICBoYW5kbGUuYWRkRXZlbnRMaXN0ZW5lcigncG9pbnRlcmRvd24nLCBlID0+IHsKICAgICAgICBpZiAoZS5idXR0b24gIT09IDAgfHwgZS50YXJnZXQuY2xvc2VzdCgnYnV0dG9uJykgJiYgZS50YXJnZXQgIT09IGhhbmRsZSkgcmV0dXJuOwogICAgICAgIGNvbnN0IGJveCA9IHRhcmdldC5nZXRCb3VuZGluZ0NsaWVudFJlY3QoKTsKICAgICAgICBkcmFnID0geyBpZDogZS5wb2ludGVySWQsIHg6IGUuY2xpZW50WCwgeTogZS5jbGllbnRZLCBsZWZ0OiBib3gubGVmdCwgdG9wOiBib3gudG9wLCBtb3ZlZDogZmFsc2UgfTsKICAgICAgICBzdXBwcmVzcyA9IGZhbHNlOyBoYW5kbGUuc2V0UG9pbnRlckNhcHR1cmUoZS5wb2ludGVySWQpOwogICAgICB9KTsKICAgICAgaGFuZGxlLmFkZEV2ZW50TGlzdGVuZXIoJ3BvaW50ZXJtb3ZlJywgZSA9PiB7CiAgICAgICAgaWYgKCFkcmFnIHx8IGRyYWcuaWQgIT09IGUucG9pbnRlcklkKSByZXR1cm47CiAgICAgICAgY29u",
      "c3QgZHggPSBlLmNsaWVudFggLSBkcmFnLngsIGR5ID0gZS5jbGllbnRZIC0gZHJhZy55OwogICAgICAgIGlmIChNYXRoLmh5cG90KGR4LCBkeSkgPCA0ICYmICFkcmFnLm1vdmVkKSByZXR1cm47CiAgICAgICAgZHJhZy5tb3ZlZCA9IHRydWU7CiAgICAgICAgdGFyZ2V0LnN0eWxlLmxlZnQgPSBgJHtkcmFnLmxlZnQgKyBkeH1weGA7IHRhcmdldC5zdHlsZS50b3AgPSBgJHtkcmFnLnRvcCArIGR5fXB4YDsgdGFyZ2V0LnN0eWxlLmJvdHRvbSA9ICdhdXRvJzsKICAgICAgICBrZWVwSW5zaWRlKHRhcmdldCk7CiAgICAgIH0pOwogICAgICBjb25zdCBlbmQgPSBlID0+IHsKICAgICAgICBpZiAoIWRyYWcgfHwgZHJhZy5pZCAhPT0gZS5wb2ludGVySWQpIHJldHVybjsKICAgICAgICBzdXBwcmVzcyA9IGRyYWcubW92ZWQ7CiAgICAgICAgaWYoZHJhZy5tb3ZlZCl7Y29uc3QgYm94PXRhcmdldC5nZXRCb3VuZGluZ0NsaWVudFJlY3QoKTtwcmVmZXJlbmNlcy5wb3NpdGlvbj17eDpNYXRoLm1heCgwLGJveC5sZWZ0KSx5Ok1hdGgubWF4KDAsYm94LnRvcCl9O3BlcnNpc3RQcmVmZXJlbmNlcygpO30KICAgICAgICBkcmFnID0gbnVsbDsKICAgICAgICBpZiAoaGFuZGxlLmhhc1BvaW50ZXJDYXB0dXJlKGUucG9pbnRlcklkKSkgaGFuZGxlLnJlbGVhc2VQb2ludGVyQ2FwdHVyZShlLnBvaW50ZXJJZCk7CiAgICAgICAgc2V0VGltZW91dCgoKSA9PiB7IHN1cHByZXNzID0gZmFsc2U7IH0sIDApOwogICAgICB9OwogICAgICBoYW5kbGUuYWRkRXZlbnRMaXN0ZW5l",
      "cigncG9pbnRlcnVwJywgZW5kKTsgaGFuZGxlLmFkZEV2ZW50TGlzdGVuZXIoJ3BvaW50ZXJjYW5jZWwnLCBlbmQpOwogICAgICBoYW5kbGUuYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCBlID0+IHsgaWYgKHN1cHByZXNzKSB7IGUucHJldmVudERlZmF1bHQoKTsgZS5zdG9wSW1tZWRpYXRlUHJvcGFnYXRpb24oKTsgfSB9LCB0cnVlKTsKICAgIH0KICAgIGRyYWdnYWJsZShlbCgndG9nZ2xlJyksIGVsKCd3aWRnZXQnKSk7IGRyYWdnYWJsZShlbCgnaGVhZGluZycpLCBlbCgnd2lkZ2V0JykpOwogICAgd2luZG93LmFkZEV2ZW50TGlzdGVuZXIoJ3Jlc2l6ZScsICgpID0+IGtlZXBJbnNpZGUoZWwoJ3dpZGdldCcpKSk7CiAgICBmb3IgKGNvbnN0IGlkIG9mIFsndGhlcmFwaXN0JywgJ2R1cmF0aW9uJywgJ2Zyb20nLCAnZGF5cyddKSBlbChpZCkub25pbnB1dCA9ICgpID0+IHsgY2xlYXIoKTsgcmVzdWx0TG9hZGVkID0gbnVsbDsgcmVuZGVyKCk7IH07CiAgICBlbCgndGhlcmFwaXN0Jykub25jaGFuZ2UgPSAoKSA9PiB7ZWwoJ3RoZXJhcGlzdCcpLm9uaW5wdXQoKTtzYXZlVGhlcmFwaXN0U2VsZWN0aW9uKCk7fTsKICAgIGZvcihjb25zdCBpbnB1dCBvZiBbLi4ucGF0aWVudERheXMudmFsdWVzKCksZWwoJ3BhdGllbnQtZnJvbScpLGVsKCdwYXRpZW50LXRvJyldKWlucHV0Lm9uY2hhbmdlPSgpPT57Y2xlYXIoKTtyZXN1bHRMb2FkZWQ9bnVsbDt9OwogICAgZWwoJ2ZpcnN0LXdpdGhpbjQwJykub25jaGFuZ2U9KCk9PnsKICAgICAgcHJlZmVyZW5jZXM9",
      "dmFsaWRhdGVQcmVmZXJlbmNlcyh7Li4ucHJlZmVyZW5jZXMsZmlyc3RXaXRoaW40MDplbCgnZmlyc3Qtd2l0aGluNDAnKS5jaGVja2VkfSk7CiAgICAgIGNsZWFyKCk7cmVzdWx0TG9hZGVkPW51bGw7cGVyc2lzdFByZWZlcmVuY2VzKCk7CiAgICB9OwogICAgZWwoJ3ZvdWNoZXItaXNzdWVkJykub25pbnB1dD0oKT0+e2NsZWFyKCk7cmVzdWx0TG9hZGVkPW51bGw7fTsKICAgIGVsKCdzZXJpZXMtY291bnQnKS5vbmlucHV0PSgpPT57Y2xlYXIoKTtyZXN1bHRMb2FkZWQ9bnVsbDt9OwogICAgZWwoJ3Nlcmllcy1jb3VudCcpLm9uY2hhbmdlPSgpPT57CiAgICAgIHRyeXtwcmVmZXJlbmNlcz12YWxpZGF0ZVByZWZlcmVuY2VzKHsuLi5wcmVmZXJlbmNlcyxzZXJpZXNDb3VudDpOdW1iZXIoZWwoJ3Nlcmllcy1jb3VudCcpLnZhbHVlKX0pO3BlcnNpc3RQcmVmZXJlbmNlcygpO30KICAgICAgY2F0Y2goZSl7ZWwoJ21lc3NhZ2UnKS50ZXh0Q29udGVudD1lLm1lc3NhZ2U7fQogICAgfTsKICAgIGVsKCdzZXJpZXMtc2luZ2xlJykub25jaGFuZ2U9KCk9PnsKICAgICAgcHJlZmVyZW5jZXM9dmFsaWRhdGVQcmVmZXJlbmNlcyh7Li4ucHJlZmVyZW5jZXMsc2VyaWVzU2luZ2xlOmVsKCdzZXJpZXMtc2luZ2xlJykuY2hlY2tlZH0pOwogICAgICBjbGVhcigpO3Jlc3VsdExvYWRlZD1udWxsO3BlcnNpc3RQcmVmZXJlbmNlcygpOwogICAgfTsKICAgIGZ1bmN0aW9uIHNldEFsbFNlbGVjdGlvbihpbmNsdWRlKSB7CiAgICAgIGZvciAoY29uc3QgW2lkLCBpbnB1dF0g",
      "b2YgY2hlY2tib3hlcykgeyBpbnB1dC5jaGVja2VkID0gaW5jbHVkZTsgaWYgKGluY2x1ZGUpIGV4Y2x1ZGVkLmRlbGV0ZShpZCk7IGVsc2UgZXhjbHVkZWQuYWRkKGlkKTsgfQogICAgICBjbGVhcigpOyByZXN1bHRMb2FkZWQgPSBudWxsOyBzYXZlVGhlcmFwaXN0U2VsZWN0aW9uKCk7cmVuZGVyKCk7CiAgICB9CiAgICBlbCgnc2VsZWN0LWFsbCcpLm9uY2xpY2sgPSAoKSA9PiBzZXRBbGxTZWxlY3Rpb24odHJ1ZSk7CiAgICBlbCgnc2VsZWN0LW5vbmUnKS5vbmNsaWNrID0gKCkgPT4gc2V0QWxsU2VsZWN0aW9uKGZhbHNlKTsKICAgIGVsKCdzZXR0aW5ncy10b2dnbGUnKS5vbmNsaWNrID0gKCkgPT4gewogICAgICBlbCgnc2V0dGluZ3MnKS5oaWRkZW4gPSAhZWwoJ3NldHRpbmdzJykuaGlkZGVuOwogICAgICBlbCgnc2V0dGluZ3MtdG9nZ2xlJykuc2V0QXR0cmlidXRlKCdhcmlhLWV4cGFuZGVkJywgU3RyaW5nKCFlbCgnc2V0dGluZ3MnKS5oaWRkZW4pKTsKICAgICAgZWwoJ3NldHRpbmdzLXRvZ2dsZScpLnNldEF0dHJpYnV0ZSgnYXJpYS1sYWJlbCcsZWwoJ3NldHRpbmdzJykuaGlkZGVuPydPdGV2xZnDrXQgbmFzdGF2ZW7DrSBGeXppb24rJzonWmF2xZnDrXQgbmFzdGF2ZW7DrSBGeXppb24rJyk7CiAgICAgIHBvc2l0aW9uU2V0dGluZ3NEb2NrKCk7CiAgICB9OwogICAgZWwoJ3NldHRpbmdzLWNsb3NlJykub25jbGljaz0oKT0+ewogICAgICBlbCgnc2V0dGluZ3MnKS5oaWRkZW49dHJ1ZTtlbCgnc2V0dGluZ3MtdG9nZ2xlJykuc2V0QXR0cmli",
      "dXRlKCdhcmlhLWV4cGFuZGVkJywnZmFsc2UnKTtlbCgnc2V0dGluZ3MtdG9nZ2xlJykuc2V0QXR0cmlidXRlKCdhcmlhLWxhYmVsJywnT3RldsWZw610IG5hc3RhdmVuw60gRnl6aW9uKycpOwogICAgfTsKICAgIGVsKCdzZXR0aW5ncy1yZXNldCcpLm9uY2xpY2sgPSAoKSA9PiB7CiAgICAgIHBlcm1hbmVudGx5SGlkZGVuLmNsZWFyKCk7CiAgICAgIGZvciAoY29uc3QgaW5wdXQgb2Ygc2V0dGluZ3NJbnB1dHMudmFsdWVzKCkpIGlucHV0LmNoZWNrZWQgPSB0cnVlOwogICAgICBzYXZlU2V0dGluZ3MoKTsKICAgIH07CiAgICBlbCgndGhlcmFwaXN0cy10b2dnbGUnKS5vbmNsaWNrPSgpPT57CiAgICAgIGVsKCd0aGVyYXBpc3RzLXBhbmVsJykuaGlkZGVuPSFlbCgndGhlcmFwaXN0cy1wYW5lbCcpLmhpZGRlbjsKICAgICAgZWwoJ3RoZXJhcGlzdHMtdG9nZ2xlJykuc2V0QXR0cmlidXRlKCdhcmlhLWV4cGFuZGVkJyxTdHJpbmcoIWVsKCd0aGVyYXBpc3RzLXBhbmVsJykuaGlkZGVuKSk7CiAgICAgIHBvc2l0aW9uVGhlcmFwaXN0RG9jaygpOwogICAgfTsKICAgIGFzeW5jIGZ1bmN0aW9uIGNoYW5nZVRoZXJhcGlzdHMobW9kZSl7CiAgICAgIGlmKHNlYXJjaGluZ3x8bmF2aWdhdGluZylyZXR1cm47CiAgICAgIGlmKCEvXlwvY2FsZW5kYXIoPzpcL3wkKS8udGVzdChsb2NhdGlvbi5wYXRobmFtZSkpcmV0dXJuOwogICAgICBpZighc3RhdGUudHJhbnNwb3J0KXtlbCgndGhlcmFwaXN0cy1tZXNzYWdlJykudGV4dENvbnRlbnQ9J05lanBydmUgb3RldsWZ",
      "ZXRlIGthbGVuZMOhxZkgYSBwb8SNa2VqdGUgbmEgcMWZaWhsw6HFoWVuw6kgbmHEjXRlbsOtIGRhdC4nO3JldHVybjt9CiAgICAgIG5hdmlnYXRpbmc9dHJ1ZTtyZW5kZXIoKTsKICAgICAgY29uc3Qgc25hcHNob3Q9c3RhdGUuY2hhbmdlcyxhYm9ydD1uZXcgQWJvcnRDb250cm9sbGVyKCksdGltZW91dD1zZXRUaW1lb3V0KCgpPT5hYm9ydC5hYm9ydCgpLFRJTUVPVVRTLnNlYXJjaCk7CiAgICAgIGNvbnN0IG9yaWdpbmFsUGF0aD1sb2NhdGlvbi5wYXRobmFtZTtsZXQgY2hhbmdpbmdOYXRpdmVGaWx0ZXI9ZmFsc2U7CiAgICAgIGNvbnN0IGNoZWNrPSgpPT57aWYoYWJvcnQuc2lnbmFsLmFib3J0ZWR8fGxvY2F0aW9uLnBhdGhuYW1lIT09b3JpZ2luYWxQYXRofHwoIWNoYW5naW5nTmF0aXZlRmlsdGVyJiZzbmFwc2hvdCE9PXN0YXRlLmNoYW5nZXMpKXRocm93IEVycm9yKCdPcGVyYWNlIGJ5bGEgcMWZZXJ1xaFlbmEuIFprb250cm9sdWp0ZSBha3R1w6FsbsOtIHbDvWLEm3IgdGVyYXBldXTFry4nKTt9OwogICAgICBjb25zdCB0cmFuc3BvcnQ9e2hlYWRlcnM6bmV3IEhlYWRlcnMoc3RhdGUudHJhbnNwb3J0LmhlYWRlcnMpLGNyZWRlbnRpYWxzOnN0YXRlLnRyYW5zcG9ydC5jcmVkZW50aWFsc307CiAgICAgIGVsKCd0aGVyYXBpc3RzLWRpYWdub3N0aWNzJykuaGlkZGVuPXRydWU7ZWwoJ3RoZXJhcGlzdHMtcmVhc29ucycpLnJlcGxhY2VDaGlsZHJlbigpOwogICAgICBlbCgndGhlcmFwaXN0cy1tZXNzYWdlJykudGV4dENvbnRlbnQ9J05hxI3DrXTD",
      "oW0gYWt0dcOhbG7DrSB0ZXJhcGV1dHnigKYnOwogICAgICB0cnl7CiAgICAgICAgY29uc3QgcmVzb3VyY2VzPWFycmF5T2YoYXdhaXQgcmVhZEFwaSgnaHR0cHM6Ly9hcGkuZnl6aW9uLmN6L3YxL2NhbGVuZGFyLXVzZXJzL3Jlc291cmNlcy8nLHRyYW5zcG9ydCxhYm9ydC5zaWduYWwpKTsKICAgICAgICBjaGVjaygpOwogICAgICAgIGNvbnN0IGFsbG93ZWRSZXNvdXJjZXM9cmVzb3VyY2VzLmZpbHRlcihyPT4hcGVybWFuZW50bHlIaWRkZW4uaGFzKHIuaWQpKTsKICAgICAgICBsZXQgZGVzaXJlZD1tb2RlPT09J2FsbCc/YWxsb3dlZFJlc291cmNlcy5tYXAocj0+ci5pZCk6W107CiAgICAgICAgbGV0IHRvZGF5RGF0ZT1udWxsOwogICAgICAgIGlmKG1vZGU9PT0nbm93J3x8bW9kZT09PSd0b2RheScpewogICAgICAgICAgY29uc3Qgbm93PURhdGUubm93KCksZGF0ZT1wYXJ0cyhub3cpLmRhdGU7CiAgICAgICAgICB0b2RheURhdGU9ZGF0ZTsKICAgICAgICAgIGNvbnN0IHVybD1uZXcgVVJMKCdodHRwczovL2FwaS5meXppb24uY3ovdjEvY2FsZW5kYXItdXNlcnMvZXZlbnRzLycpOwogICAgICAgICAgdXJsLnNlYXJjaFBhcmFtcy5zZXQoJ3N0YXJ0JyxuZXcgRGF0ZShsb2NhbE1zKGRhdGUsJzAwOjAwOjAwJykpLnRvSVNPU3RyaW5nKCkpOwogICAgICAgICAgdXJsLnNlYXJjaFBhcmFtcy5zZXQoJ2VuZCcsbmV3IERhdGUobG9jYWxNcyhuZXh0RGF5KGRhdGUpLCcwMDowMDowMCcpKS50b0lTT1N0cmluZygpKTsKICAgICAgICAgIGZvcihjb25zdCBy",
      "IG9mIGFsbG93ZWRSZXNvdXJjZXMpdXJsLnNlYXJjaFBhcmFtcy5hcHBlbmQoJ3VzZXJfaWRzJyxyLmlkKTsKICAgICAgICAgIGVsKCd0aGVyYXBpc3RzLW1lc3NhZ2UnKS50ZXh0Q29udGVudD1tb2RlPT09J3RvZGF5Jz8nT3bEm8WZdWppIHbFoWVjaG55IGRuZcWhbsOtIHVkw6Fsb3N0aeKApic6J092xJvFmXVqaSBwcmFjb3Zuw60gZG9idSwgdm9sbm8gYSBwcsOhdsSbIHByb2LDrWhhasOtY8OtIHVkw6Fsb3N0aeKApic7CiAgICAgICAgICBjb25zdCBldmVudHM9YWxsb3dlZFJlc291cmNlcy5sZW5ndGg/YXZhaWxhYmlsaXR5T25seShhcnJheU9mKGF3YWl0IHJlYWRBcGkodXJsLHRyYW5zcG9ydCxhYm9ydC5zaWduYWwpKSk6W107CiAgICAgICAgICBjaGVjaygpOwogICAgICAgICAgY29uc3QgY3VycmVudE5vdz1EYXRlLm5vdygpOwogICAgICAgICAgaWYocGFydHMoY3VycmVudE5vdykuZGF0ZSE9PWRhdGUpdGhyb3cgRXJyb3IoJ0LEm2hlbSBuYcSNw610w6Fuw60gc2Ugem3Em25pbCBkZW4uIFpvcGFrdWp0ZSB2w71ixJtyLicpOwogICAgICAgICAgY29uc3Qgc3RhdHVzZXM9cmVzb3VyY2VzLm1hcChyPT4oe3Jlc291cmNlOnIsLi4uKHBlcm1hbmVudGx5SGlkZGVuLmhhcyhyLmlkKT97d29ya2luZzpmYWxzZSxyZWFzb246J1Z5cG51dG8gdiBuYXN0YXZlbsOtIEZ5emlvbisuJ306bW9kZT09PSd0b2RheSc/dG9kYXlFdmVudFN0YXR1cyhyLGV2ZW50cyxjdXJyZW50Tm93KTp3b3JraW5nUmVzb3VyY2VTdGF0dXMocixldmVudHMsY3VycmVudE5v",
      "dyxwcmVmZXJlbmNlcykpfSkpOwogICAgICAgICAgZGVzaXJlZD1zdGF0dXNlcy5maWx0ZXIoaXRlbT0+aXRlbS53b3JraW5nKS5tYXAoaXRlbT0+aXRlbS5yZXNvdXJjZS5pZCk7CiAgICAgICAgICBlbCgndGhlcmFwaXN0cy1jaGVjay10aW1lJykudGV4dENvbnRlbnQ9J1Bvc291emVubyBwb2RsZSBza3V0ZcSNbsOpaG8gxI1hc3U6ICcrbmV3IEludGwuRGF0ZVRpbWVGb3JtYXQoJ2NzLUNaJyx7dGltZVpvbmU6Wk9ORSxkYXRlU3R5bGU6J3Nob3J0Jyx0aW1lU3R5bGU6J21lZGl1bSd9KS5mb3JtYXQoY3VycmVudE5vdykrJyAoUHJhaGEpLic7CiAgICAgICAgICBmb3IoY29uc3QgaXRlbSBvZiBzdGF0dXNlcyl7Y29uc3QgbGk9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnbGknKTtsaS50ZXh0Q29udGVudD1pdGVtLnJlc291cmNlLnRpdGxlKycg4oCUICcraXRlbS5yZWFzb247ZWwoJ3RoZXJhcGlzdHMtcmVhc29ucycpLmFwcGVuZChsaSk7fQogICAgICAgICAgZWwoJ3RoZXJhcGlzdHMtZGlhZ25vc3RpY3MnKS5oaWRkZW49ZmFsc2U7CiAgICAgICAgfQogICAgICAgIGNoZWNrKCk7CiAgICAgICAgaWYobW9kZT09PSd0b2RheScpewogICAgICAgICAgY2hhbmdpbmdOYXRpdmVGaWx0ZXI9dHJ1ZTsKICAgICAgICAgIGVsKCd0aGVyYXBpc3RzLW1lc3NhZ2UnKS50ZXh0Q29udGVudD0nUMWZZXDDrW7DoW0ga2FsZW5kw6HFmSBuYSBkbmXFoWVr4oCmJzsKICAgICAgICAgIGF3YWl0IG5hdmlnYXRlQ2FsZW5kYXJEYXRlKHRvZGF5RGF0ZSxjaGVjayk7CiAg",
      "ICAgICAgICBpZihwYXJ0cyhEYXRlLm5vdygpKS5kYXRlIT09dG9kYXlEYXRlKXRocm93IEVycm9yKCdCxJtoZW0gdsO9YsSbcnUgc2Ugem3Em25pbCBkZW4uIFpvcGFrdWp0ZSB2w71ixJtyLicpOwogICAgICAgIH0KICAgICAgICBjaGFuZ2luZ05hdGl2ZUZpbHRlcj10cnVlOwogICAgICAgIGNvbnN0IGNvdW50PWF3YWl0IHNldFRoZXJhcGlzdFNlbGVjdGlvbihyZXNvdXJjZXMsZGVzaXJlZCxjaGVjayxuPT57ZWwoJ3RoZXJhcGlzdHMtbWVzc2FnZScpLnRleHRDb250ZW50PWBVcHJhdnVqaSB2w71ixJtyIHRlcmFwZXV0xa86ICR7bn0gem3Em27igKZgO30pOwogICAgICAgIGVsKCd0aGVyYXBpc3RzLW1lc3NhZ2UnKS50ZXh0Q29udGVudD1tb2RlPT09J25vdyc/YFByw6F2xJsgcHJhY3Vqw606IHZ5YnLDoW5vICR7Y291bnR9IHRlcmFwZXV0xa8gcG9kbGUgc2t1dGXEjW7DqWhvIGRuZcWhbsOtaG8gxI1hc3UuYDoKICAgICAgICAgIG1vZGU9PT0ndG9kYXknP2BEbmVzIHByYWN1asOtOiB2eWJyw6FubyAke2NvdW50fSB0ZXJhcGV1dMWvIHMgZG5lxaFuw61taSB1ZMOhbG9zdG1pLiBLYWxlbmTDocWZIHDFmWVzdW51dCBuYSBkbmXFoWVrLmA6CiAgICAgICAgICBtb2RlPT09J2FsbCc/YFZ5YnLDoW5pIHbFoWljaG5pIHBvdm9sZW7DrSB0ZXJhcGV1dGkgKCR7Y291bnR9KS5gOidWxaFpY2huaSB0ZXJhcGV1dGkganNvdSBza3J5dMOtLic7CiAgICAgIH1jYXRjaChlKXtlbCgndGhlcmFwaXN0cy1tZXNzYWdlJykudGV4dENvbnRlbnQ9YFbDvWLEm3Ig",
      "c2UgbmVwb2RhxZlpbG8gZG9rb27EjWl0OiAke2UubWVzc2FnZX1gO30KICAgICAgZmluYWxseXtjbGVhclRpbWVvdXQodGltZW91dCk7bmF2aWdhdGluZz1mYWxzZTtyZW5kZXIoKTt9CiAgICB9CiAgICBmb3IoY29uc3QgbW9kZSBvZiBbJ25vdycsJ3RvZGF5JywnYWxsJywnbm9uZSddKWVsKCd0aGVyYXBpc3RzLScrbW9kZSkub25jbGljaz0oKT0+ewogICAgICBlbCgndGhlcmFwaXN0cy1wYW5lbCcpLmhpZGRlbj1mYWxzZTsKICAgICAgZWwoJ3RoZXJhcGlzdHMtdG9nZ2xlJykuc2V0QXR0cmlidXRlKCdhcmlhLWV4cGFuZGVkJywndHJ1ZScpOwogICAgICByZXR1cm4gY2hhbmdlVGhlcmFwaXN0cyhtb2RlKTsKICAgIH07CiAgICBlbCgnY2FuY2VsJykub25jbGljayA9ICgpID0+IHtjb250cm9sbGVyPy5hYm9ydCgpO3ByZXBhcmF0aW9uQ29udHJvbGxlcj8uYWJvcnQoKTt9OwogICAgLy8gRllaSU9OX05FQVJFU1RfRlJFRV9USUxFX1YxOiBpbmRlcGVuZGVudCBxdWljayBzZWFyY2guCiAgICAvLyBGWVpJT05fTkVBUkVTVF9GUkVFX1RJTEVfVjI6IGNvbXBhY3QgcGFuZWwsIG5leHQgZGF5LCBleGNsdXNpdmUgY2FsZW5kYXIgZmlsdGVyLgogICAgLy8gRllaSU9OX05FQVJFU1RfRlJFRV9USUxFX1YzOiBhbGwgdGhlcmFwaXN0cywgbXVsdGlwbGUgb3B0aW9ucywgaW5kZXBlbmRlbnQgYXZhaWxhYmlsaXR5IGZpbHRlcnMuCiAgICAoKCkgPT4gewogICAgICBjb25zdCByb3c9ZWwoJ3RpbGUtcm93Jyk7CiAgICAgIGlmKCFyb3d8fCFyb3cucGFyZW50",
      "RWxlbWVudHx8cm9vdC5nZXRFbGVtZW50QnlJZCgncXVpY2stbmVhcmVzdC1mcmVlJykpcmV0dXJuOwogICAgICBjb25zdCBBTEw9J19fYWxsX18nLCBrZXk9J2Z5emlvbi1wbHVzLXF1aWNrLW5lYXJlc3QtdGhlcmFwaXN0LXYxJywgY29sbGFwc2VLZXk9J2Z5emlvbi1wbHVzLXF1aWNrLW5lYXJlc3QtY29sbGFwc2VkLXYyJywgZW5hYmxlZEtleT0nZnl6aW9uLXBsdXMtcXVpY2stbmVhcmVzdC1lbmFibGVkLXYyJywgZmlsdGVyS2V5PSdmeXppb24tcGx1cy1xdWljay1uZWFyZXN0LWZpbHRlci12Myc7CiAgICAgIGNvbnN0IHRpbGU9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnc2VjdGlvbicpO3RpbGUuaWQ9J3F1aWNrLW5lYXJlc3QtZnJlZSc7dGlsZS5oaWRkZW49dHJ1ZTsKICAgICAgdGlsZS5zdHlsZS5jc3NUZXh0PSd3aWR0aDoyMDRweDttYXgtd2lkdGg6Y2FsYygxMDB2dyAtIDI0cHgpO2JhY2tncm91bmQ6I2ZmZjtjb2xvcjojMzQ0NTRjO2JvcmRlcjoxcHggc29saWQgI2U4YzVkMTtib3JkZXItcmFkaXVzOjhweDtwYWRkaW5nOjVweCA2cHg7Ym94LXNoYWRvdzowIDJweCA4cHggIzAwMDI7ZGlzcGxheTpncmlkO2dhcDo0cHg7JzsKICAgICAgY29uc3QgbWFrZUJ1dHRvbj0odGV4dCxwcmltYXJ5PWZhbHNlKT0+e2NvbnN0IGI9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnYnV0dG9uJyk7Yi50eXBlPSdidXR0b24nO2IudGV4dENvbnRlbnQ9dGV4dDtiLnN0eWxlLmNzc1RleHQ9J21hcmdpbjowO3BhZGRpbmc6NXB4IDZweDttaW4taGVpZ2h0OjI2",
      "cHg7Ym9yZGVyOjFweCBzb2xpZCAnKyhwcmltYXJ5PycjYTUyMzUyJzonI2UzYzlkMicpKyc7Ym9yZGVyLXJhZGl1czo1cHg7YmFja2dyb3VuZDonKyhwcmltYXJ5PycjYTUyMzUyJzonI2ZmZicpKyc7Y29sb3I6JysocHJpbWFyeT8nd2hpdGUnOicjODQyMzQ0JykrJztmb250OjUwMCAxMXB4LzEuMyBBcmlhbCxzYW5zLXNlcmlmO3doaXRlLXNwYWNlOm5vcm1hbDsnO3JldHVybiBiO307CiAgICAgIGNvbnN0IGhlYWQ9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnZGl2Jyk7aGVhZC5zdHlsZS5jc3NUZXh0PSdkaXNwbGF5OmZsZXg7YWxpZ24taXRlbXM6Y2VudGVyO2p1c3RpZnktY29udGVudDpzcGFjZS1iZXR3ZWVuO2dhcDo1cHg7JzsKICAgICAgY29uc3QgdGl0bGU9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnc3BhbicpO3RpdGxlLnRleHRDb250ZW50PSdOZWpibGnFvsWhw60gdm9sbsO9IHRlcm3DrW4nO3RpdGxlLnN0eWxlLmNzc1RleHQ9J2ZvbnQ6NjAwIDExcHgvMS4zIEFyaWFsLHNhbnMtc2VyaWY7JzsKICAgICAgY29uc3QgY29sbGFwc2U9bWFrZUJ1dHRvbign4oiSJyk7Y29sbGFwc2Uuc3R5bGUuY3NzVGV4dCs9J21pbi1oZWlnaHQ6MTlweDtwYWRkaW5nOjFweCA2cHg7JzsKICAgICAgY29uc3QgYm9keT1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdkaXYnKTtib2R5LmlkPSdxdWljay1uZWFyZXN0LWZyZWUtYm9keSc7Ym9keS5zdHlsZS5jc3NUZXh0PSdkaXNwbGF5OmdyaWQ7Z2FwOjRweDsnO2NvbGxhcHNlLnNldEF0dHJpYnV0ZSgnYXJpYS1j",
      "b250cm9scycsYm9keS5pZCk7CiAgICAgIGNvbnN0IHNlbGVjdD1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdzZWxlY3QnKTtzZWxlY3Quc2V0QXR0cmlidXRlKCdhcmlhLWxhYmVsJywnVGVyYXBldXQgcHJvIG5lamJsacW+xaHDrSB2b2xuw70gdGVybcOtbicpO3NlbGVjdC5zdHlsZS5jc3NUZXh0PSd3aWR0aDoxMDAlO21hcmdpbjowO3BhZGRpbmc6M3B4IDRweDttaW4taGVpZ2h0OjI0cHg7Ym9yZGVyOjFweCBzb2xpZCAjZGRkO2JvcmRlci1yYWRpdXM6NXB4O2JhY2tncm91bmQ6d2hpdGU7Y29sb3I6IzM0NDU0Yztmb250LXNpemU6MTFweDsnOwogICAgICBjb25zdCBmaWx0ZXJzPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2RldGFpbHMnKTtmaWx0ZXJzLnN0eWxlLmNzc1RleHQ9J21hcmdpbjowO3BhZGRpbmc6M3B4IDRweDtib3JkZXI6MXB4IHNvbGlkICNlZWU7Ym9yZGVyLXJhZGl1czo1cHg7Zm9udDoxMXB4LzEuMyBBcmlhbCxzYW5zLXNlcmlmOyc7CiAgICAgIGNvbnN0IHN1bW1hcnk9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnc3VtbWFyeScpO3N1bW1hcnkuc3R5bGUuY3NzVGV4dD0nY3Vyc29yOnBvaW50ZXI7Y29sb3I6Izg0MjM0NDsnO3N1bW1hcnkudGV4dENvbnRlbnQ9J0RueSBhIMSNYXN5JzsKICAgICAgY29uc3QgZGF5c0JveD1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdkaXYnKTtkYXlzQm94LnN0eWxlLmNzc1RleHQ9J2Rpc3BsYXk6Z3JpZDtncmlkLXRlbXBsYXRlLWNvbHVtbnM6cmVwZWF0KDQsMWZyKTtnYXA6M3B4O21hcmdpbjo1",
      "cHggMDsnOwogICAgICBjb25zdCBkYXlzSW5wdXRzPW5ldyBNYXAoKTtjb25zdCBkYXlMYWJlbHM9W1sxLCdQbyddLFsyLCfDmnQnXSxbMywnU3QnXSxbNCwnxIx0J10sWzUsJ1DDoSddLFs2LCdTbyddLFswLCdOZSddXTsKICAgICAgZm9yKGNvbnN0IFtkLG5hbWVdIG9mIGRheUxhYmVscyl7Y29uc3QgbD1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdsYWJlbCcpLGk9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnaW5wdXQnKTtpLnR5cGU9J2NoZWNrYm94JztpLmNoZWNrZWQ9dHJ1ZTtpLnN0eWxlLmNzc1RleHQ9J3dpZHRoOmF1dG87bWFyZ2luOjA7JztsLnN0eWxlLmNzc1RleHQ9J2Rpc3BsYXk6ZmxleDthbGlnbi1pdGVtczpjZW50ZXI7Z2FwOjJweDttYXJnaW46MDtmb250OjExcHggQXJpYWwsc2Fucy1zZXJpZjsnO2wuYXBwZW5kKGksZG9jdW1lbnQuY3JlYXRlVGV4dE5vZGUobmFtZSkpO2RheXNCb3guYXBwZW5kKGwpO2RheXNJbnB1dHMuc2V0KGQsaSk7fQogICAgICBjb25zdCB0aW1lQm94PWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2RpdicpO3RpbWVCb3guc3R5bGUuY3NzVGV4dD0nZGlzcGxheTpncmlkO2dyaWQtdGVtcGxhdGUtY29sdW1uczoxZnIgMWZyO2dhcDo0cHg7JzsKICAgICAgZnVuY3Rpb24gdGltZUlucHV0KG5hbWUpe2NvbnN0IGw9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnbGFiZWwnKTtsLnN0eWxlLmNzc1RleHQ9J21hcmdpbjowO2ZvbnQ6MTBweCBBcmlhbCxzYW5zLXNlcmlmO21pbi13aWR0aDowOyc7bC50ZXh0Q29udGVudD1u",
      "YW1lO2NvbnN0IGk9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnaW5wdXQnKTtpLnR5cGU9J3RpbWUnO2kuc3RlcD0nOTAwJztpLnNldEF0dHJpYnV0ZSgnYXJpYS1sYWJlbCcsbmFtZSk7aS5zdHlsZS5jc3NUZXh0PSdkaXNwbGF5OmJsb2NrO3dpZHRoOjEwMCU7bWluLXdpZHRoOjA7bWFyZ2luOjJweCAwO3BhZGRpbmc6MnB4O2ZvbnQ6MTFweCBBcmlhbCxzYW5zLXNlcmlmOyc7bC5hcHBlbmQoaSk7dGltZUJveC5hcHBlbmQobCk7cmV0dXJuIGk7fQogICAgICBjb25zdCB0aW1lRnJvbT10aW1lSW5wdXQoJ09kJyksdGltZVRvPXRpbWVJbnB1dCgnRG8nKTsKICAgICAgY29uc3QgZmlsdGVyQWN0aW9ucz1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdkaXYnKTtmaWx0ZXJBY3Rpb25zLnN0eWxlLmNzc1RleHQ9J2Rpc3BsYXk6Z3JpZDtncmlkLXRlbXBsYXRlLWNvbHVtbnM6MWZyIDFmcjtnYXA6NHB4O21hcmdpbi10b3A6NHB4Oyc7CiAgICAgIGNvbnN0IGFwcGx5PW1ha2VCdXR0b24oJ1BvdcW+w610Jyx0cnVlKSxyZXNldD1tYWtlQnV0dG9uKCdCZXogb21lemVuw60nKTtmaWx0ZXJBY3Rpb25zLmFwcGVuZChhcHBseSxyZXNldCk7ZmlsdGVycy5hcHBlbmQoc3VtbWFyeSxkYXlzQm94LHRpbWVCb3gsZmlsdGVyQWN0aW9ucyk7CiAgICAgIGNvbnN0IGJ1dHRvbj1tYWtlQnV0dG9uKCdOYWrDrXQgbmVqYmxpxb7FocOtIHRlcm3DrW4nLHRydWUpO2J1dHRvbi5zdHlsZS53aWR0aD0nMTAwJSc7CiAgICAgIGNvbnN0IHJlc3VsdEhlYWQ9ZG9jdW1lbnQuY3JlYXRl",
      "RWxlbWVudCgnc21hbGwnKTtyZXN1bHRIZWFkLnN0eWxlLmNzc1RleHQ9J2ZvbnQ6NjAwIDEwcHgvMS4zIEFyaWFsLHNhbnMtc2VyaWY7Y29sb3I6Izg0MjM0NDsnO3Jlc3VsdEhlYWQuaGlkZGVuPXRydWU7CiAgICAgIGNvbnN0IHJlc3VsdHM9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnZGl2Jyk7cmVzdWx0cy5zdHlsZS5jc3NUZXh0PSdkaXNwbGF5OmdyaWQ7Z2FwOjNweDttYXgtaGVpZ2h0OjExMnB4O292ZXJmbG93LXk6YXV0bztvdmVyc2Nyb2xsLWJlaGF2aW9yOmNvbnRhaW47JztyZXN1bHRzLmhpZGRlbj10cnVlOwogICAgICBjb25zdCBhY3Rpb25zPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2RpdicpO2FjdGlvbnMuc3R5bGUuY3NzVGV4dD0nZGlzcGxheTpncmlkO2dyaWQtdGVtcGxhdGUtY29sdW1uczoxZnIgMzBweDtnYXA6NHB4Oyc7CiAgICAgIGNvbnN0IG5leHQ9bWFrZUJ1dHRvbignRGFsxaHDrSBkZW4g4oC6Jyk7bmV4dC50aXRsZT0nTmFqw610IHBydm7DrSBuw6FzbGVkdWrDrWPDrSB2b2xuw70gZGVuIGEgb3RldsWZw610IG5lamJsacW+xaHDrSB0ZXJtw61uJzsKICAgICAgY29uc3QgcmVmcmVzaD1tYWtlQnV0dG9uKCfihrsnKTtyZWZyZXNoLnRpdGxlPSdIbGVkYXQgem5vdnUgb2QgYWt0dcOhbG7DrWhvIMSNYXN1JztyZWZyZXNoLnNldEF0dHJpYnV0ZSgnYXJpYS1sYWJlbCcscmVmcmVzaC50aXRsZSk7CiAgICAgIGNvbnN0IG5vdGU9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnc21hbGwnKTtub3RlLnNldEF0dHJpYnV0ZSgncm9s",
      "ZScsJ3N0YXR1cycpO25vdGUuc2V0QXR0cmlidXRlKCdhcmlhLWxpdmUnLCdwb2xpdGUnKTtub3RlLnN0eWxlLmNzc1RleHQ9J2ZvbnQ6MTBweC8xLjMgQXJpYWwsc2Fucy1zZXJpZjtjb2xvcjojNjA2YTcwO292ZXJmbG93LXdyYXA6YW55d2hlcmU7JzsKICAgICAgY29uc3QgY2FuY2VsPW1ha2VCdXR0b24oJ1pydcWhaXQnKTtjYW5jZWwuaGlkZGVuPXRydWU7CiAgICAgIGFjdGlvbnMuYXBwZW5kKG5leHQscmVmcmVzaCk7aGVhZC5hcHBlbmQodGl0bGUsY29sbGFwc2UpO2JvZHkuYXBwZW5kKHNlbGVjdCxmaWx0ZXJzLGJ1dHRvbixyZXN1bHRIZWFkLHJlc3VsdHMsYWN0aW9ucyxub3RlLGNhbmNlbCk7dGlsZS5hcHBlbmQoaGVhZCxib2R5KTsKICAgICAgaWYoZ2V0Q29tcHV0ZWRTdHlsZShyb3cucGFyZW50RWxlbWVudCkuZmxleERpcmVjdGlvbj09PSdjb2x1bW4tcmV2ZXJzZScpcm93LmJlZm9yZSh0aWxlKTtlbHNlIHJvdy5hZnRlcih0aWxlKTsKICAgICAgY29uc3QgZGVmYXVsdEZpbHRlcj0oKT0+KHtkYXlzOlswLDEsMiwzLDQsNSw2XSxmcm9tOicnLHRvOicnfSk7CiAgICAgIGxldCBjaG9zZW49QUxMLGNvbGxhcHNlZD1mYWxzZSxlbmFibGVkPXRydWUsc2lnbmF0dXJlPScnLGZpbHRlcj1kZWZhdWx0RmlsdGVyKCksZGlydHk9ZmFsc2Usc2xvdHM9W10sZm91bmREYXk9bnVsbCxmb3VuZEF0PTAsZm91bmRDaGFuZ2VzPW51bGwsZm91bmRPdmVydGltZT1udWxsLHJ1bm5pbmc9ZmFsc2UsYWJvcnQ9bnVsbCxwaGFzZT0nJyxlcnJvclRleHQ9Jycs",
      "cmVzdWx0QnV0dG9ucz1bXTsKICAgICAgdHJ5e2Nob3Nlbj1sb2NhbFN0b3JhZ2UuZ2V0SXRlbShrZXkpfHxBTEw7Y29sbGFwc2VkPWxvY2FsU3RvcmFnZS5nZXRJdGVtKGNvbGxhcHNlS2V5KT09PScxJztlbmFibGVkPWxvY2FsU3RvcmFnZS5nZXRJdGVtKGVuYWJsZWRLZXkpIT09JzAnO2NvbnN0IHNhdmVkPWxvY2FsU3RvcmFnZS5nZXRJdGVtKGZpbHRlcktleSk7aWYoc2F2ZWQpZmlsdGVyPXZhbGlkYXRlUGF0aWVudFByZWZlcmVuY2VzKEpTT04ucGFyc2Uoc2F2ZWQpKTt9Y2F0Y2goXyl7fQogICAgICBjb25zdCBwZXJzaXN0PShrLHYpPT57dHJ5e2xvY2FsU3RvcmFnZS5zZXRJdGVtKGssdik7fWNhdGNoKF8pe319OwogICAgICBjb25zdCBkYXlGbXQ9bmV3IEludGwuRGF0ZVRpbWVGb3JtYXQoJ2NzLUNaJyx7dGltZVpvbmU6J0V1cm9wZS9QcmFndWUnLHdlZWtkYXk6J3Nob3J0JyxkYXk6J251bWVyaWMnLG1vbnRoOidudW1lcmljJ30pOwogICAgICBjb25zdCB0aW1lRm10PW5ldyBJbnRsLkRhdGVUaW1lRm9ybWF0KCdjcy1DWicse3RpbWVab25lOidFdXJvcGUvUHJhZ3VlJyxob3VyOicyLWRpZ2l0JyxtaW51dGU6JzItZGlnaXQnfSk7CiAgICAgIGNvbnN0IG9uQ2FsZW5kYXI9KCk9Pi9eXC9jYWxlbmRhcig/OlwvfCQpLy50ZXN0KGxvY2F0aW9uLnBhdGhuYW1lKTsKICAgICAgY29uc3QgZm9ybWF0PXM9PnRpbWVGbXQuZm9ybWF0KHMuc3RhcnQpKyfigJMnK3RpbWVGbXQuZm9ybWF0KHMuZW5kKTsKICAgICAgY29uc3QgY3VycmVudEZpbHRlcj0o",
      "KT0+dmFsaWRhdGVQYXRpZW50UHJlZmVyZW5jZXMoe2RheXM6Wy4uLmRheXNJbnB1dHNdLmZpbHRlcigoWyxpXSk9PmkuY2hlY2tlZCkubWFwKChbZF0pPT5kKSxmcm9tOnRpbWVGcm9tLnZhbHVlLHRvOnRpbWVUby52YWx1ZX0pOwogICAgICBmdW5jdGlvbiBmaWx0ZXJTdW1tYXJ5KCl7c3VtbWFyeS50ZXh0Q29udGVudD0nRG55IGEgxI1hc3knKyhkaXJ0eT8nIMK3IG5lcG90dnJ6ZW5vJzpmaWx0ZXIuZGF5cy5sZW5ndGg9PT03JiYhZmlsdGVyLmZyb20mJiFmaWx0ZXIudG8/Jyc6YCDCtyAke2ZpbHRlci5kYXlzLmxlbmd0aD09PTc/J1bFoWVjaG55IGRueSc6ZGF5TGFiZWxzLmZpbHRlcigoW2RdKT0+ZmlsdGVyLmRheXMuaW5jbHVkZXMoZCkpLm1hcCgoWyxzXSk9PnMpLmpvaW4oJywgJyl9JHtmaWx0ZXIuZnJvbXx8ZmlsdGVyLnRvPycgJysoZmlsdGVyLmZyb218fCcwMDowMCcpKyfigJMnKyhmaWx0ZXIudG98fCcyNDowMCcpOicnfWApO30KICAgICAgZnVuY3Rpb24gZmlsbEZpbHRlcigpe2Zvcihjb25zdCBbZCxpXSBvZiBkYXlzSW5wdXRzKWkuY2hlY2tlZD1maWx0ZXIuZGF5cy5pbmNsdWRlcyhkKTt0aW1lRnJvbS52YWx1ZT1maWx0ZXIuZnJvbTt0aW1lVG8udmFsdWU9ZmlsdGVyLnRvO2ZpbHRlclN1bW1hcnkoKTt9CiAgICAgIGZpbGxGaWx0ZXIoKTsKICAgICAgY29uc3Qgc2V0dGluZ3M9ZWwoJ3NldHRpbmdzJyk7bGV0IHNob3c9bnVsbDsKICAgICAgaWYoc2V0dGluZ3Mpe2NvbnN0IGxhYmVsPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2xh",
      "YmVsJyk7bGFiZWwuc3R5bGUuY3NzVGV4dD0nZGlzcGxheTpmbGV4O2FsaWduLWl0ZW1zOmNlbnRlcjtnYXA6NnB4O21hcmdpbjo2cHggMDtmb250LXNpemU6MTJweDsnO3Nob3c9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnaW5wdXQnKTtzaG93LnR5cGU9J2NoZWNrYm94JztzaG93LmNoZWNrZWQ9ZW5hYmxlZDtzaG93LnN0eWxlLmNzc1RleHQ9J3dpZHRoOmF1dG87bWFyZ2luOjA7JztsYWJlbC5hcHBlbmQoc2hvdyxkb2N1bWVudC5jcmVhdGVUZXh0Tm9kZSgnWm9icmF6b3ZhdCBOZWpibGnFvsWhw60gdm9sbsO9IHRlcm3DrW4nKSk7KHNldHRpbmdzLnF1ZXJ5U2VsZWN0b3IoJ2RldGFpbHMnKXx8c2V0dGluZ3MpLmFwcGVuZChsYWJlbCk7c2hvdy5vbmNoYW5nZT0oKT0+e2VuYWJsZWQ9c2hvdy5jaGVja2VkO3BlcnNpc3QoZW5hYmxlZEtleSxlbmFibGVkPycxJzonMCcpO2lmKCFlbmFibGVkJiZwaGFzZT09PSdzZWFyY2gnKWFib3J0Py5hYm9ydCgpO3N5bmMoKTt9O30KICAgICAgZnVuY3Rpb24gcGFpbnQoKXsKICAgICAgICByZXN1bHRzLnJlcGxhY2VDaGlsZHJlbigpO3Jlc3VsdEJ1dHRvbnM9W107cmVzdWx0SGVhZC5oaWRkZW49cmVzdWx0cy5oaWRkZW49IXNsb3RzLmxlbmd0aDsKICAgICAgICBpZighc2xvdHMubGVuZ3RoKXJldHVybjsKICAgICAgICByZXN1bHRIZWFkLnRleHRDb250ZW50PWRheUZtdC5mb3JtYXQoc2xvdHNbMF0uc3RhcnQpKycgwrcgJytzbG90cy5sZW5ndGgrJyBtb8W+bm9zdMOtJzsKICAgICAgICBzbG90cy5mb3JFYWNo",
      "KChzLGluZGV4KT0+e2NvbnN0IGI9bWFrZUJ1dHRvbihmb3JtYXQocykrKHNlbGVjdC52YWx1ZT09PUFMTD8nIMK3ICcrcy50aXRsZTonJyksaW5kZXg9PT0wKTtiLnRpdGxlPWRheUZtdC5mb3JtYXQocy5zdGFydCkrJyDCtyAnK2Zvcm1hdChzKSsnIMK3ICcrcy50aXRsZSsnIMK3IE90ZXbFmcOtdCB2IGthbGVuZMOhxZlpJztiLnN0eWxlLmNzc1RleHQrPSd0ZXh0LWFsaWduOmxlZnQ7d2lkdGg6MTAwJTtvdmVyZmxvdy13cmFwOmFueXdoZXJlOyc7Yi5vbmNsaWNrPSgpPT52b2lkIHJ1bignb3Blbicscyk7cmVzdWx0cy5hcHBlbmQoYik7cmVzdWx0QnV0dG9ucy5wdXNoKGIpO30pOwogICAgICB9CiAgICAgIGZ1bmN0aW9uIGludmFsaWRhdGUobWVzc2FnZT0nJyl7c2xvdHM9W107Zm91bmREYXk9bnVsbDtlcnJvclRleHQ9bWVzc2FnZTtidXR0b24udGV4dENvbnRlbnQ9J05hasOtdCBuZWpibGnFvsWhw60gdGVybcOtbic7bm90ZS50ZXh0Q29udGVudD1tZXNzYWdlfHwnMzAgbWluIMK3IG9kIHRlxI8nO3BhaW50KCk7fQogICAgICBmdW5jdGlvbiBzdGFsZSgpe3JldHVybiBzbG90cy5sZW5ndGgmJihEYXRlLm5vdygpLWZvdW5kQXQ+PTEyMDAwMHx8Zm91bmRDaGFuZ2VzIT09c3RhdGUuY2hhbmdlc3x8Zm91bmRPdmVydGltZSE9PXByZWZlcmVuY2VzLmluY2x1ZGVPdmVydGltZXx8c2xvdHMuc29tZShzPT5zLnN0YXJ0PD1EYXRlLm5vdygpKSk7fQogICAgICBmdW5jdGlvbiBzeW5jKCl7CiAgICAgICAgY29uc3QgdmlzaWJsZT1lbmFibGVkJiYhcm93",
      "LmhpZGRlbiYmIWVsKCd0b2dnbGUnKS5oaWRkZW4mJm9uQ2FsZW5kYXIoKTt0aWxlLmhpZGRlbj0hdmlzaWJsZTsKICAgICAgICBpZighdmlzaWJsZSl7aWYocGhhc2U9PT0nc2VhcmNoJylhYm9ydD8uYWJvcnQoKTtyZXR1cm47fQogICAgICAgIHRpbGUuc3R5bGUud2lkdGg9Y29sbGFwc2VkPydtYXgtY29udGVudCc6JzIwNHB4Jztib2R5LmhpZGRlbj1jb2xsYXBzZWQ7Y29sbGFwc2UudGV4dENvbnRlbnQ9Y29sbGFwc2VkPycrJzon4oiSJztjb2xsYXBzZS50aXRsZT1jb2xsYXBzZWQ/J1JvemJhbGl0IGRsYcW+ZGljaSc6J1NiYWxpdCBkbGHFvmRpY2knO2NvbGxhcHNlLnNldEF0dHJpYnV0ZSgnYXJpYS1sYWJlbCcsY29sbGFwc2UudGl0bGUpO2NvbGxhcHNlLnNldEF0dHJpYnV0ZSgnYXJpYS1leHBhbmRlZCcsU3RyaW5nKCFjb2xsYXBzZWQpKTsKICAgICAgICBjb25zdCBsaXN0PShzdGF0ZS5yZXNvdXJjZXN8fFtdKS5maWx0ZXIocj0+ci5pZCYmIXBlcm1hbmVudGx5SGlkZGVuLmhhcyhyLmlkKSk7Y29uc3Qgc2lnPUpTT04uc3RyaW5naWZ5KGxpc3QubWFwKHI9PltyLmlkLHIudGl0bGVdKSk7CiAgICAgICAgaWYoc2lnIT09c2lnbmF0dXJlJiYhcnVubmluZyYmc3RhdGUudHJhbnNwb3J0JiZBcnJheS5pc0FycmF5KHN0YXRlLnJlc291cmNlcykpe3NpZ25hdHVyZT1zaWc7Y29uc3Qgb2xkPWNob3NlbjtzZWxlY3QucmVwbGFjZUNoaWxkcmVuKG5ldyBPcHRpb24oJ1bFoWljaG5pJyxBTEwpLC4uLmxpc3QubWFwKHI9Pm5ldyBPcHRpb24oci50aXRs",
      "ZXx8J1RlcmFwZXV0JyxyLmlkKSkpO2Nob3Nlbj1jaG9zZW49PT1BTEx8fGxpc3Quc29tZShyPT5yLmlkPT09Y2hvc2VuKT9jaG9zZW46QUxMO3NlbGVjdC52YWx1ZT1jaG9zZW47aWYob2xkIT09Y2hvc2VuKXtwZXJzaXN0KGtleSxjaG9zZW4pO2ludmFsaWRhdGUoJ1DFr3ZvZG7DrSB0ZXJhcGV1dCBuZW7DrSBkb3N0dXBuw70uJyk7fWVsc2UgaWYoc2xvdHMuc29tZShzPT5wZXJtYW5lbnRseUhpZGRlbi5oYXMocy5yZXNvdXJjZUlkKSkpaW52YWxpZGF0ZSgnVsO9YsSbciB0ZXJhcGV1dMWvIHNlIHptxJtuaWwuJyk7fQogICAgICAgIGNvbnN0IGJ1c3k9cnVubmluZ3x8c2VhcmNoaW5nfHxuYXZpZ2F0aW5nLHJlYWR5PSEhc3RhdGUudHJhbnNwb3J0JiYhIXN0YXRlLnJlc291cmNlcyYmIXN0YXRlLnBlbmRpbmcuc2l6ZSYmISFsaXN0Lmxlbmd0aDsKICAgICAgICBzZWxlY3QuZGlzYWJsZWQ9YnVzeXx8IWxpc3QubGVuZ3RoO2J1dHRvbi5kaXNhYmxlZD1idXN5fHwhcmVhZHl8fGRpcnR5O3JlZnJlc2guZGlzYWJsZWQ9YnV0dG9uLmRpc2FibGVkO25leHQuZGlzYWJsZWQ9YnV0dG9uLmRpc2FibGVkfHwhZm91bmREYXk7CiAgICAgICAgZm9yKGNvbnN0IGIgb2YgcmVzdWx0QnV0dG9ucyliLmRpc2FibGVkPWJ1dHRvbi5kaXNhYmxlZDsKICAgICAgICBmb3IoY29uc3QgaSBvZiBbLi4uZGF5c0lucHV0cy52YWx1ZXMoKSx0aW1lRnJvbSx0aW1lVG8sYXBwbHkscmVzZXRdKWkuZGlzYWJsZWQ9YnVzeTsKICAgICAgICBpZihzaG93KXNob3cuZGlzYWJsZWQ9",
      "cnVubmluZyYmcGhhc2U9PT0nbmF2aWdhdGUnOwogICAgICAgIGlmKCFydW5uaW5nJiZzdGFsZSgpJiYhZXJyb3JUZXh0JiYhZGlydHkpbm90ZS50ZXh0Q29udGVudD0nUMWZZWQgb3RldsWZZW7DrW0gem5vdnUgb3bEm8WZw61tIGRvc3R1cG5vc3QuJzsKICAgICAgfQogICAgICBmdW5jdGlvbiBzZXRGb3VuZCh2YWx1ZXMsbWVzc2FnZSl7c2xvdHM9dmFsdWVzO2ZvdW5kRGF5PXBhcnRzKHZhbHVlc1swXS5zdGFydCkuZGF0ZTtmb3VuZEF0PURhdGUubm93KCk7Zm91bmRDaGFuZ2VzPXN0YXRlLmNoYW5nZXM7Zm91bmRPdmVydGltZT1wcmVmZXJlbmNlcy5pbmNsdWRlT3ZlcnRpbWU7ZXJyb3JUZXh0PScnO2J1dHRvbi50ZXh0Q29udGVudD0nTmFqw610IG5lamJsacW+xaHDrSB0ZXJtw61uJztub3RlLnRleHRDb250ZW50PW1lc3NhZ2U7cGFpbnQoKTt9CiAgICAgIGFzeW5jIGZ1bmN0aW9uIHJ1bihtb2RlLHRhcmdldD1udWxsKXsKICAgICAgICBpZihydW5uaW5nfHxzZWFyY2hpbmd8fG5hdmlnYXRpbmd8fCFzZWxlY3QudmFsdWV8fCFzdGF0ZS50cmFuc3BvcnR8fHN0YXRlLnBlbmRpbmcuc2l6ZXx8IWVuYWJsZWR8fGRpcnR5KXJldHVybjsKICAgICAgICBpZihtb2RlPT09J25leHQnJiYhZm91bmREYXl8fG1vZGU9PT0nb3BlbicmJiF0YXJnZXQpcmV0dXJuOwogICAgICAgIGNvbnN0IHByZXZpb3VzRGF5PWZvdW5kRGF5LGlkPXNlbGVjdC52YWx1ZSxjaGFuZ2VzPXN0YXRlLmNoYW5nZXMsaW5jbHVkZU92ZXJ0aW1lPXByZWZlcmVuY2VzLmluY2x1ZGVP",
      "dmVydGltZSxwYXRpZW50UHJlZmVyZW5jZXM9ey4uLmZpbHRlcixkYXlzOlsuLi5maWx0ZXIuZGF5c119OwogICAgICAgIHJ1bm5pbmc9dHJ1ZTtuYXZpZ2F0aW5nPXRydWU7cGhhc2U9J3NlYXJjaCc7YWJvcnQ9bmV3IEFib3J0Q29udHJvbGxlcigpO2NvbnN0IHNpZ25hbD1hYm9ydC5zaWduYWw7CiAgICAgICAgY29uc3QgdGltZXI9c2V0VGltZW91dCgoKT0+YWJvcnQ/LmFib3J0KCksTWF0aC5tYXgoMzAwMDAsTnVtYmVyKFRJTUVPVVRTLnNlYXJjaCl8fDMwMDAwKSk7CiAgICAgICAgY29uc3QgY2hlY2s9KCk9PntpZihzaWduYWwuYWJvcnRlZHx8Y2hhbmdlcyE9PXN0YXRlLmNoYW5nZXN8fCFvbkNhbGVuZGFyKCl8fGlkIT09QUxMJiZwZXJtYW5lbnRseUhpZGRlbi5oYXMoaWQpKXRocm93IEVycm9yKCdLYWxlbmTDocWZIHNlIHptxJtuaWwgbmVibyBobGVkw6Fuw60gYnlsbyB6cnXFoWVuby4gWmt1c3RlIHpub3Z1LicpO307CiAgICAgICAgY29uc3QgZ3VhcmQ9KCk9PntpZihzaWduYWwuYWJvcnRlZHx8IW9uQ2FsZW5kYXIoKSl0aHJvdyBFcnJvcignUMWZZWNob2QgYnlsIHDFmWVydcWhZW4uIFprb250cm9sdWp0ZSBmaWx0ciB0ZXJhcGV1dMWvLicpO307CiAgICAgICAgZXJyb3JUZXh0PScnO2J1dHRvbi50ZXh0Q29udGVudD0nT3bEm8WZdWpp4oCmJztub3RlLnRleHRDb250ZW50PSdOYcSNw610w6FtIHJvenZyaOKApic7Y2FuY2VsLmhpZGRlbj1mYWxzZTsKICAgICAgICB0cnl7CiAgICAgICAgICByZW5kZXIoKTtzeW5jKCk7CiAgICAgICAg",
      "ICBjb25zdCBhdXRoPXtoZWFkZXJzOm5ldyBIZWFkZXJzKHN0YXRlLnRyYW5zcG9ydC5oZWFkZXJzKSxjcmVkZW50aWFsczpzdGF0ZS50cmFuc3BvcnQuY3JlZGVudGlhbHN9OwogICAgICAgICAgY29uc3QgcmVzb3VyY2VzPWFycmF5T2YoYXdhaXQgcmVhZEFwaSgnaHR0cHM6Ly9hcGkuZnl6aW9uLmN6L3YxL2NhbGVuZGFyLXVzZXJzL3Jlc291cmNlcy8nLGF1dGgsc2lnbmFsKSk7Y2hlY2soKTsKICAgICAgICAgIGNvbnN0IG1hdGNoZXM9cmVzb3VyY2VzLmZpbHRlcihyPT4hcGVybWFuZW50bHlIaWRkZW4uaGFzKHIuaWQpJiYoaWQ9PT1BTEx8fHIuaWQ9PT1pZCkpOwogICAgICAgICAgaWYoIW1hdGNoZXMubGVuZ3RofHxpZCE9PUFMTCYmbWF0Y2hlcy5sZW5ndGghPT0xKXRocm93IEVycm9yKCdUZXJhcGV1dHkgbmVsemUgamVkbm96bmHEjW7EmyBvdsSbxZlpdC4nKTsKICAgICAgICAgIGlmKG1hdGNoZXMuc29tZShyPT50eXBlb2Ygci5pZCE9PSdzdHJpbmcnfHwhci5pZCl8fG5ldyBTZXQobWF0Y2hlcy5tYXAocj0+ci5pZCkpLnNpemUhPT1tYXRjaGVzLmxlbmd0aCl0aHJvdyBFcnJvcignTmVwbGF0bsO9IHNlem5hbSB0ZXJhcGV1dMWvLicpOwogICAgICAgICAgYXN5bmMgZnVuY3Rpb24gZ2V0U2xvdHMoZnJvbSx0byxzZWxlY3RlZCxjaGVja05vdz1jaGVjayl7CiAgICAgICAgICAgIGNoZWNrTm93KCk7Y29uc3QgdXJsPW5ldyBVUkwoJ2h0dHBzOi8vYXBpLmZ5emlvbi5jei92MS9jYWxlbmRhci11c2Vycy9ldmVudHMvJyk7dXJsLnNlYXJjaFBh",
      "cmFtcy5zZXQoJ3N0YXJ0JyxuZXcgRGF0ZShmcm9tKS50b0lTT1N0cmluZygpKTt1cmwuc2VhcmNoUGFyYW1zLnNldCgnZW5kJyxuZXcgRGF0ZSh0bykudG9JU09TdHJpbmcoKSk7Zm9yKGNvbnN0IHIgb2Ygc2VsZWN0ZWQpdXJsLnNlYXJjaFBhcmFtcy5hcHBlbmQoJ3VzZXJfaWRzJyxyLmlkKTsKICAgICAgICAgICAgY29uc3QgZXZlbnRzPWF2YWlsYWJpbGl0eU9ubHkoYXJyYXlPZihhd2FpdCByZWFkQXBpKHVybCxhdXRoLHNpZ25hbCkpKTtjaGVja05vdygpOwogICAgICAgICAgICBjb25zdCByZXN1bHQ9ZmluZEFsbFNsb3RzKHtyZXNvdXJjZXM6c2VsZWN0ZWQsZXZlbnRzLGZyb20sdG8sZHVyYXRpb246MzAsbm93OkRhdGUubm93KCkrMSxsaW1pdDpNYXRoLmNlaWwoKHRvLWZyb20pLzkwMDAwMCs4KSpzZWxlY3RlZC5sZW5ndGgrMSxwYXRpZW50UHJlZmVyZW5jZXMsaW5jbHVkZU92ZXJ0aW1lLGJsb2NraW5nOnByZWZlcmVuY2VzfSk7CiAgICAgICAgICAgIGlmKHJlc3VsdC5tb3JlKXRocm93IEVycm9yKCdWw71zbGVka3kgbmVqc291IMO6cGxuw6kuIFprdXN0ZSBrb25rcsOpdG7DrWhvIHRlcmFwZXV0YS4nKTtyZXR1cm4gcmVzdWx0LnNsb3RzOwogICAgICAgICAgfQogICAgICAgICAgYXN5bmMgZnVuY3Rpb24gZXhhY3QocyxjaGVja05vdyl7CiAgICAgICAgICAgIGNvbnN0IHNlbGVjdGVkPW1hdGNoZXMuZmlsdGVyKHI9PnIuaWQ9PT1zLnJlc291cmNlSWQmJiFwZXJtYW5lbnRseUhpZGRlbi5oYXMoci5pZCkpO2lmKHNlbGVjdGVkLmxlbmd0",
      "aCE9PTEpcmV0dXJuIG51bGw7CiAgICAgICAgICAgIGNvbnN0IGRhdGU9cGFydHMocy5zdGFydCkuZGF0ZSxmcm9tPWxvY2FsTXMoZGF0ZSwnMDA6MDA6MDAnKSx0bz1sb2NhbE1zKG5leHREYXkoZGF0ZSksJzAwOjAwOjAwJyk7CiAgICAgICAgICAgIHJldHVybiAoYXdhaXQgZ2V0U2xvdHMoZnJvbSx0byxzZWxlY3RlZCxjaGVja05vdykpLmZpbmQoeD0+eC5yZXNvdXJjZUlkPT09cy5yZXNvdXJjZUlkJiZ4LnN0YXJ0PT09cy5zdGFydCYmeC5lbmQ9PT1zLmVuZCl8fG51bGw7CiAgICAgICAgICB9CiAgICAgICAgICBsZXQgY2FuZGlkYXRlPW51bGw7CiAgICAgICAgICBpZihtb2RlPT09J29wZW4nKXsKICAgICAgICAgICAgY2FuZGlkYXRlPWF3YWl0IGV4YWN0KHRhcmdldCxjaGVjayk7CiAgICAgICAgICAgIGlmKCFjYW5kaWRhdGUpe2ludmFsaWRhdGUoJ1RlbnRvIHRlcm3DrW4gamnFviBuZW7DrSBkb3N0dXBuw70uIEhsZWRlanRlIHpub3Z1LicpO3JldHVybjt9CiAgICAgICAgICB9ZWxzZXsKICAgICAgICAgICAgY29uc3QgdG9kYXk9cGFydHMoRGF0ZS5ub3coKSkuZGF0ZSxsb3dlcj1sb2NhbE1zKG1vZGU9PT0nbmV4dCc/bmV4dERheShwcmV2aW91c0RheSk6dG9kYXksJzAwOjAwOjAwJyk7CiAgICAgICAgICAgIGZvcihjb25zdCBjaHVuayBvZiByYW5nZUNodW5rcyh0b2RheSwxODApKXsKICAgICAgICAgICAgICBjaGVjaygpO2lmKGNodW5rLnRvPD1sb3dlciljb250aW51ZTtub3RlLnRleHRDb250ZW50PSdIbGVkw6FtIGRvICcrZGF5Rm10",
      "LmZvcm1hdChjaHVuay50by0xKSsn4oCmJzsKICAgICAgICAgICAgICBjb25zdCBmb3VuZD1hd2FpdCBnZXRTbG90cyhNYXRoLm1heChjaHVuay5mcm9tLGxvd2VyKSxjaHVuay50byxtYXRjaGVzKTsKICAgICAgICAgICAgICBpZighZm91bmQubGVuZ3RoKWNvbnRpbnVlOwogICAgICAgICAgICAgIGNvbnN0IGZpcnN0RGF0ZT1wYXJ0cyhmb3VuZFswXS5zdGFydCkuZGF0ZTsKICAgICAgICAgICAgICBzZXRGb3VuZChmb3VuZC5maWx0ZXIocz0+cGFydHMocy5zdGFydCkuZGF0ZT09PWZpcnN0RGF0ZSksJzMwIG1pbiDCtyB2eWJlcnRlIMSNYXMnKTtjYW5kaWRhdGU9c2xvdHNbMF07YnJlYWs7CiAgICAgICAgICAgIH0KICAgICAgICAgICAgaWYoIWNhbmRpZGF0ZSl7aWYobW9kZT09PSduZXh0JyYmc2xvdHMubGVuZ3RoKXtlcnJvclRleHQ9J0RhbMWhw60gdm9sbsO9IGRlbiB2IGhvcml6b250dSAxODAgZG7DrSBuZW5hbGV6ZW4uJztub3RlLnRleHRDb250ZW50PWVycm9yVGV4dDt9ZWxzZSBpbnZhbGlkYXRlKCdWIGhvcml6b250dSAxODAgZG7DrSBuZW7DrSB2aG9kbsO9IHRlcm3DrW4uJyk7cmV0dXJuO30KICAgICAgICAgIH0KICAgICAgICAgIGNoZWNrKCk7CiAgICAgICAgICBpZihtb2RlPT09J29wZW4nfHxtb2RlPT09J25leHQnKXsKICAgICAgICAgICAgcGhhc2U9J25hdmlnYXRlJztjYW5jZWwuaGlkZGVuPXRydWU7bm90ZS50ZXh0Q29udGVudD0nWm9icmF6dWppIHBvdXplIHRlcmFwZXV0YeKApic7CiAgICAgICAgICAgIGNvbnN0IGNvdW50",
      "PWF3YWl0IHNldFRoZXJhcGlzdFNlbGVjdGlvbihyZXNvdXJjZXMsW2NhbmRpZGF0ZS5yZXNvdXJjZUlkXSxndWFyZCwoKT0+e30pO2d1YXJkKCk7aWYoY291bnQhPT0xKXRocm93IEVycm9yKCdGaWx0ciBuZXBvdHZyZGlsIGplZGluw6lobyB0ZXJhcGV1dGEuJyk7CiAgICAgICAgICAgIGNvbnN0IHZlcmlmaWVkPWF3YWl0IGV4YWN0KGNhbmRpZGF0ZSxndWFyZCk7aWYoIXZlcmlmaWVkKXtpbnZhbGlkYXRlKCdUZXJtw61uIGppxb4gbmVuw60gdm9sbsO9LiBIbGVkZWp0ZSB6bm92dS4nKTtyZXR1cm47fQogICAgICAgICAgICBub3RlLnRleHRDb250ZW50PSdPdGV2w61yw6FtIGthbGVuZMOhxZnigKYnO2F3YWl0IG5hdmlnYXRlVG9TbG90KHZlcmlmaWVkLHZlcmlmaWVkLnJlc291cmNlSWQpO25vdGUudGV4dENvbnRlbnQ9J090ZXbFmWVubzogJyt2ZXJpZmllZC50aXRsZSsnIMK3ICcrZm9ybWF0KHZlcmlmaWVkKTsKICAgICAgICAgIH0KICAgICAgICB9Y2F0Y2goZSl7ZXJyb3JUZXh0PShwaGFzZT09PSduYXZpZ2F0ZSc/J1DFmWVjaG9kL2ZpbHRyOiAnOidIbGVkw6Fuw606ICcpKyhzaWduYWwuYWJvcnRlZD8nenJ1xaFlbm8gbmVibyB2eXByxaFlbCDEjWFzJzplLm1lc3NhZ2UpO25vdGUudGV4dENvbnRlbnQ9ZXJyb3JUZXh0O30KICAgICAgICBmaW5hbGx5e2NsZWFyVGltZW91dCh0aW1lcik7YWJvcnQ9bnVsbDtydW5uaW5nPWZhbHNlO3BoYXNlPScnO25hdmlnYXRpbmc9ZmFsc2U7YnV0dG9uLnRleHRDb250ZW50PSdOYWrDrXQgbmVqYmxpxb7F",
      "ocOtIHRlcm3DrW4nO2NhbmNlbC5oaWRkZW49dHJ1ZTtyZW5kZXIoKTtzeW5jKCk7fQogICAgICB9CiAgICAgIGZ1bmN0aW9uIG1hcmtEaXJ0eSgpe2RpcnR5PXRydWU7aW52YWxpZGF0ZSgnUG90dnLEj3RlIHptxJtudSBmaWx0cnUuJyk7ZmlsdGVyU3VtbWFyeSgpO3N5bmMoKTt9CiAgICAgIGZvcihjb25zdCBpIG9mIFsuLi5kYXlzSW5wdXRzLnZhbHVlcygpLHRpbWVGcm9tLHRpbWVUb10paS5vbmNoYW5nZT1tYXJrRGlydHk7CiAgICAgIGFwcGx5Lm9uY2xpY2s9KCk9Pnt0cnl7ZmlsdGVyPWN1cnJlbnRGaWx0ZXIoKTtkaXJ0eT1mYWxzZTtwZXJzaXN0KGZpbHRlcktleSxKU09OLnN0cmluZ2lmeShmaWx0ZXIpKTtmaWx0ZXJTdW1tYXJ5KCk7ZmlsdGVycy5vcGVuPWZhbHNlO2ludmFsaWRhdGUoKTtzeW5jKCk7dm9pZCBydW4oJ2ZpbmQnKTt9Y2F0Y2goZSl7bm90ZS50ZXh0Q29udGVudD1lLm1lc3NhZ2U7fX07CiAgICAgIHJlc2V0Lm9uY2xpY2s9KCk9PntmaWx0ZXI9ZGVmYXVsdEZpbHRlcigpO2RpcnR5PWZhbHNlO2ZpbGxGaWx0ZXIoKTtwZXJzaXN0KGZpbHRlcktleSxKU09OLnN0cmluZ2lmeShmaWx0ZXIpKTtmaWx0ZXJzLm9wZW49ZmFsc2U7aW52YWxpZGF0ZSgpO3N5bmMoKTt2b2lkIHJ1bignZmluZCcpO307CiAgICAgIGNvbGxhcHNlLm9uY2xpY2s9KCk9Pntjb2xsYXBzZWQ9IWNvbGxhcHNlZDtwZXJzaXN0KGNvbGxhcHNlS2V5LGNvbGxhcHNlZD8nMSc6JzAnKTtzeW5jKCk7fTsKICAgICAgc2VsZWN0Lm9uY2hhbmdlPSgpPT57Y2hvc2Vu",
      "PXNlbGVjdC52YWx1ZTtwZXJzaXN0KGtleSxjaG9zZW4pO2ludmFsaWRhdGUoZGlydHk/J1BvdHZyxI90ZSB6bcSbbnUgZmlsdHJ1Lic6JycpO3N5bmMoKTtpZighZGlydHkpdm9pZCBydW4oJ2ZpbmQnKTt9OwogICAgICBidXR0b24ub25jbGljaz1yZWZyZXNoLm9uY2xpY2s9KCk9PnZvaWQgcnVuKCdmaW5kJyk7bmV4dC5vbmNsaWNrPSgpPT52b2lkIHJ1bignbmV4dCcpO2NhbmNlbC5vbmNsaWNrPSgpPT57aWYocGhhc2U9PT0nc2VhcmNoJylhYm9ydD8uYWJvcnQoKTt9OwogICAgICB3aW5kb3cuYWRkRXZlbnRMaXN0ZW5lcignZnl6aW9uLXBsdXMtbW9kdWxlLXNldHRpbmdzLWltcG9ydGVkJywoKT0+ewogICAgICAgIGNvbnN0IGNmZz1yZWFkTW9kdWxlU2V0dGluZ3MobG9jYWxTdG9yYWdlKS5xdWljaztjaG9zZW49Y2ZnLnRoZXJhcGlzdDtjb2xsYXBzZWQ9Y2ZnLmNvbGxhcHNlZDtlbmFibGVkPWNmZy5lbmFibGVkO2ZpbHRlcj1jZmcuZmlsdGVyOwogICAgICAgIGRpcnR5PWZhbHNlO3NpZ25hdHVyZT0nJztpZihzaG93KXNob3cuY2hlY2tlZD1lbmFibGVkO2ZpbGxGaWx0ZXIoKTtpbnZhbGlkYXRlKCk7c3luYygpOwogICAgICB9KTsKICAgICAgaW52YWxpZGF0ZSgpO3N5bmMoKTtzZXRJbnRlcnZhbChzeW5jLDUwMCk7CiAgICAgIC8vIEZZWklPTl9ORUFSRVNUX0ZSRUVfVElMRV9IT1ZFUl8zMgogICAgICAvLyBaYWNob3bDoSBnZW9tZXRyaWkgd2lkZ2V0dSwgYWJ5IHNlIHDFmWkgcMWZaWJsw63FvmVuw60gbmVwb2h5Ym92YWwgcG9kIGt1cnpv",
      "cmVtLgogICAgICBjb25zdCBob3Zlck1lZGlhPXdpbmRvdy5tYXRjaE1lZGlhKCcoaG92ZXI6IGhvdmVyKSBhbmQgKHBvaW50ZXI6IGZpbmUpJyk7CiAgICAgIGNvbnN0IGhvdmVyUmFkaXVzPTQ4LCBob3ZlckRlbGF5PTQ1MDsKICAgICAgbGV0IGhvdmVyVGltZXI9bnVsbCwgaG92ZXJQb2ludD1udWxsLCBob3ZlcktleWJvYXJkPWZhbHNlLCBob3ZlclNob3duPW51bGw7CiAgICAgIHRpbGUuc3R5bGUudHJhbnNpdGlvbj0nb3BhY2l0eSAxNDBtcyBlYXNlJzsKICAgICAgZnVuY3Rpb24gaG92ZXJQYWludChzaG93KXsKICAgICAgICBpZihob3ZlclNob3duPT09c2hvdylyZXR1cm47CiAgICAgICAgaG92ZXJTaG93bj1zaG93O3RpbGUuc3R5bGUub3BhY2l0eT1zaG93PycxJzonMCc7dGlsZS5zdHlsZS5wb2ludGVyRXZlbnRzPXNob3c/J2F1dG8nOidub25lJzsKICAgICAgfQogICAgICBmdW5jdGlvbiBob3Zlck5lYXIobm9kZSl7CiAgICAgICAgaWYoIWhvdmVyUG9pbnR8fG5vZGUuaGlkZGVuKXJldHVybiBmYWxzZTsKICAgICAgICBjb25zdCByPW5vZGUuZ2V0Qm91bmRpbmdDbGllbnRSZWN0KCk7CiAgICAgICAgcmV0dXJuIHIud2lkdGg+MCYmci5oZWlnaHQ+MCYmaG92ZXJQb2ludC54Pj1yLmxlZnQtaG92ZXJSYWRpdXMmJmhvdmVyUG9pbnQueDw9ci5yaWdodCtob3ZlclJhZGl1cyYmaG92ZXJQb2ludC55Pj1yLnRvcC1ob3ZlclJhZGl1cyYmaG92ZXJQb2ludC55PD1yLmJvdHRvbStob3ZlclJhZGl1czsKICAgICAgfQogICAgICBmdW5jdGlvbiBo",
      "b3ZlcldhbnRlZCgpe3JldHVybiAhaG92ZXJNZWRpYS5tYXRjaGVzfHwoaG92ZXJLZXlib2FyZCYmdGlsZS5jb250YWlucyhyb290LmFjdGl2ZUVsZW1lbnQpKXx8aG92ZXJOZWFyKHRpbGUpfHxob3Zlck5lYXIocm93KTt9CiAgICAgIGZ1bmN0aW9uIGhvdmVyU3luYyhpbW1lZGlhdGU9ZmFsc2UpewogICAgICAgIGlmKHRpbGUuaGlkZGVuKXtjbGVhclRpbWVvdXQoaG92ZXJUaW1lcik7aG92ZXJUaW1lcj1udWxsO2hvdmVyUGFpbnQoZmFsc2UpO3JldHVybjt9CiAgICAgICAgaWYoaG92ZXJXYW50ZWQoKSl7Y2xlYXJUaW1lb3V0KGhvdmVyVGltZXIpO2hvdmVyVGltZXI9bnVsbDtob3ZlclBhaW50KHRydWUpO3JldHVybjt9CiAgICAgICAgaWYoaW1tZWRpYXRlKXtjbGVhclRpbWVvdXQoaG92ZXJUaW1lcik7aG92ZXJUaW1lcj1udWxsO2hvdmVyUGFpbnQoZmFsc2UpO3JldHVybjt9CiAgICAgICAgaWYoaG92ZXJUaW1lcj09PW51bGwmJmhvdmVyU2hvd24hPT1mYWxzZSlob3ZlclRpbWVyPXNldFRpbWVvdXQoKCk9Pntob3ZlclRpbWVyPW51bGw7aWYoIWhvdmVyV2FudGVkKCkpaG92ZXJQYWludChmYWxzZSk7fSxob3ZlckRlbGF5KTsKICAgICAgfQogICAgICB3aW5kb3cuYWRkRXZlbnRMaXN0ZW5lcigncG9pbnRlcm1vdmUnLGU9PntpZihlLnBvaW50ZXJUeXBlPT09J3RvdWNoJylyZXR1cm47aG92ZXJQb2ludD17eDplLmNsaWVudFgseTplLmNsaWVudFl9O2hvdmVyU3luYygpO30se3Bhc3NpdmU6dHJ1ZSxjYXB0dXJlOnRydWV9KTsKICAgICAgZG9j",
      "dW1lbnQuZG9jdW1lbnRFbGVtZW50LmFkZEV2ZW50TGlzdGVuZXIoJ3BvaW50ZXJsZWF2ZScsKCk9Pntob3ZlclBvaW50PW51bGw7aG92ZXJTeW5jKCk7fSx7cGFzc2l2ZTp0cnVlfSk7CiAgICAgIHdpbmRvdy5hZGRFdmVudExpc3RlbmVyKCdibHVyJywoKT0+e2hvdmVyUG9pbnQ9bnVsbDtob3ZlclN5bmMoKTt9KTsKICAgICAgd2luZG93LmFkZEV2ZW50TGlzdGVuZXIoJ2tleWRvd24nLCgpPT57aG92ZXJLZXlib2FyZD10cnVlO2hvdmVyU3luYygpO30sdHJ1ZSk7CiAgICAgIHdpbmRvdy5hZGRFdmVudExpc3RlbmVyKCdwb2ludGVyZG93bicsZT0+e2lmKGUucG9pbnRlclR5cGUhPT0ndG91Y2gnKXtob3ZlcktleWJvYXJkPWZhbHNlO2hvdmVyUG9pbnQ9e3g6ZS5jbGllbnRYLHk6ZS5jbGllbnRZfTtob3ZlclN5bmMoKTt9fSx0cnVlKTsKICAgICAgdGlsZS5hZGRFdmVudExpc3RlbmVyKCdmb2N1c2luJywoKT0+e2lmKGhvdmVyS2V5Ym9hcmQpaG92ZXJTeW5jKCk7fSk7CiAgICAgIHRpbGUuYWRkRXZlbnRMaXN0ZW5lcignZm9jdXNvdXQnLCgpPT5xdWV1ZU1pY3JvdGFzaygoKT0+aG92ZXJTeW5jKCkpKTsKICAgICAgaG92ZXJNZWRpYS5hZGRFdmVudExpc3RlbmVyKCdjaGFuZ2UnLCgpPT5ob3ZlclN5bmModHJ1ZSkpOwogICAgICB3aW5kb3cuYWRkRXZlbnRMaXN0ZW5lcigncmVzaXplJywoKT0+aG92ZXJTeW5jKCkpOwogICAgICBuZXcgTXV0YXRpb25PYnNlcnZlcigoKT0+aG92ZXJTeW5jKCkpLm9ic2VydmUodGlsZSx7YXR0cmlidXRlczp0cnVl",
      "LGF0dHJpYnV0ZUZpbHRlcjpbJ2hpZGRlbiddfSk7CiAgICAgIGhvdmVyU3luYyh0cnVlKTtzZXRJbnRlcnZhbChob3ZlclN5bmMsMjUwKTsKICAgIH0pKCk7CgogICAgLy8gRllaSU9OX0VNQkVEREVEX1VQREFURVJfVjEKICAgIC8vIEZZWklPTl9FTUJFRERFRF9VUERBVEVSX1YyCiAgICAvLyBGWVpJT05fRU1CRURERURfVVBEQVRFUl9WMjEKICAgIC8vIEZZWklPTl9FTUJFRERFRF9VUERBVEVSX1YyMgogICAgKCgpPT57CiAgICBjb25zdCBmelVwZGF0ZXJTbmFwc2hvdCA9ICIiOwpmdW5jdGlvbiB2YWxpZGF0ZVNvdXJjZShzb3VyY2UpIHsKICBpZih0eXBlb2Ygc291cmNlIT09J3N0cmluZyd8fHNvdXJjZS5sZW5ndGg+NDAwMDAwMCl0aHJvdyBFcnJvcignTmVwbGF0bsO9IG5lYm8gcMWZw61sacWhIHZlbGvDvSBzb3Vib3IuJyk7CiAgY29uc3QgaGVhZGVyPS9eXHMqXC9cL1xzKj09VXNlclNjcmlwdD09W1xzXFNdKj9eXHMqXC9cL1xzKj09XC9Vc2VyU2NyaXB0PT1bXlxyXG5dKi9tLmV4ZWMoc291cmNlKTsKICBpZighaGVhZGVyfHwhL15ccypcL1wvXHMqQG5hbWVccytbXlxyXG5dKkZ5emlvblwrL2ltLnRlc3QoaGVhZGVyWzBdKXx8IS9eXHMqXC9cL1xzKkBtYXRjaFxzK2h0dHBzOlwvXC9hcHBcLmZ5emlvblwuY3pcLy9pbS50ZXN0KGhlYWRlclswXSkpdGhyb3cgRXJyb3IoJ1Z5YmVydGUgc2t1dGXEjW7DvSBGeXppb24rIC51c2VyLmpzIHBybyBhcHAuZnl6aW9uLmN6LicpOwogIHJldHVybiB7aGVhZGVyRW5kOmhlYWRlci5pbmRleCtoZWFk",
      "ZXJbMF0ubGVuZ3RoLHZlcnNpb246aGVhZGVyWzBdLm1hdGNoKC9eXHMqXC9cL1xzKkB2ZXJzaW9uXHMrKFteXHJcbl0rKS9tKT8uWzFdPy50cmltKCl8fCduZXV2ZWRlbmEnfTsKfQpmdW5jdGlvbiBzeW50YXhDaGVjayhzb3VyY2UpIHsKICB0cnkgeyBuZXcgRnVuY3Rpb24oc291cmNlKTsgcmV0dXJuICdLb250cm9sYSBzeW50YXhlIMO6c3DEm8WhbsOhLic7IH0KICBjYXRjaChlKSB7IGlmKGUgaW5zdGFuY2VvZiBFdmFsRXJyb3J8fC91bnNhZmUtZXZhbHxjb250ZW50IHNlY3VyaXR5IHBvbGljeS9pLnRlc3QoZS5tZXNzYWdlKSlyZXR1cm4gJ1Byb2hsw63FvmXEjSBibG9rdWplIGtvbnRyb2x1IHN5bnRheGUgKENTUCk7IHprb250cm9sdWp0ZSBrw7NkIHYgVGFtcGVybW9ua2V5Lic7IHRocm93IEVycm9yKCdDaHliYSBzeW50YXhlOiAnK2UubWVzc2FnZSk7IH0KfQpmdW5jdGlvbiBhcHBseVBhY2thZ2Uoc291cmNlLHBrZykgewogIGNvbnN0IG1ldGE9dmFsaWRhdGVTb3VyY2Uoc291cmNlKTsKICBpZighcGtnfHxwa2cuZm9ybWF0IT09J2Z5emlvbi1wbHVzLXBhdGNoLXYxJ3x8dHlwZW9mIHBrZy50aXRsZSE9PSdzdHJpbmcnfHxwa2cudGl0bGUubGVuZ3RoPjE1MHx8IS9eRllaSU9OX1tBLVowLTlfXXs1LDEwMH0kLy50ZXN0KHBrZy5tYXJrZXIpfHwhQXJyYXkuaXNBcnJheShwa2cuZWRpdHMpfHwhcGtnLmVkaXRzLmxlbmd0aHx8cGtnLmVkaXRzLmxlbmd0aD4zMCl0aHJvdyBFcnJvcignTmVwb2Rwb3JvdmFuw70gZm9ybcOhdCBha3R1YWxpemHE",
      "jW7DrWhvIGJhbMOtxI1rdS4nKTsKICBpZihzb3VyY2UuaW5jbHVkZXMocGtnLm1hcmtlcikpdGhyb3cgRXJyb3IoJ1RhdG8gYWt0dWFsaXphY2UgamnFviBieWxhIHBvdcW+aXRhLicpOwogIGlmKHBrZy52ZXJzaW9ucyE9PXVuZGVmaW5lZCYmKCFBcnJheS5pc0FycmF5KHBrZy52ZXJzaW9ucyl8fCFwa2cudmVyc2lvbnMuaW5jbHVkZXMobWV0YS52ZXJzaW9uKSkpdGhyb3cgRXJyb3IoJ0JhbMOtxI1layBuZW7DrSB1csSNZW4gcHJvIHZlcnppICcrbWV0YS52ZXJzaW9uKycuJyk7CiAgaWYocGtnLnJlcXVpcmVzIT09dW5kZWZpbmVkJiYoIUFycmF5LmlzQXJyYXkocGtnLnJlcXVpcmVzKXx8cGtnLnJlcXVpcmVzLnNvbWUoaz0+dHlwZW9mIGshPT0nc3RyaW5nJ3x8IWt8fCFzb3VyY2UuaW5jbHVkZXMoaykpKSl0aHJvdyBFcnJvcignQ2h5YsOtIHBvxb5hZG92YW7DoSDEjcOhc3QgemRyb2pvdsOpaG8ga8OzZHUuJyk7CiAgbGV0IHJlc3VsdD1zb3VyY2U7CiAgZm9yKGNvbnN0IGVkaXQgb2YgcGtnLmVkaXRzKXsKICAgIGlmKCFlZGl0fHx0eXBlb2YgZWRpdC5maW5kIT09J3N0cmluZyd8fCFlZGl0LmZpbmR8fHR5cGVvZiBlZGl0LnJlcGxhY2UhPT0nc3RyaW5nJ3x8ZWRpdC5yZXBsYWNlLmxlbmd0aD4xMDAwMDAwfHwvPT1cLz9Vc2VyU2NyaXB0PT0vLnRlc3QoZWRpdC5yZXBsYWNlKSl0aHJvdyBFcnJvcignTmVwbGF0bsOhIG9wZXJhY2UgdiBiYWzDrcSNa3UuJyk7CiAgICBjb25zdCBpbmRleD1yZXN1bHQuaW5kZXhPZihlZGl0LmZpbmQpOwogICAg",
      "aWYoaW5kZXg8bWV0YS5oZWFkZXJFbmR8fHJlc3VsdC5pbmRleE9mKGVkaXQuZmluZCxpbmRleCsxKSE9PS0xKXRocm93IEVycm9yKCdNw61zdG8gw7pwcmF2eSBuZW7DrSBqZWRub3puYcSNbsOpIG5lYm8gamUgdiBtZXRhZGF0ZWNoLiBTa3JpcHQgbmVieWwgem3Em27Em24uJyk7CiAgICByZXN1bHQ9cmVzdWx0LnNsaWNlKDAsaW5kZXgpK2VkaXQucmVwbGFjZStyZXN1bHQuc2xpY2UoaW5kZXgrZWRpdC5maW5kLmxlbmd0aCk7CiAgfQogIGlmKCFyZXN1bHQuaW5jbHVkZXMocGtnLm1hcmtlcikpdGhyb3cgRXJyb3IoJ0JhbMOtxI1layBuZW9ic2FodWplIHN2xa9qIGlkZW50aWZpa8OhdG9yLicpOwogIHZhbGlkYXRlU291cmNlKHJlc3VsdCk7Y29uc3Qgc3RhdHVzPXN5bnRheENoZWNrKHJlc3VsdCk7cmV0dXJuIHtyZXN1bHQsc3RhdHVzLHZlcnNpb246bWV0YS52ZXJzaW9uLHRpdGxlOnBrZy50aXRsZX07Cn0KZnVuY3Rpb24gZG93bmxvYWRTY3JpcHQocmVzdWx0LG5hbWUpewogIGNvbnN0IHVybD1VUkwuY3JlYXRlT2JqZWN0VVJMKG5ldyBCbG9iKFtyZXN1bHRdLHt0eXBlOid0ZXh0L2phdmFzY3JpcHQ7Y2hhcnNldD11dGYtOCd9KSk7CiAgY29uc3QgYT1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdhJyk7YS5ocmVmPXVybDthLmRvd25sb2FkPW5hbWU7ZG9jdW1lbnQuYm9keS5hcHBlbmQoYSk7YS5jbGljaygpO2EucmVtb3ZlKCk7c2V0VGltZW91dCgoKT0+VVJMLnJldm9rZU9iamVjdFVSTCh1cmwpLDMwMDAwKTsKfQoKY29uc3Qgc25hcHNob3RQ",
      "YXR0ZXJuPSgpPT4vXihccypjb25zdCBmelVwZGF0ZXJTbmFwc2hvdCA9ICkoPzoiW0EtWmEtejAtOSsvPV0qInxcW1xuKD86WyBcdF0qIltBLVphLXowLTkrLz1dKiIsP1xuKSpbIFx0XSpcXVwuam9pblwoJydcKSkoO1sgXHRdKikkL2dtOwpmdW5jdGlvbiBzdHJpcFNuYXBzaG90KHNvdXJjZSl7CiAgY29uc3QgaGl0cz1bLi4uc291cmNlLm1hdGNoQWxsKHNuYXBzaG90UGF0dGVybigpKV07CiAgaWYoaGl0cy5sZW5ndGghPT0xKXRocm93IEVycm9yKCdDaHliw60gamVkbm96bmHEjW7DvSBsb2vDoWxuw60gb3Rpc2sgc2tyaXB0dS4nKTsKICByZXR1cm4gc291cmNlLnJlcGxhY2Uoc25hcHNob3RQYXR0ZXJuKCksKF9tLGEsYik9PmErJyIiJytiKTsKfQpmdW5jdGlvbiBlbmNvZGVTb3VyY2Uoc291cmNlKXsKICBjb25zdCBieXRlcz1uZXcgVGV4dEVuY29kZXIoKS5lbmNvZGUoc291cmNlKTtsZXQgYmluYXJ5PScnOwogIGZvcihsZXQgaT0wO2k8Ynl0ZXMubGVuZ3RoO2krPTE2Mzg0KWJpbmFyeSs9U3RyaW5nLmZyb21DaGFyQ29kZSguLi5ieXRlcy5zdWJhcnJheShpLGkrMTYzODQpKTsKICByZXR1cm4gYnRvYShiaW5hcnkpOwp9CmZ1bmN0aW9uIGRlY29kZVNvdXJjZShlbmNvZGVkKXtyZXR1cm4gbmV3IFRleHREZWNvZGVyKCd1dGYtOCcse2ZhdGFsOnRydWV9KS5kZWNvZGUoVWludDhBcnJheS5mcm9tKGF0b2IoZW5jb2RlZCksYz0+Yy5jaGFyQ29kZUF0KDApKSk7fQpmdW5jdGlvbiBzZWFsU291cmNlKHNvdXJjZSl7CiAgY29uc3QgY2xlYW49c3Ry",
      "aXBTbmFwc2hvdChzb3VyY2UpO3ZhbGlkYXRlU291cmNlKGNsZWFuKTsKICBjb25zdCBlbmNvZGVkPWVuY29kZVNvdXJjZShjbGVhbik7CiAgY29uc3QgbGluZXM9ZW5jb2RlZC5tYXRjaCgvLnsxLDEwMjR9L2cpfHxbXTsKICByZXR1cm4gY2xlYW4ucmVwbGFjZShzbmFwc2hvdFBhdHRlcm4oKSwoX20sYSxiKT0+YSsnW1xuJytsaW5lcy5tYXAocz0+JyAgICAgICInK3MrJyIsJykuam9pbignXG4nKSsnXG4gICAgXS5qb2luKFwnXCcpJytiKTsKfQpmdW5jdGlvbiBub3JtYWxpemVTbmFwc2hvdChzb3VyY2UpewogIGNvbnN0IGNsZWFuPXN0cmlwU25hcHNob3Qoc291cmNlKTtpZighY2xlYW4uaW5jbHVkZXMoJ0ZZWklPTl9FTUJFRERFRF9VUERBVEVSX1YyJykpdGhyb3cgRXJyb3IoJ0NoeWLDrSBha3R1YWxpesOhdG9yIDIuMC4nKTsKICB2YWxpZGF0ZVNvdXJjZShjbGVhbik7cmV0dXJuIGNsZWFuOwp9CgoKICAgICAgY29uc3Qgc2V0dGluZ3M9ZWwoJ3NldHRpbmdzJyk7aWYoIXNldHRpbmdzfHxzZXR0aW5ncy5xdWVyeVNlbGVjdG9yKCcjZnl6aW9uLWVtYmVkZGVkLXVwZGF0ZXInKSlyZXR1cm47CiAgICAgIGNvbnN0IGRldGFpbHM9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnZGV0YWlscycpO2RldGFpbHMuaWQ9J2Z5emlvbi1lbWJlZGRlZC11cGRhdGVyJzsKICAgICAgY29uc3Qgc3VtbWFyeT1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdzdW1tYXJ5Jyk7c3VtbWFyeS50ZXh0Q29udGVudD0nQWt0dWFsaXrDoXRvciBKU09OIMK3IDIuMic7CiAgICAg",
      "IGNvbnN0IGludHJvPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3AnKTtpbnRyby5jbGFzc05hbWU9J211dGVkJztpbnRyby50ZXh0Q29udGVudD0nVnliZXJ0ZSBwb3V6ZSBkxa92xJtyeWhvZG7DvSBKU09OIGJhbMOtxI1lay4gWmRyb2ogc2tyaXB0dSBqZSBzb3XEjcOhc3TDrSBuYWluc3RhbG92YW7DqSB2ZXJ6ZS4gTmljIHNlIG5lb2Rlc8OtbMOhIG5hIGludGVybmV0Lic7CiAgICAgIGNvbnN0IHN0YXR1cz1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdwJyk7c3RhdHVzLmNsYXNzTmFtZT0nbXV0ZWQnO3N0YXR1cy5zZXRBdHRyaWJ1dGUoJ3JvbGUnLCdzdGF0dXMnKTtzdGF0dXMuc3R5bGUud2hpdGVTcGFjZT0ncHJlLXdyYXAnOwogICAgICBjb25zdCBsYWJlbD1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdsYWJlbCcpO2xhYmVsLnRleHRDb250ZW50PSdBa3R1YWxpemHEjW7DrSBiYWzDrcSNZWsgKC5qc29uKSc7CiAgICAgIGNvbnN0IHBhY2s9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnaW5wdXQnKTtwYWNrLnR5cGU9J2ZpbGUnO3BhY2suYWNjZXB0PScuanNvbixhcHBsaWNhdGlvbi9qc29uJztwYWNrLnNldEF0dHJpYnV0ZSgnYXJpYS1sYWJlbCcsJ0FrdHVhbGl6YcSNbsOtIGJhbMOtxI1laycpO2xhYmVsLmFwcGVuZChwYWNrKTsKICAgICAgY29uc3QgYnV0dG9uPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2J1dHRvbicpO2J1dHRvbi50eXBlPSdidXR0b24nO2J1dHRvbi50ZXh0Q29udGVudD0nVnl0dm/FmWl0IGFrdHVhbGl6b3ZhbsO9IHNrcmlw",
      "dCc7YnV0dG9uLnN0eWxlLmNzc1RleHQ9J3dpZHRoOjEwMCU7YmFja2dyb3VuZDojYTUyMzUyO2NvbG9yOndoaXRlO2JvcmRlcjowO2JvcmRlci1yYWRpdXM6N3B4O3BhZGRpbmc6MTBweDttYXJnaW46NnB4IDA7JzsKICAgICAgY29uc3QgYmFja3VwPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2J1dHRvbicpO2JhY2t1cC50eXBlPSdidXR0b24nO2JhY2t1cC50ZXh0Q29udGVudD0nU3TDoWhub3V0IHrDoWxvaHUgc291xI1hc27DqSB2ZXJ6ZSc7CiAgICAgIGNvbnN0IGFkdmFuY2VkPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2RldGFpbHMnKTtjb25zdCBhZHZUaXRsZT1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdzdW1tYXJ5Jyk7YWR2VGl0bGUudGV4dENvbnRlbnQ9J1Bva3JvxI1pbMOpOiBwb3XFvsOtdCBqaW7DvSBha3R1w6FsbsOtIHNrcmlwdCc7CiAgICAgIGNvbnN0IG1hbnVhbD1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdpbnB1dCcpO21hbnVhbC50eXBlPSdmaWxlJzttYW51YWwuYWNjZXB0PScuanMsLnR4dCc7bWFudWFsLnNldEF0dHJpYnV0ZSgnYXJpYS1sYWJlbCcsJ1ZvbGl0ZWxuw70gYWt0dcOhbG7DrSBza3JpcHQnKTthZHZhbmNlZC5hcHBlbmQoYWR2VGl0bGUsbWFudWFsKTsKICAgICAgY29uc3QgaGludD1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdwJyk7aGludC5jbGFzc05hbWU9J211dGVkJztoaW50LnRleHRDb250ZW50PSdQbyB2eXR2b8WZZW7DrSBuYWhyYcSPdGUgc291xI1hc27DvSBza3JpcHQgdiBUYW1wZXJtb25rZXkgYSBv",
      "Ym5vdnRlIEZ5emlvbi4gUG9rdWQganN0ZSB6ZHJvaiBydcSNbsSbIG3Em25pbGkgbWltbyBha3R1YWxpesOhdG9yLCBwb3XFvmlqdGUgUG9rcm/EjWlsw6kgYSB2eWJlcnRlIHNrdXRlxI1uw70gYWt0dcOhbG7DrSBzb3Vib3IsIGppbmFrIGJ5IHNlIHptxJtueSB6dHJhdGlseS4gSW5zdGFsYWNpIHBvdHZyenVqZXRlIHJ1xI1uxJsuJzsKICAgICAgbGV0IGxvY2FsPW51bGwsYnVzeT1mYWxzZTsKICAgICAgdHJ5e2xvY2FsPW5vcm1hbGl6ZVNuYXBzaG90KGRlY29kZVNvdXJjZShmelVwZGF0ZXJTbmFwc2hvdCkpO3N0YXR1cy50ZXh0Q29udGVudD0nWmRyb2ogcMWZaXByYXZlbiDCtyAnK3ZhbGlkYXRlU291cmNlKGxvY2FsKS52ZXJzaW9uKycgwrcgdnliZXJ0ZSBKU09OLic7fWNhdGNoKGUpe3N0YXR1cy50ZXh0Q29udGVudD0nWmRyb2ogbmVsemUgbmHEjcOtc3Q6ICcrZS5tZXNzYWdlKycgUG91xb5panRlIFBva3JvxI1pbMOpLic7fQogICAgICBjb25zdCBzeW5jPSgpPT57YnV0dG9uLmRpc2FibGVkPWJ1c3l8fCFwYWNrLmZpbGVzLmxlbmd0aHx8KCFsb2NhbCYmIW1hbnVhbC5maWxlcy5sZW5ndGgpO2JhY2t1cC5kaXNhYmxlZD1idXN5fHwhbG9jYWw7fTsKICAgICAgcGFjay5vbmNoYW5nZT1tYW51YWwub25jaGFuZ2U9c3luYzsKICAgICAgYmFja3VwLm9uY2xpY2s9KCk9Pnt0cnl7ZG93bmxvYWRTY3JpcHQoc2VhbFNvdXJjZShsb2NhbCksJ2Z5emlvbi1wbHVzLWJhY2t1cC51c2VyLmpzJyk7fWNhdGNoKGUpe3N0YXR1cy50ZXh0Q29udGVudD1l",
      "Lm1lc3NhZ2U7fX07CiAgICAgIGJ1dHRvbi5vbmNsaWNrPWFzeW5jKCk9PntpZihidXR0b24uZGlzYWJsZWQpcmV0dXJuO2J1c3k9dHJ1ZTtzeW5jKCk7dHJ5ewogICAgICAgIGNvbnN0IGY9cGFjay5maWxlc1swXTtpZihmLnNpemU+MjAwMDAwMCl0aHJvdyBFcnJvcignQmFsw63EjWVrIGplIHDFmcOtbGnFoSB2ZWxrw70uJyk7CiAgICAgICAgbGV0IHNvdXJjZT1sb2NhbDsKICAgICAgICBpZihtYW51YWwuZmlsZXMubGVuZ3RoKXtjb25zdCBmaWxlPW1hbnVhbC5maWxlc1swXTtpZihmaWxlLnNpemU+MTAwMDAwMDApdGhyb3cgRXJyb3IoJ1NvdWJvciBqZSBwxZnDrWxpxaEgdmVsa8O9LicpO3NvdXJjZT1ub3JtYWxpemVTbmFwc2hvdCgoYXdhaXQgZmlsZS50ZXh0KCkpLnJlcGxhY2UoL1xyXG4vZywnXG4nKSk7fQogICAgICAgIGNvbnN0IHBrZz1KU09OLnBhcnNlKGF3YWl0IGYudGV4dCgpKTsKICAgICAgICBpZighY29uZmlybSgnUG91xb7DrXQgYWt0dWFsaXphY2kg4oCeJytTdHJpbmcocGtnPy50aXRsZXx8J2JleiBuw6F6dnUnKSsn4oCcPyBQb3XFvsOtdmVqdGUgcG91emUgYmFsw63EjWt5LCBrdGVyw71tIGTFr3bEm8WZdWpldGUuJykpcmV0dXJuOwogICAgICAgIGNvbnN0IG91dD1hcHBseVBhY2thZ2Uoc291cmNlLHBrZyk7Y29uc3Qgc2VhbGVkPXNlYWxTb3VyY2Uob3V0LnJlc3VsdCk7c3ludGF4Q2hlY2soc2VhbGVkKTsKICAgICAgICBkb3dubG9hZFNjcmlwdChzZWFsZWQsJ2Z5emlvbi1wbHVzLScrb3V0LnZlcnNpb24rJy11cGRhdGVk",
      "LnVzZXIuanMnKTsKICAgICAgICBzdGF0dXMudGV4dENvbnRlbnQ9J1Z5dHZvxZllbm86ICcrb3V0LnRpdGxlKydcbicrb3V0LnN0YXR1cysnXG5OYWluc3RhbHVqdGUgdiBUYW1wZXJtb25rZXkuIEFrdGl2bsOtIHpkcm9qIHNlIHphdMOtbSBuZXptxJtuaWwuJzsKICAgICAgfWNhdGNoKGUpe3N0YXR1cy50ZXh0Q29udGVudD0nQWt0dWFsaXphY2UgemFzdGF2ZW5hOiAnK2UubWVzc2FnZTt9ZmluYWxseXtidXN5PWZhbHNlO3N5bmMoKTt9fTsKICAgICAgZGV0YWlscy5hcHBlbmQoc3VtbWFyeSxpbnRybyxsYWJlbCxidXR0b24sc3RhdHVzLGJhY2t1cCxhZHZhbmNlZCxoaW50KTtzZXR0aW5ncy5hcHBlbmQoZGV0YWlscyk7c3luYygpOwogICAgICAvLyBGWVpJT05fRFJJVkVfVVBEQVRFU19WMTogcmVhZC1vbmx5IGFjY2VzcyB0byB0aGUgc2VsZWN0ZWQgc3luYyBmb2xkZXIuCiAgICAgIGNvbnN0IGRyaXZlQm94PWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2RldGFpbHMnKTsKICAgICAgY29uc3QgZHJpdmVIZWFkaW5nPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3N1bW1hcnknKTtkcml2ZUhlYWRpbmcudGV4dENvbnRlbnQ9J0dvb2dsZSBEcml2ZSDCtyBha3R1YWxpemFjZSc7CiAgICAgIGNvbnN0IGRyaXZlSW5mbz1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdwJyk7ZHJpdmVJbmZvLmNsYXNzTmFtZT0nbXV0ZWQnO2RyaXZlSW5mby50ZXh0Q29udGVudD0nR29vZ2xlIERyaXZlIHBybyBwb8SNw610YcSNZTogdnliZXJ0ZSBwb3V6ZSBzbG/Fvmt1IEZ5",
      "emlvbisgYWt0dWFsaXphY2UuIFNvdWJvcnkgc2UgbmHEjcOtdGFqw60gbG9rw6FsbsSbLCBuaWMgc2UgbmVvZGVzw61sw6EuIE5lcG91xb7DrXZlanRlIHNsb8W+a3UgcyDDumRhamkgcGFjaWVudMWvLic7CiAgICAgIGNvbnN0IGRyaXZlU3RhdHVzPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3AnKTtkcml2ZVN0YXR1cy5jbGFzc05hbWU9J211dGVkJztkcml2ZVN0YXR1cy5zZXRBdHRyaWJ1dGUoJ3JvbGUnLCdzdGF0dXMnKTtkcml2ZVN0YXR1cy5zdHlsZS53aGl0ZVNwYWNlPSdwcmUtd3JhcCc7CiAgICAgIGNvbnN0IGRyaXZlQnV0dG9uPXRleHQ9Pntjb25zdCBiPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2J1dHRvbicpO2IudHlwZT0nYnV0dG9uJztiLnRleHRDb250ZW50PXRleHQ7Yi5zdHlsZS5tYXJnaW49JzRweCAwJztyZXR1cm4gYjt9OwogICAgICBjb25zdCBjb25uZWN0RHJpdmU9ZHJpdmVCdXR0b24oJ1DFmWlwb2ppdCBzbG/Fvmt1IEdvb2dsZSBEcml2ZScpOwogICAgICBjb25zdCByZWZyZXNoRHJpdmU9ZHJpdmVCdXR0b24oJ1prb250cm9sb3ZhdCBha3R1YWxpemFjZScpOwogICAgICBjb25zdCBkaXNjb25uZWN0RHJpdmU9ZHJpdmVCdXR0b24oJ09kcG9qaXQgc2xvxb5rdScpOwogICAgICBjb25zdCBkcml2ZVNlbGVjdD1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdzZWxlY3QnKTtkcml2ZVNlbGVjdC5zZXRBdHRyaWJ1dGUoJ2FyaWEtbGFiZWwnLCdEb3N0dXBuw6EgYWt0dWFsaXphY2UnKTtkcml2ZVNlbGVjdC5oaWRkZW49dHJ1ZTsK",
      "ICAgICAgY29uc3QgYXBwbHlEcml2ZT1kcml2ZUJ1dHRvbignUMWZaXByYXZpdCB2eWJyYW5vdSBha3R1YWxpemFjaScpO2FwcGx5RHJpdmUuaGlkZGVuPXRydWU7CiAgICAgIGNvbnN0IGNvcHlEcml2ZT1kcml2ZUJ1dHRvbignS29ww61yb3ZhdCBha3R1YWxpem92YW7DvSBza3JpcHQnKTtjb3B5RHJpdmUuaGlkZGVuPXRydWU7CiAgICAgIGNvbnN0IHNhdmVEcml2ZT1kcml2ZUJ1dHRvbignVWxvxb5pdCBha3R1YWxpem92YW7DvSBza3JpcHQnKTtzYXZlRHJpdmUuaGlkZGVuPXRydWU7CiAgICAgIGNvbnN0IG91dHB1dERyaXZlPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3RleHRhcmVhJyk7b3V0cHV0RHJpdmUucmVhZE9ubHk9dHJ1ZTtvdXRwdXREcml2ZS5oaWRkZW49dHJ1ZTtvdXRwdXREcml2ZS5yb3dzPTU7b3V0cHV0RHJpdmUuc2V0QXR0cmlidXRlKCdhcmlhLWxhYmVsJywnQWt0dWFsaXpvdmFuw70ga8OzZCBwcm8gcnXEjW7DrSBrb3DDrXJvdsOhbsOtJyk7CiAgICAgIGNvbnN0IGxpbmtEcml2ZT1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdhJyk7bGlua0RyaXZlLmhyZWY9J2h0dHBzOi8vZHJpdmUuZ29vZ2xlLmNvbS9kcml2ZS9teS1kcml2ZSc7bGlua0RyaXZlLnRhcmdldD0nX2JsYW5rJztsaW5rRHJpdmUucmVsPSdub29wZW5lciBub3JlZmVycmVyJztsaW5rRHJpdmUudGV4dENvbnRlbnQ9J090ZXbFmcOtdCBHb29nbGUgRHJpdmUnOwogICAgICBkcml2ZUJveC5hcHBlbmQoZHJpdmVIZWFkaW5nLGRyaXZlSW5mbyxsaW5rRHJpdmUsY29u",
      "bmVjdERyaXZlLHJlZnJlc2hEcml2ZSxkaXNjb25uZWN0RHJpdmUsZHJpdmVTdGF0dXMsZHJpdmVTZWxlY3QsYXBwbHlEcml2ZSxjb3B5RHJpdmUsc2F2ZURyaXZlLG91dHB1dERyaXZlKTsKICAgICAgZGV0YWlscy5pbnNlcnRCZWZvcmUoZHJpdmVCb3gsbGFiZWwpOwogICAgICBsZXQgZHJpdmVIYW5kbGU9bnVsbCxkcml2ZUJ1c3k9ZmFsc2UsZHJpdmVDYW5kaWRhdGVzPVtdLGRyaXZlT3V0cHV0PScnOwogICAgICBjb25zdCBkcml2ZVN1cHBvcnRlZD10eXBlb2Ygd2luZG93LnNob3dEaXJlY3RvcnlQaWNrZXI9PT0nZnVuY3Rpb24nJiZ0eXBlb2YgaW5kZXhlZERCIT09J3VuZGVmaW5lZCc7CiAgICAgIGZ1bmN0aW9uIGRyaXZlRGIoYWN0aW9uLHZhbHVlKXtyZXR1cm4gbmV3IFByb21pc2UoKHJlc29sdmUscmVqZWN0KT0+ewogICAgICAgIGNvbnN0IHJlcT1pbmRleGVkREIub3BlbignZnl6aW9uLXBsdXMtdXBkYXRlci1kcml2ZS12MScsMSk7CiAgICAgICAgcmVxLm9udXBncmFkZW5lZWRlZD0oKT0+cmVxLnJlc3VsdC5jcmVhdGVPYmplY3RTdG9yZSgnZm9sZGVycycpOwogICAgICAgIHJlcS5vbmVycm9yPSgpPT5yZWplY3QocmVxLmVycm9yKTtyZXEub25ibG9ja2VkPSgpPT5yZWplY3QoRXJyb3IoJ8OabG/FvmnFoXTEmyBwcm9obMOtxb5lxI1lIGplIGJsb2tvdsOhbm8uJykpOwogICAgICAgIHJlcS5vbnN1Y2Nlc3M9KCk9Pntjb25zdCBkYj1yZXEucmVzdWx0O2xldCB0eCxyOwogICAgICAgICAgdHJ5e3R4PWRiLnRyYW5zYWN0aW9uKCdmb2xk",
      "ZXJzJyxhY3Rpb249PT0nZ2V0Jz8ncmVhZG9ubHknOidyZWFkd3JpdGUnKTtjb25zdCBzdG9yZT10eC5vYmplY3RTdG9yZSgnZm9sZGVycycpO3I9YWN0aW9uPT09J2dldCc/c3RvcmUuZ2V0KCd1cGRhdGVzJyk6YWN0aW9uPT09J3B1dCc/c3RvcmUucHV0KHZhbHVlLCd1cGRhdGVzJyk6c3RvcmUuZGVsZXRlKCd1cGRhdGVzJyk7fQogICAgICAgICAgY2F0Y2goZSl7ZGIuY2xvc2UoKTtyZWplY3QoZSk7cmV0dXJuO30KICAgICAgICAgIHR4Lm9uY29tcGxldGU9KCk9PntkYi5jbG9zZSgpO3Jlc29sdmUoci5yZXN1bHQpO307dHgub25hYm9ydD10eC5vbmVycm9yPSgpPT57ZGIuY2xvc2UoKTtyZWplY3QodHguZXJyb3J8fEVycm9yKCfDmmxvxb5pxaF0xJsgbmVuw60gZG9zdHVwbsOpLicpKTt9OwogICAgICAgIH07CiAgICAgIH0pO30KICAgICAgZnVuY3Rpb24gZHJpdmVSZXNldCgpe2RyaXZlQ2FuZGlkYXRlcz1bXTtkcml2ZVNlbGVjdC5yZXBsYWNlQ2hpbGRyZW4oKTtkcml2ZVNlbGVjdC5oaWRkZW49dHJ1ZTthcHBseURyaXZlLmhpZGRlbj10cnVlO2RyaXZlT3V0cHV0PScnO291dHB1dERyaXZlLnZhbHVlPScnO291dHB1dERyaXZlLmhpZGRlbj10cnVlO2NvcHlEcml2ZS5oaWRkZW49dHJ1ZTtzYXZlRHJpdmUuaGlkZGVuPXRydWU7fQogICAgICBmdW5jdGlvbiBkcml2ZVN5bmMoKXtjb25uZWN0RHJpdmUuZGlzYWJsZWQ9IWRyaXZlU3VwcG9ydGVkfHxkcml2ZUJ1c3k7cmVmcmVzaERyaXZlLmRpc2FibGVkPSFkcml2ZUhhbmRsZXx8ZHJpdmVCdXN5",
      "fHwhbG9jYWw7ZGlzY29ubmVjdERyaXZlLmRpc2FibGVkPSFkcml2ZUhhbmRsZXx8ZHJpdmVCdXN5O2FwcGx5RHJpdmUuZGlzYWJsZWQ9ZHJpdmVCdXN5fHwhZHJpdmVDYW5kaWRhdGVzLmxlbmd0aDtkcml2ZVNlbGVjdC5kaXNhYmxlZD1kcml2ZUJ1c3k7Y29weURyaXZlLmRpc2FibGVkPWRyaXZlQnVzeXx8IWRyaXZlT3V0cHV0O3NhdmVEcml2ZS5kaXNhYmxlZD1kcml2ZUJ1c3l8fCFkcml2ZU91dHB1dDt9CiAgICAgIGFzeW5jIGZ1bmN0aW9uIHNjYW5Ecml2ZSgpewogICAgICAgIGlmKCFkcml2ZUhhbmRsZXx8IWxvY2FsKXRocm93IEVycm9yKCdDaHliw60gc2xvxb5rYSBuZWJvIHpkcm9qb3bDvSBrw7NkLicpOwogICAgICAgIGlmKGF3YWl0IGRyaXZlSGFuZGxlLnF1ZXJ5UGVybWlzc2lvbih7bW9kZToncmVhZCd9KSE9PSdncmFudGVkJyl0aHJvdyBFcnJvcignUG92b2x0ZSDEjXRlbsOtIHNsb8W+a3kgdGxhxI3DrXRrZW0gWmtvbnRyb2xvdmF0IGFrdHVhbGl6YWNlLicpOwogICAgICAgIGRyaXZlUmVzZXQoKTtsZXQgc2Nhbm5lZD0wLHVzZWQ9MCxvdGhlcj0wO2NvbnN0IGNhbmRpZGF0ZXM9W107CiAgICAgICAgZm9yIGF3YWl0KGNvbnN0IGVudHJ5IG9mIGRyaXZlSGFuZGxlLnZhbHVlcygpKXsKICAgICAgICAgIGlmKCsrc2Nhbm5lZD4yMDApdGhyb3cgRXJyb3IoJ1Nsb8W+a2Egb2JzYWh1amUgcMWZw61sacWhIG1ub2hvIHBvbG/FvmVrLiBWeWJlcnRlIHNhbW9zdGF0bm91IHNsb8W+a3UgYWt0dWFsaXphY8OtLicpOwogICAgICAgICAgaWYo",
      "ZW50cnkua2luZCE9PSdmaWxlJ3x8IS9eZnl6aW9uLXBsdXMtW2EtejAtOS5fLV0rXC5qc29uJC9pLnRlc3QoZW50cnkubmFtZSkpY29udGludWU7CiAgICAgICAgICB0cnl7CiAgICAgICAgICAgIGNvbnN0IGY9YXdhaXQgZW50cnkuZ2V0RmlsZSgpO2lmKGYuc2l6ZT4yMDAwMDAwKXRocm93IEVycm9yKCdQxZnDrWxpxaEgdmVsa8O9IGJhbMOtxI1lay4nKTsKICAgICAgICAgICAgY29uc3QgcGtnPUpTT04ucGFyc2UoYXdhaXQgZi50ZXh0KCkpOwogICAgICAgICAgICBpZihwa2cuZm9ybWF0IT09J2Z5emlvbi1wbHVzLXBhdGNoLXYxJ3x8IS9eRllaSU9OX1tBLVowLTlfXXs1LDEwMH0kLy50ZXN0KHBrZy5tYXJrZXIpKXRocm93IEVycm9yKCdOZXBsYXRuw70gYmFsw63EjWVrLicpOwogICAgICAgICAgICBpZihsb2NhbC5pbmNsdWRlcyhwa2cubWFya2VyKSl7dXNlZCsrO2NvbnRpbnVlO30KICAgICAgICAgICAgYXBwbHlQYWNrYWdlKGxvY2FsLHBrZyk7IC8vIHZhbGlkYXRlIGFnYWluc3QgdGhlIGN1cnJlbnQgc25hcHNob3Q7IG5ldmVyIGV4ZWN1dGUuCiAgICAgICAgICAgIGNhbmRpZGF0ZXMucHVzaCh7bmFtZTpmLm5hbWUscGtnLG1vZGlmaWVkOmYubGFzdE1vZGlmaWVkfSk7CiAgICAgICAgICB9Y2F0Y2goXyl7b3RoZXIrKzt9CiAgICAgICAgfQogICAgICAgIGNhbmRpZGF0ZXMuc29ydCgoYSxiKT0+YS5tb2RpZmllZC1iLm1vZGlmaWVkfHxhLm5hbWUubG9jYWxlQ29tcGFyZShiLm5hbWUsJ2NzJykpO2RyaXZlQ2FuZGlkYXRlcz1jYW5kaWRh",
      "dGVzOwogICAgICAgIGZvcihjb25zdCBbaW5kZXgsY10gb2YgY2FuZGlkYXRlcy5lbnRyaWVzKCkpe2NvbnN0IG89ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnb3B0aW9uJyk7by52YWx1ZT1TdHJpbmcoaW5kZXgpO28udGV4dENvbnRlbnQ9Yy5wa2cudGl0bGU7ZHJpdmVTZWxlY3QuYXBwZW5kKG8pO30KICAgICAgICBkcml2ZVNlbGVjdC5oaWRkZW49YXBwbHlEcml2ZS5oaWRkZW49IWNhbmRpZGF0ZXMubGVuZ3RoOwogICAgICAgIGRyaXZlU3RhdHVzLnRleHRDb250ZW50PSdTbG/FvmthOiAnK2RyaXZlSGFuZGxlLm5hbWUrJ1xuJysoY2FuZGlkYXRlcy5sZW5ndGg/J1BvdcW+aXRlbG7DvWNoIGFrdHVhbGl6YWPDrTogJytjYW5kaWRhdGVzLmxlbmd0aDonxb3DoWRuw6EgcG91xb5pdGVsbsOhIGFrdHVhbGl6YWNlLicpKycgwrcgSmnFviBpbnN0YWxvdsOhbm86ICcrdXNlZCsnIMK3IE5la29tcGF0aWJpbG7DrS9uZXBsYXRuw6k6ICcrb3RoZXIrJy4nOwogICAgICB9CiAgICAgIGNvbm5lY3REcml2ZS5vbmNsaWNrPWFzeW5jKCk9PntpZihkcml2ZUJ1c3kpcmV0dXJuO2RyaXZlQnVzeT10cnVlO2RyaXZlU3luYygpO3RyeXsKICAgICAgICBjb25zdCBoPWF3YWl0IHdpbmRvdy5zaG93RGlyZWN0b3J5UGlja2VyKHtpZDonZnl6aW9uLXVwZGF0ZXMnLG1vZGU6J3JlYWQnfSk7CiAgICAgICAgaWYoaC5uYW1lIT09J0Z5emlvbisgYWt0dWFsaXphY2UnKXRocm93IEVycm9yKCdWeWJlcnRlIHDFmWVzbsSbIHNsb8W+a3UgRnl6aW9uKyBha3R1YWxpemFjZSwg",
      "bmlrb2xpdiBjZWzDvSBkaXNrLicpOwogICAgICAgIGRyaXZlSGFuZGxlPWg7YXdhaXQgZHJpdmVEYigncHV0JyxoKTthd2FpdCBzY2FuRHJpdmUoKTsKICAgICAgfWNhdGNoKGUpe2lmKGUubmFtZSE9PSdBYm9ydEVycm9yJylkcml2ZVN0YXR1cy50ZXh0Q29udGVudD0nUMWZaXBvamVuw606ICcrZS5tZXNzYWdlO31maW5hbGx5e2RyaXZlQnVzeT1mYWxzZTtkcml2ZVN5bmMoKTt9fTsKICAgICAgcmVmcmVzaERyaXZlLm9uY2xpY2s9YXN5bmMoKT0+e2lmKGRyaXZlQnVzeXx8IWRyaXZlSGFuZGxlKXJldHVybjtkcml2ZUJ1c3k9dHJ1ZTtkcml2ZVN5bmMoKTt0cnl7CiAgICAgICAgLy8gUmVxdWVzdCBkaXJlY3RseSBmcm9tIHRoZSB1c2VyIGdlc3R1cmUsIGJlZm9yZSBhbnkgYXN5bmNocm9ub3VzIHN0b3JhZ2UgYWNjZXNzLgogICAgICAgIGlmKGF3YWl0IGRyaXZlSGFuZGxlLnJlcXVlc3RQZXJtaXNzaW9uKHttb2RlOidyZWFkJ30pIT09J2dyYW50ZWQnKXRocm93IEVycm9yKCfEjHRlbsOtIHNsb8W+a3kgbmVieWxvIHBvdm9sZW5vLicpOwogICAgICAgIGF3YWl0IHNjYW5Ecml2ZSgpOwogICAgICB9Y2F0Y2goZSl7ZHJpdmVSZXNldCgpO2RyaXZlU3RhdHVzLnRleHRDb250ZW50PSdLb250cm9sYSB6YXN0YXZlbmE6ICcrZS5tZXNzYWdlO31maW5hbGx5e2RyaXZlQnVzeT1mYWxzZTtkcml2ZVN5bmMoKTt9fTsKICAgICAgZGlzY29ubmVjdERyaXZlLm9uY2xpY2s9YXN5bmMoKT0+e2lmKGRyaXZlQnVzeSlyZXR1cm47ZHJpdmVCdXN5PXRydWU7ZHJp",
      "dmVTeW5jKCk7dHJ5e2F3YWl0IGRyaXZlRGIoJ2RlbGV0ZScpO2RyaXZlSGFuZGxlPW51bGw7ZHJpdmVSZXNldCgpO2RyaXZlU3RhdHVzLnRleHRDb250ZW50PSdTbG/FvmthIG9kcG9qZW5hLiBQcm8gw7pwbG7DqSBvZGVicsOhbsOtIG9wcsOhdm7Em27DrSBwb3XFvmlqdGUgbmFzdGF2ZW7DrSB3ZWJ1IHYgcHJvaGzDrcW+ZcSNaS4nO31jYXRjaChlKXtkcml2ZVN0YXR1cy50ZXh0Q29udGVudD1lLm1lc3NhZ2U7fWZpbmFsbHl7ZHJpdmVCdXN5PWZhbHNlO2RyaXZlU3luYygpO319OwogICAgICBhcHBseURyaXZlLm9uY2xpY2s9KCk9PntpZihkcml2ZUJ1c3l8fCFsb2NhbClyZXR1cm47Y29uc3QgYz1kcml2ZUNhbmRpZGF0ZXNbTnVtYmVyKGRyaXZlU2VsZWN0LnZhbHVlKV07aWYoIWMpcmV0dXJuOwogICAgICAgIHRyeXtpZighY29uZmlybSgnUG91xb7DrXQgZMWvdsSbcnlob2Rub3UgYWt0dWFsaXphY2kg4oCeJytjLnBrZy50aXRsZSsn4oCcIHplIHNsb8W+a3kgR29vZ2xlIERyaXZlPycpKXJldHVybjsKICAgICAgICAgIGNvbnN0IG91dD1hcHBseVBhY2thZ2UobG9jYWwsYy5wa2cpO2NvbnN0IHNlYWxlZD1zZWFsU291cmNlKG91dC5yZXN1bHQpO3N5bnRheENoZWNrKHNlYWxlZCk7ZHJpdmVPdXRwdXQ9c2VhbGVkOwogICAgICAgICAgY29weURyaXZlLmhpZGRlbj1zYXZlRHJpdmUuaGlkZGVuPW91dHB1dERyaXZlLmhpZGRlbj1mYWxzZTtvdXRwdXREcml2ZS52YWx1ZT1zZWFsZWQ7CiAgICAgICAgICBkcml2ZVN0YXR1cy50ZXh0Q29udGVudD0n",
      "UMWZaXByYXZlbm86ICcrb3V0LnRpdGxlKydcbicrb3V0LnN0YXR1cysnXG5aa29ww61ydWp0ZSBkbyBzdMOhdmFqw61jw61obyBza3JpcHR1IFRhbXBlcm1vbmtleSBhIHVsb8W+dGUuIEFrdGl2bsOtIHZlcnplIHNlIHphdMOtbSBuZXptxJtuaWxhLic7CiAgICAgICAgfWNhdGNoKGUpe2RyaXZlT3V0cHV0PScnO291dHB1dERyaXZlLnZhbHVlPScnO2NvcHlEcml2ZS5oaWRkZW49c2F2ZURyaXZlLmhpZGRlbj1vdXRwdXREcml2ZS5oaWRkZW49dHJ1ZTtkcml2ZVN0YXR1cy50ZXh0Q29udGVudD0nQWt0dWFsaXphY2UgemFzdGF2ZW5hOiAnK2UubWVzc2FnZTt9ZmluYWxseXtkcml2ZVN5bmMoKTt9CiAgICAgIH07CiAgICAgIGNvcHlEcml2ZS5vbmNsaWNrPWFzeW5jKCk9PntpZighZHJpdmVPdXRwdXQpcmV0dXJuO291dHB1dERyaXZlLmZvY3VzKCk7b3V0cHV0RHJpdmUuc2VsZWN0KCk7dHJ5e2F3YWl0IG5hdmlnYXRvci5jbGlwYm9hcmQud3JpdGVUZXh0KGRyaXZlT3V0cHV0KTtkcml2ZVN0YXR1cy50ZXh0Q29udGVudD0nS8OzZCB6a29ww61yb3bDoW4uIFYgVGFtcGVybW9ua2V5IG5haHJhxI90ZSBjZWzDvSBzdMOhdmFqw61jw60gc2tyaXB0IChDdHJsK0EsIEN0cmwrViwgQ3RybCtTKS4nO31jYXRjaChfKXtkcml2ZVN0YXR1cy50ZXh0Q29udGVudD0nS8OzZCBvem5hxI1lbi4gU3Rpc2tuxJt0ZSBDdHJsK0MgYSB2bG/FvnRlIGplaiBkbyBUYW1wZXJtb25rZXkuJzt9fTsKICAgICAgc2F2ZURyaXZlLm9uY2xpY2s9KCk9PntpZihkcml2ZU91dHB1",
      "dClkb3dubG9hZFNjcmlwdChkcml2ZU91dHB1dCwnZnl6aW9uLXBsdXMtZHJpdmUtdXBkYXRlZC51c2VyLmpzJyk7fTsKICAgICAgaWYoIWRyaXZlU3VwcG9ydGVkKWRyaXZlU3RhdHVzLnRleHRDb250ZW50PSdQb3XFvmlqdGUgZGVza3RvcG92w70gQ2hyb21lIG5lYm8gRWRnZSBzIHBvZHBvcm91IHbDvWLEm3J1IHNsb8W+a3kuJzsKICAgICAgZWxzZXtkcml2ZUJ1c3k9dHJ1ZTtkcml2ZURiKCdnZXQnKS50aGVuKGFzeW5jIGg9PntpZihoPy5raW5kPT09J2RpcmVjdG9yeScmJmgubmFtZT09PSdGeXppb24rIGFrdHVhbGl6YWNlJyl7ZHJpdmVIYW5kbGU9aDtkcml2ZVN0YXR1cy50ZXh0Q29udGVudD0nUMWZaXBvamVubzogJytoLm5hbWUrJyDCtyBrbGlrbsSbdGUgbmEgWmtvbnRyb2xvdmF0IGFrdHVhbGl6YWNlLic7fWVsc2UgZHJpdmVTdGF0dXMudGV4dENvbnRlbnQ9J1DFmWlwb2p0ZSBzbG/Fvmt1IEdvb2dsZSBEcml2ZS4nO30pLmNhdGNoKGU9Pntkcml2ZVN0YXR1cy50ZXh0Q29udGVudD0nw5psb8W+acWhdMSbIG5lZG9zdHVwbsOpOiAnK2UubWVzc2FnZTt9KS5maW5hbGx5KCgpPT57ZHJpdmVCdXN5PWZhbHNlO2RyaXZlU3luYygpO30pO30KICAgICAgZHJpdmVTeW5jKCk7CgogICAgfSkoKTsKCiAgICBlbCgnc2VhcmNoJykub25jbGljayA9IGFzeW5jICgpID0+IHsKICAgICAgY2xlYXIoKTsgcmVuZGVyKCk7CiAgICAgIGlmIChlbCgnc2VhcmNoJykuZGlzYWJsZWQpIHJldHVybjsKICAgICAgY29uc3QgY2hhbmdlcyA9IHN0YXRlLmNoYW5n",
      "ZXM7CiAgICAgIHJlc3VsdENoYW5nZXMgPSBjaGFuZ2VzOwogICAgICBjb250cm9sbGVyID0gbmV3IEFib3J0Q29udHJvbGxlcigpOwogICAgICBjb25zdCBzaWduYWwgPSBjb250cm9sbGVyLnNpZ25hbDsKICAgICAgY29uc3QgdGltZW91dCA9IHNldFRpbWVvdXQoKCkgPT4gY29udHJvbGxlci5hYm9ydCgpLCBUSU1FT1VUUy5zZWFyY2gpOwogICAgICBjb25zdCBjaGVjayA9ICgpID0+IHsKICAgICAgICBpZiAoc2lnbmFsLmFib3J0ZWQgfHwgY2hhbmdlcyAhPT0gc3RhdGUuY2hhbmdlcykgdGhyb3cgRXJyb3IoJ0hsZWTDoW7DrSBieWxvIHpydcWhZW5vIG5lYm8gYnlsYSB1cHJhdmVuYSBkYXRhIGthbGVuZMOhxZllLiBTcHVzxaV0ZSBobyB6bm92dS4nKTsKICAgICAgfTsKICAgICAgY29uc3Qgc2VsZWN0ZWQgPSBlbCgndGhlcmFwaXN0JykudmFsdWUsIGRhdGUgPSBlbCgnZnJvbScpLnZhbHVlLCBkYXlzID0gTnVtYmVyKGVsKCdkYXlzJykudmFsdWUpLCBkdXJhdGlvbiA9IE51bWJlcihlbCgnZHVyYXRpb24nKS52YWx1ZSk7CiAgICAgIGNvbnN0IHNlcmllc0VuYWJsZWQ9cHJlZmVyZW5jZXMuc2VyaWVzTW9kdWxlLHNlcmllc0NvdW50PU51bWJlcihlbCgnc2VyaWVzLWNvdW50JykudmFsdWUpLHNlcmllc1NpbmdsZT1lbCgnc2VyaWVzLXNpbmdsZScpLmNoZWNrZWQ7CiAgICAgIGxldCBmaXJzdEJlZm9yZTsKICAgICAgY29uc3QgdHJhbnNwb3J0ID0geyBoZWFkZXJzOiBuZXcgSGVhZGVycyhzdGF0ZS50cmFuc3BvcnQuaGVhZGVycyksIGNyZWRl",
      "bnRpYWxzOiBzdGF0ZS50cmFuc3BvcnQuY3JlZGVudGlhbHMgfTsKICAgICAgbGV0IHBhdGllbnRQcmVmZXJlbmNlczsKICAgICAgdHJ5IHsKICAgICAgICBmaXJzdEJlZm9yZT12b3VjaGVyRmlyc3RCZWZvcmUoZWwoJ2ZpcnN0LXdpdGhpbjQwJykuY2hlY2tlZCxlbCgndm91Y2hlci1pc3N1ZWQnKS52YWx1ZSk7CiAgICAgICAgcGF0aWVudFByZWZlcmVuY2VzPXJlYWRQYXRpZW50UHJlZmVyZW5jZXMoKTsKICAgICAgICByYW5nZUNodW5rcyhkYXRlLCBkYXlzKTsKICAgICAgICBpZiAoIVsxNSwgMzAsIDQ1LCA2MF0uaW5jbHVkZXMoZHVyYXRpb24pKSB0aHJvdyBFcnJvcignVnliZXJ0ZSBkw6lsa3UgMTUsIDMwLCA0NSBtaW51dCBuZWJvIDEgaG9kaW51LicpOwogICAgICAgIGlmKHNlcmllc0VuYWJsZWQmJighTnVtYmVyLmlzSW50ZWdlcihzZXJpZXNDb3VudCl8fHNlcmllc0NvdW50PDF8fHNlcmllc0NvdW50PjMwKSl0aHJvdyBFcnJvcignUG/EjWV0IHRlcm3DrW7FryBtdXPDrSBiw710IDHigJMzMC4nKTsKICAgICAgICBzZWFyY2hpbmcgPSB0cnVlOyBwcm9ncmVzc1RleHQgPSAnTmHEjcOtdMOhbSBha3R1w6FsbsOtIHByYWNvdm7DrSByb3p2cmjigKYnOyByZW5kZXIoKTsKICAgICAgICBjb25zdCByZXNvdXJjZXMgPSBhcnJheU9mKGF3YWl0IHJlYWRBcGkoJ2h0dHBzOi8vYXBpLmZ5emlvbi5jei92MS9jYWxlbmRhci11c2Vycy9yZXNvdXJjZXMvJywgdHJhbnNwb3J0LCBzaWduYWwpKTsKICAgICAgICBjaGVjaygpOwogICAgICAgIGNvbnN0",
      "IG1hdGNoZXMgPSByZXNvdXJjZXMuZmlsdGVyKHIgPT4gIXBlcm1hbmVudGx5SGlkZGVuLmhhcyhyLmlkKSAmJiAoc2VsZWN0ZWQgPT09ICdfX2FsbF9fJyA/ICFleGNsdWRlZC5oYXMoci5pZCkgJiYgY2hlY2tib3hlcy5oYXMoci5pZCkgOiByLmlkID09PSBzZWxlY3RlZCkpOwogICAgICAgIGlmICghbWF0Y2hlcy5sZW5ndGggfHwgc2VsZWN0ZWQgIT09ICdfX2FsbF9fJyAmJiBtYXRjaGVzLmxlbmd0aCAhPT0gMSkgdGhyb3cgRXJyb3IoJ1ByYWNvdm7DrSByb3p2cmggdnlicmFuw71jaCB0ZXJhcGV1dMWvIHNlIG5lcG9kYcWZaWxvIG92xJvFmWl0LicpOwogICAgICAgIGNvbnN0IGlkcyA9IG1hdGNoZXMubWFwKHIgPT4gci5pZCk7CiAgICAgICAgaWYgKGlkcy5zb21lKGlkID0+IHR5cGVvZiBpZCAhPT0gJ3N0cmluZycgfHwgIWlkKSB8fCBuZXcgU2V0KGlkcykuc2l6ZSAhPT0gaWRzLmxlbmd0aCkgdGhyb3cgRXJyb3IoJ05lcGxhdG7DvSBzZXpuYW0gdGVyYXBldXTFry4nKTsKICAgICAgICBjb25zdCBiYXRjaCA9IGF3YWl0IGxvYWRSYW5nZSh7IGRhdGUsIGRheXMsIHJlc291cmNlSWQ6IGlkcywgY2hlY2ssCiAgICAgICAgICBwcm9ncmVzczogKGRvbmUsIHRvdGFsKSA9PiB7IHByb2dyZXNzVGV4dCA9IGBOYcSNw610w6FtIG9iZG9iw606ICR7ZG9uZX0vJHt0b3RhbH0gxI3DoXN0w63igKZgOyByZW5kZXIoKTsgfSwKICAgICAgICAgIGdldEV2ZW50czogKGNodW5rLCB1c2VySWRzKSA9PiB7CiAgICAgICAgICAgIGNvbnN0IHVybCA9IG5ldyBV",
      "UkwoJ2h0dHBzOi8vYXBpLmZ5emlvbi5jei92MS9jYWxlbmRhci11c2Vycy9ldmVudHMvJyk7CiAgICAgICAgICAgIHVybC5zZWFyY2hQYXJhbXMuc2V0KCdzdGFydCcsIG5ldyBEYXRlKGNodW5rLmZyb20pLnRvSVNPU3RyaW5nKCkpOwogICAgICAgICAgICB1cmwuc2VhcmNoUGFyYW1zLnNldCgnZW5kJywgbmV3IERhdGUoY2h1bmsudG8pLnRvSVNPU3RyaW5nKCkpOwogICAgICAgICAgICBmb3IgKGNvbnN0IGlkIG9mIHVzZXJJZHMpIHVybC5zZWFyY2hQYXJhbXMuYXBwZW5kKCd1c2VyX2lkcycsIGlkKTsKICAgICAgICAgICAgcmV0dXJuIHJlYWRBcGkodXJsLCB0cmFuc3BvcnQsIHNpZ25hbCk7CiAgICAgICAgICB9CiAgICAgICAgfSk7CiAgICAgICAgY2hlY2soKTsKICAgICAgICBpZiAoRGF0ZS5ub3coKSAtIGJhdGNoLmxvYWRlZCA+PSBNQVhfQUdFKSB0aHJvdyBFcnJvcignTmHEjcOtdMOhbsOtIHRydmFsbyBwxZnDrWxpxaEgZGxvdWhvLiBaa3VzdGUgaGxlZMOhbsOtIHpub3Z1LicpOwogICAgICAgIGNvbnN0IHJlc3VsdCA9IGZpbmRBbGxTbG90cyh7IHJlc291cmNlczogbWF0Y2hlcywgZXZlbnRzOiBiYXRjaC5ldmVudHMsIGZyb206IGJhdGNoLmZyb20sIHRvOiBiYXRjaC50bywgZHVyYXRpb24sIHBhdGllbnRQcmVmZXJlbmNlcywgaW5jbHVkZU92ZXJ0aW1lOnByZWZlcmVuY2VzLmluY2x1ZGVPdmVydGltZSxibG9ja2luZzpwcmVmZXJlbmNlcywgbGltaXQ6IHNlcmllc0VuYWJsZWQ/TWF0aC5tYXgoMjAwMDAsMjAwMDAqbWF0Y2hlcy5s",
      "ZW5ndGgpOjEwMDAwIH0pOwogICAgICAgIGlmKCFzZXJpZXNFbmFibGVkKXJlc3VsdC5zbG90cz1yZXN1bHQuc2xvdHMuZmlsdGVyKHNsb3Q9PnNsb3Quc3RhcnQ8Zmlyc3RCZWZvcmUpOwogICAgICAgIHJlc3VsdExvYWRlZCA9IGJhdGNoLmxvYWRlZDsKICAgICAgICBjb25zdCBkYXRlRm10ID0gbmV3IEludGwuRGF0ZVRpbWVGb3JtYXQoJ2NzLUNaJywgeyB0aW1lWm9uZTogWk9ORSwgd2Vla2RheTogJ3Nob3J0JywgZGF5OiAnbnVtZXJpYycsIG1vbnRoOiAnbnVtZXJpYycgfSk7CiAgICAgICAgY29uc3QgdGltZUZtdCA9IG5ldyBJbnRsLkRhdGVUaW1lRm9ybWF0KCdjcy1DWicsIHsgdGltZVpvbmU6IFpPTkUsIGhvdXI6ICcyLWRpZ2l0JywgbWludXRlOiAnMi1kaWdpdCcgfSk7CiAgICAgICAgY29uc3QgcGxhblJldmlzaW9ucz1uZXcgV2Vha01hcCgpLHBsYW5TdGF0dXNlcz1uZXcgV2Vha01hcCgpOwogICAgICAgIGNvbnN0IHJldmlzaW9uT2Y9cGxhbj0+cGxhbj9wbGFuUmV2aXNpb25zLmdldChwbGFuKXx8MDowOwogICAgICAgIGNvbnN0IHRvdWNoUGxhbj1wbGFuPT5wbGFuUmV2aXNpb25zLnNldChwbGFuLHJldmlzaW9uT2YocGxhbikrMSk7CiAgICAgICAgYXN5bmMgZnVuY3Rpb24gZnJlc2hBbHRlcm5hdGl2ZXMoY3VycmVudCxwbGFuLHBsYW5JbmRleCxtb2RlKXsKICAgICAgICAgIGNvbnN0IGNoYW5nZXM9c3RhdGUuY2hhbmdlcyxsb2FkZWQ9RGF0ZS5ub3coKSxhYm9ydD1uZXcgQWJvcnRDb250cm9sbGVyKCksdGltZXI9c2V0VGltZW91",
      "dCgoKT0+YWJvcnQuYWJvcnQoKSxUSU1FT1VUUy5zZWFyY2gpOwogICAgICAgICAgY29uc3QgY2hlY2tBbHRlcm5hdGl2ZT0oKT0+e2lmKGFib3J0LnNpZ25hbC5hYm9ydGVkfHxjaGFuZ2VzIT09c3RhdGUuY2hhbmdlcyl0aHJvdyBFcnJvcignTmHEjcOtdMOhbsOtIGFsdGVybmF0aXYgYnlsbyBwxZllcnXFoWVubyB6bcSbbm91IGthbGVuZMOhxZllIG5lYm8gxI1hc292w71tIGxpbWl0ZW0uJyk7fTsKICAgICAgICAgIHRyeXsKICAgICAgICAgICAgY29uc3QgYXV0aD17aGVhZGVyczpuZXcgSGVhZGVycyhzdGF0ZS50cmFuc3BvcnQuaGVhZGVycyksY3JlZGVudGlhbHM6c3RhdGUudHJhbnNwb3J0LmNyZWRlbnRpYWxzfTsKICAgICAgICAgICAgY29uc3QgbGF0ZXN0PWFycmF5T2YoYXdhaXQgcmVhZEFwaSgnaHR0cHM6Ly9hcGkuZnl6aW9uLmN6L3YxL2NhbGVuZGFyLXVzZXJzL3Jlc291cmNlcy8nLGF1dGgsYWJvcnQuc2lnbmFsKSk7Y2hlY2tBbHRlcm5hdGl2ZSgpOwogICAgICAgICAgICBjb25zdCBvcmlnaW5hbElkcz1uZXcgU2V0KG1hdGNoZXMubWFwKHI9PnIuaWQpKTsKICAgICAgICAgICAgY29uc3QgZWxpZ2libGU9bGF0ZXN0LmZpbHRlcihyPT5vcmlnaW5hbElkcy5oYXMoci5pZCkmJiFwZXJtYW5lbnRseUhpZGRlbi5oYXMoci5pZCkmJighcGxhbnx8IXNlcmllc1NpbmdsZXx8ci5pZD09PWN1cnJlbnQucmVzb3VyY2VJZCkpOwogICAgICAgICAgICBpZighZWxpZ2libGUubGVuZ3RoKXRocm93IEVycm9yKCfFvcOhZG7DvSBwb3ZvbGVuw70g",
      "dGVyYXBldXQgcHJvIGFsdGVybmF0aXZ1LicpOwogICAgICAgICAgICBjb25zdCBjdXJyZW50RGF0ZT1wYXJ0cyhjdXJyZW50LnN0YXJ0KS5kYXRlLGRheVN0YXJ0PU1hdGgubWF4KGJhdGNoLmZyb20sbG9jYWxNcyhjdXJyZW50RGF0ZSwnMDA6MDA6MDAnKSksZGF5RW5kPU1hdGgubWluKGJhdGNoLnRvLGxvY2FsTXMobmV4dERheShjdXJyZW50RGF0ZSksJzAwOjAwOjAwJykpOwogICAgICAgICAgICBjb25zdCBjaHVua3M9bW9kZT09PSd0aW1lJz9be2Zyb206ZGF5U3RhcnQsdG86ZGF5RW5kfV06W107CiAgICAgICAgICAgIGlmKG1vZGU9PT0nZGF5Jylmb3IoY29uc3QgY2h1bmsgb2YgcmFuZ2VDaHVua3MoZGF0ZSxkYXlzKSljaHVua3MucHVzaChjaHVuayk7CiAgICAgICAgICAgIGNvbnN0IGZvdW5kPVtdLHNlZW49bmV3IFNldCgpOwogICAgICAgICAgICBmb3IoY29uc3QgY2h1bmsgb2YgY2h1bmtzKXsKICAgICAgICAgICAgICBpZihjaHVuay5mcm9tPj1jaHVuay50byljb250aW51ZTsKICAgICAgICAgICAgICBjaGVja0FsdGVybmF0aXZlKCk7CiAgICAgICAgICAgICAgY29uc3QgdXJsPW5ldyBVUkwoJ2h0dHBzOi8vYXBpLmZ5emlvbi5jei92MS9jYWxlbmRhci11c2Vycy9ldmVudHMvJyk7dXJsLnNlYXJjaFBhcmFtcy5zZXQoJ3N0YXJ0JyxuZXcgRGF0ZShjaHVuay5mcm9tKS50b0lTT1N0cmluZygpKTt1cmwuc2VhcmNoUGFyYW1zLnNldCgnZW5kJyxuZXcgRGF0ZShjaHVuay50bykudG9JU09TdHJpbmcoKSk7CiAgICAgICAgICAgICAgZm9y",
      "KGNvbnN0IHIgb2YgZWxpZ2libGUpdXJsLnNlYXJjaFBhcmFtcy5hcHBlbmQoJ3VzZXJfaWRzJyxyLmlkKTsKICAgICAgICAgICAgICBjb25zdCBldmVudHM9YXZhaWxhYmlsaXR5T25seShhcnJheU9mKGF3YWl0IHJlYWRBcGkodXJsLGF1dGgsYWJvcnQuc2lnbmFsKSkpO2NoZWNrQWx0ZXJuYXRpdmUoKTsKICAgICAgICAgICAgICBjb25zdCBmcmVlPWZpbmRBbGxTbG90cyh7cmVzb3VyY2VzOmVsaWdpYmxlLGV2ZW50cyxmcm9tOmNodW5rLmZyb20sdG86Y2h1bmsudG8sZHVyYXRpb24scGF0aWVudFByZWZlcmVuY2VzLGluY2x1ZGVPdmVydGltZTpwcmVmZXJlbmNlcy5pbmNsdWRlT3ZlcnRpbWUsYmxvY2tpbmc6cHJlZmVyZW5jZXMsbGltaXQ6TWF0aC5tYXgoMTAwMDAsMTAwMDAqZWxpZ2libGUubGVuZ3RoKX0pOwogICAgICAgICAgICAgIGlmKGZyZWUubW9yZSl0aHJvdyBFcnJvcignQWx0ZXJuYXRpdiBqZSBwxZnDrWxpxaEgbW5vaG87IMO6cGxub3N0IHbDvXBvxI10dSBuZWx6ZSBwb3R2cmRpdC4nKTsKICAgICAgICAgICAgICBmb3IoY29uc3QgY2FuZGlkYXRlIG9mIGZyZWUuc2xvdHMpewogICAgICAgICAgICAgICAgY29uc3Qga2V5PWAke2NhbmRpZGF0ZS5yZXNvdXJjZUlkfToke2NhbmRpZGF0ZS5zdGFydH06JHtjYW5kaWRhdGUuZW5kfWA7CiAgICAgICAgICAgICAgICBpZihzZWVuLmhhcyhrZXkpfHwhYWx0ZXJuYXRpdmVBbGxvd2VkKGNhbmRpZGF0ZSxjdXJyZW50LHBsYW4scGxhbkluZGV4LGZpcnN0QmVmb3JlLG1vZGUpKWNvbnRpbnVl",
      "OwogICAgICAgICAgICAgICAgc2Vlbi5hZGQoa2V5KTtmb3VuZC5wdXNoKGNhbmRpZGF0ZSk7CiAgICAgICAgICAgICAgfQogICAgICAgICAgICAgIGlmKGZvdW5kLmxlbmd0aD49OClicmVhazsKICAgICAgICAgICAgfQogICAgICAgICAgICBmb3VuZC5zb3J0KChhLGIpPT5OdW1iZXIocGFydHMoYi5zdGFydCkuZGF0ZT09PWN1cnJlbnREYXRlKS1OdW1iZXIocGFydHMoYS5zdGFydCkuZGF0ZT09PWN1cnJlbnREYXRlKXx8YS5zdGFydC1iLnN0YXJ0fHxhLnRpdGxlLmxvY2FsZUNvbXBhcmUoYi50aXRsZSwnY3MnKSk7CiAgICAgICAgICAgIGNoZWNrQWx0ZXJuYXRpdmUoKTsKICAgICAgICAgICAgaWYoRGF0ZS5ub3coKS1sb2FkZWQ+PU1BWF9BR0UpdGhyb3cgRXJyb3IoJ0RhdGEgYWx0ZXJuYXRpdiBqc291IHDFmcOtbGnFoSBzdGFyw6EuIFpvcGFrdWp0ZSBobGVkw6Fuw60uJyk7CiAgICAgICAgICAgIHJldHVybntzbG90czpmb3VuZC5zbGljZSgwLDgpLGxvYWRlZCxjaGFuZ2VzfTsKICAgICAgICAgIH1maW5hbGx5e2NsZWFyVGltZW91dCh0aW1lcik7fQogICAgICAgIH0KICAgICAgICBmdW5jdGlvbiBzbG90SXRlbShzbG90LGluZGV4PW51bGwscGxhbj1udWxsLHBsYW5JbmRleD1udWxsLG9uUGxhbkNoYW5nZT1udWxsKSB7CiAgICAgICAgICBjb25zdCBsaSA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2xpJyk7CiAgICAgICAgICBjb25zdCBidXR0b24gPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KCdidXR0b24nKTsKICAgICAgICAgIGJ1dHRv",
      "bi50eXBlID0gJ2J1dHRvbic7IGJ1dHRvbi5jbGFzc05hbWUgPSAnc2xvdC1saW5rJzsKICAgICAgICAgIGNvbnN0IHBhaW50PSgpPT57CiAgICAgICAgICAgIGNvbnN0IGRhdGU9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnc3BhbicpO2RhdGUuY2xhc3NOYW1lPSdzbG90LWRhdGUnO2RhdGUudGV4dENvbnRlbnQ9YCR7aW5kZXg9PT1udWxsPycnOihpbmRleCsxKSsnLiAnfSR7ZGF0ZUZtdC5mb3JtYXQoc2xvdC5zdGFydCl9YDsKICAgICAgICAgICAgY29uc3QgdGltZT1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdzcGFuJyk7dGltZS5jbGFzc05hbWU9J3Nsb3QtdGltZSc7dGltZS50ZXh0Q29udGVudD1gJHt0aW1lRm10LmZvcm1hdChzbG90LnN0YXJ0KX3igJMke3RpbWVGbXQuZm9ybWF0KHNsb3QuZW5kKX1gOwogICAgICAgICAgICBjb25zdCB0aGVyYXBpc3Q9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnc3BhbicpO3RoZXJhcGlzdC5jbGFzc05hbWU9J3Nsb3QtdGhlcmFwaXN0Jzt0aGVyYXBpc3QudGV4dENvbnRlbnQ9c2xvdC50aXRsZTsKICAgICAgICAgICAgYnV0dG9uLnJlcGxhY2VDaGlsZHJlbihkYXRlLHRpbWUsdGhlcmFwaXN0KTsKICAgICAgICAgIH07cGFpbnQoKTsKICAgICAgICAgIGJ1dHRvbi50aXRsZSA9ICdPdGV2xZnDrXQgZGVuIGEgxI1hcyB2IGthbGVuZMOhxZlpJzsKICAgICAgICAgIGJ1dHRvbi5vbmNsaWNrID0gYXN5bmMgKCkgPT4gewogICAgICAgICAgICBpZiAobmF2aWdhdGluZyB8fCBzZWFyY2hpbmcpIHJldHVybjsKICAg",
      "ICAgICAgICAgbmF2aWdhdGluZyA9IHRydWU7IHJlbmRlcigpOyBlbCgnbmF2aWdhdGlvbicpLnRleHRDb250ZW50ID0gJ090ZXbDrXLDoW0gdGVybcOtbiB2IGthbGVuZMOhxZlp4oCmJzsKICAgICAgICAgICAgdHJ5IHsgZWwoJ25hdmlnYXRpb24nKS50ZXh0Q29udGVudCA9IGF3YWl0IG5hdmlnYXRlVG9TbG90KHNsb3QsIHNsb3QucmVzb3VyY2VJZCk7IH0KICAgICAgICAgICAgY2F0Y2ggKGUpIHsgZWwoJ25hdmlnYXRpb24nKS50ZXh0Q29udGVudCA9IGBQxZllY2hvZCBzZSBuZXBvZGHFmWlsOiAke2UubWVzc2FnZX1gOyB9CiAgICAgICAgICAgIGZpbmFsbHkgeyBuYXZpZ2F0aW5nID0gZmFsc2U7IHJlbmRlcigpOyB9CiAgICAgICAgICB9OwogICAgICAgICAgY29uc3QgYWN0aW9ucz1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdkaXYnKTthY3Rpb25zLmNsYXNzTmFtZT0nc2xvdC1hY3Rpb25zJzthY3Rpb25zLmFwcGVuZChidXR0b24pOwogICAgICAgICAgY29uc3QgcHJlcGFyZT1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdidXR0b24nKTtwcmVwYXJlLnR5cGU9J2J1dHRvbic7cHJlcGFyZS5jbGFzc05hbWU9J2FsdGVybmF0aXZlLWJ0biBwcmVwYXJlLXZpc2l0JztwcmVwYXJlLnRleHRDb250ZW50PSdQxZlpcHJhdml0IG7DoXbFoXTEm3Z1JzsKICAgICAgICAgIGNvbnN0IHBhdGllbnRGb3JSZXN1bHQ9Ym9va2luZ1BhdGllbnRJZDsKICAgICAgICAgIHByZXBhcmUuaGlkZGVuPSFwYXRpZW50Rm9yUmVzdWx0OwogICAgICAgICAgcHJlcGFyZS5v",
      "bmNsaWNrPWFzeW5jKCk9PntpZihuYXZpZ2F0aW5nfHxzZWFyY2hpbmd8fCFwcmVmZXJlbmNlcy5ib29raW5nTW9kdWxlKXJldHVybjtuYXZpZ2F0aW5nPXRydWU7cHJlcGFyYXRpb25Db250cm9sbGVyPW5ldyBBYm9ydENvbnRyb2xsZXIoKTtjb25zdCBwcmVwYXJhdGlvblRpbWVyPXNldFRpbWVvdXQoKCk9PnByZXBhcmF0aW9uQ29udHJvbGxlcj8uYWJvcnQoKSxUSU1FT1VUUy5wcmVwYXJhdGlvbik7cHJlcGFyZS5kaXNhYmxlZD10cnVlO3ByZXBhcmUudGV4dENvbnRlbnQ9J1DFmWlwcmF2dWpp4oCmJztlbCgnbmF2aWdhdGlvbicpLmRhdGFzZXQucHJlcGFyYXRpb249J3RydWUnO2VsKCduYXZpZ2F0aW9uJykudGV4dENvbnRlbnQ9cHJlZmVyZW5jZXMuc2hvd1ByZXBhcmF0aW9uTWVzc2FnZXM/J090ZXbDrXLDoW0gbsOhdsWhdMSbdnUgYSDEjWVrw6FtIG5hIG5hxI10ZW7DrSBwb2zDreKApic6Jyc7cmVuZGVyKCk7CiAgICAgICAgICAgIGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdmeXppb24tcGx1cy1wcmVwYXJhdGlvbi1zdGF0dXMnKT8ucmVtb3ZlKCk7CiAgICAgICAgICAgIGNvbnN0IHN0YXR1cz1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdhc2lkZScpO3N0YXR1cy5pZD0nZnl6aW9uLXBsdXMtcHJlcGFyYXRpb24tc3RhdHVzJztzdGF0dXMuaGlkZGVuPSFwcmVmZXJlbmNlcy5zaG93UHJlcGFyYXRpb25NZXNzYWdlcztzdGF0dXMuc2V0QXR0cmlidXRlKCdyb2xlJywnc3RhdHVzJyk7c3RhdHVzLnNldEF0dHJpYnV0ZSgnYXJpYS1saXZlJywn",
      "cG9saXRlJyk7CiAgICAgICAgICAgIHN0YXR1cy5zdHlsZS5jc3NUZXh0PSdwb3NpdGlvbjpmaXhlZDt0b3A6MTJweDtyaWdodDoxMnB4O3otaW5kZXg6MjE0NzQ4MzY0NzttYXgtd2lkdGg6bWluKDQ2MHB4LGNhbGMoMTAwdncgLSAyNHB4KSk7cGFkZGluZzoxNHB4O2JhY2tncm91bmQ6I2ZmZjtib3JkZXI6MnB4IHNvbGlkICMxNzZiNTA7Ym9yZGVyLXJhZGl1czo4cHg7Ym94LXNoYWRvdzowIDRweCAyNHB4ICMwMDA0O2NvbG9yOiMyMDM3NDM7Zm9udDoxNHB4LzEuNSBBcmlhbCxzYW5zLXNlcmlmJzsKICAgICAgICAgICAgY29uc3QgbWVzc2FnZT1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdwJyk7bWVzc2FnZS5zdHlsZS5tYXJnaW49JzAgMCA4cHgnOwogICAgICAgICAgICBjb25zdCBkaXNtaXNzPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2J1dHRvbicpO2Rpc21pc3MudHlwZT0nYnV0dG9uJztkaXNtaXNzLnRleHRDb250ZW50PSdacnXFoWl0IHDFmcOtcHJhdnUnO2Rpc21pc3Mub25jbGljaz0oKT0+cHJlcGFyYXRpb25Db250cm9sbGVyPy5hYm9ydCgpO3N0YXR1cy5hcHBlbmQobWVzc2FnZSxkaXNtaXNzKTtpZihwcmVmZXJlbmNlcy5zaG93UHJlcGFyYXRpb25NZXNzYWdlcylkb2N1bWVudC5kb2N1bWVudEVsZW1lbnQuYXBwZW5kKHN0YXR1cyk7CiAgICAgICAgICAgIGVsKCduYXZpZ2F0aW9uJykuZGF0YXNldC5vdXRjb21lPSdmYWxzZSc7CiAgICAgICAgICAgIGNvbnN0IHJlcG9ydD0odGV4dCxvdXRjb21lPWZhbHNlKT0+e2VsKCduYXZpZ2F0",
      "aW9uJykuZGF0YXNldC5wcmVwYXJhdGlvbj0ndHJ1ZSc7ZWwoJ25hdmlnYXRpb24nKS5kYXRhc2V0Lm91dGNvbWU9U3RyaW5nKG91dGNvbWUpO3N0YXR1cy5kYXRhc2V0Lm91dGNvbWU9U3RyaW5nKG91dGNvbWUpO2NvbnN0IHZpc2libGU9cHJlZmVyZW5jZXMuc2hvd1ByZXBhcmF0aW9uTWVzc2FnZXN8fG91dGNvbWU7ZWwoJ25hdmlnYXRpb24nKS50ZXh0Q29udGVudD12aXNpYmxlP3RleHQ6Jyc7bWVzc2FnZS50ZXh0Q29udGVudD0nRnl6aW9uKyDCtyAnK3RleHQ7c3RhdHVzLmhpZGRlbj0hdmlzaWJsZTtpZih2aXNpYmxlJiYhc3RhdHVzLmlzQ29ubmVjdGVkKWRvY3VtZW50LmRvY3VtZW50RWxlbWVudC5hcHBlbmQoc3RhdHVzKTtpZighdmlzaWJsZSlzdGF0dXMucmVtb3ZlKCk7fTsKICAgICAgICAgICAgcmVwb3J0KCdQxZlpcHJhdnVqaSBuw6F2xaF0xJt2deKApicpOwogICAgICAgICAgICB0cnl7cmVwb3J0KGF3YWl0IHByZXBhcmVWaXNpdChzbG90LHBhdGllbnRGb3JSZXN1bHQscmVwb3J0LHByZXBhcmF0aW9uQ29udHJvbGxlci5zaWduYWwscHJlZmVyZW5jZXMuaW5jbHVkZU92ZXJ0aW1lLHByZWZlcmVuY2VzKSx0cnVlKTt9CiAgICAgICAgICAgIGNhdGNoKGUpe3N0YXR1cy5zdHlsZS5ib3JkZXJDb2xvcj0nI2FlMzAzMCc7cmVwb3J0KCdQxZnDrXByYXZhIG7DoXbFoXTEm3Z5OiAnK2UubWVzc2FnZSx0cnVlKTt9CiAgICAgICAgICAgIGZpbmFsbHl7ZGlzbWlzcy50ZXh0Q29udGVudD0nWmF2xZnDrXQgaGzDocWhZW7DrSc7ZGlzbWlzcy5v",
      "bmNsaWNrPSgpPT5zdGF0dXMucmVtb3ZlKCk7Y2xlYXJUaW1lb3V0KHByZXBhcmF0aW9uVGltZXIpO3ByZXBhcmF0aW9uQ29udHJvbGxlcj1udWxsO3ByZXBhcmUuZGlzYWJsZWQ9ZmFsc2U7cHJlcGFyZS50ZXh0Q29udGVudD0nUMWZaXByYXZpdCBuw6F2xaF0xJt2dSc7bmF2aWdhdGluZz1mYWxzZTtyZW5kZXIoKTt9fTthY3Rpb25zLmFwcGVuZChwcmVwYXJlKTsKICAgICAgICAgIGNvbnN0IHByZXZpZXc9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnYnV0dG9uJyk7cHJldmlldy50eXBlPSdidXR0b24nO3ByZXZpZXcuY2xhc3NOYW1lPSdhbHRlcm5hdGl2ZS1idG4nO3ByZXZpZXcudGV4dENvbnRlbnQ9J07DoWhsZWQnO3ByZXZpZXcub25jbGljaz0oKT0+e2lmKCFuYXZpZ2F0aW5nJiYhc2VhcmNoaW5nKW9wZW5TbG90UHJldmlldyhzbG90LHByZXZpZXcpO307YWN0aW9ucy5hcHBlbmQocHJldmlldyk7CiAgICAgICAgICBjb25zdCBhbHRlcm5hdGl2ZT1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdidXR0b24nKTthbHRlcm5hdGl2ZS50eXBlPSdidXR0b24nO2FsdGVybmF0aXZlLmNsYXNzTmFtZT0nYWx0ZXJuYXRpdmUtYnRuJzthbHRlcm5hdGl2ZS50ZXh0Q29udGVudD0nTmFqw610IGFsdGVybmF0aXZ1JzsKICAgICAgICAgIGNvbnN0IG9wdGlvbnM9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgndWwnKTtvcHRpb25zLmNsYXNzTmFtZT0nYWx0ZXJuYXRpdmUtb3B0aW9ucyc7b3B0aW9ucy5oaWRkZW49dHJ1ZTsKICAgICAgICAgIGNvbnN0IHNlYXJjaEFs",
      "dGVybmF0aXZlPWFzeW5jKG1vZGUpPT57CiAgICAgICAgICAgIGlmKG5hdmlnYXRpbmd8fHNlYXJjaGluZylyZXR1cm47CiAgICAgICAgICAgIG5hdmlnYXRpbmc9dHJ1ZTtyZW5kZXIoKTthbHRlcm5hdGl2ZS5kaXNhYmxlZD10cnVlO29wdGlvbnMuaGlkZGVuPWZhbHNlO29wdGlvbnMucmVwbGFjZUNoaWxkcmVuKCk7CiAgICAgICAgICAgIGNvbnN0IG5vdGU9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnbGknKTtub3RlLnRleHRDb250ZW50PSdPdsSbxZl1amkgamluw6kgdm9sbsOpIHRlcm3DrW554oCmJztvcHRpb25zLmFwcGVuZChub3RlKTsKICAgICAgICAgICAgdHJ5ewogICAgICAgICAgICAgIGNvbnN0IHNuYXBzaG90PWF3YWl0IGZyZXNoQWx0ZXJuYXRpdmVzKHNsb3QscGxhbixwbGFuSW5kZXgsbW9kZSksZm91bmQ9c25hcHNob3Quc2xvdHMsbG9hZGVkPXNuYXBzaG90LmxvYWRlZCxsb2FkZWRDaGFuZ2VzPXNuYXBzaG90LmNoYW5nZXMscGxhblJldmlzaW9uPXJldmlzaW9uT2YocGxhbik7b3B0aW9ucy5yZXBsYWNlQ2hpbGRyZW4oKTsKICAgICAgICAgICAgICBpZighZm91bmQubGVuZ3RoKXtub3RlLnRleHRDb250ZW50PW1vZGU9PT0ndGltZSc/J1BybyB0ZW50byBkZW4gbmVieWwgbmFsZXplbiBqaW7DvSB2aG9kbsO9IMSNYXMuJzonVmUgenZvbGVuw6ltIHJvenNhaHUgbmVuw60gamluw70gdmhvZG7DvSBkZW4gc2UgemFjaG92w6Fuw61tIHBvxZlhZMOtIHPDqXJpZSBhIG1vxb5ub3N0w60gcGFjaWVudGEuJztvcHRpb25zLmFwcGVuZChu",
      "b3RlKTt9CiAgICAgICAgICAgICAgZm9yKGNvbnN0IGNhbmRpZGF0ZSBvZiBmb3VuZCl7CiAgICAgICAgICAgICAgICBjb25zdCBvcHRpb249ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnbGknKSxjaG9vc2U9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnYnV0dG9uJyk7Y2hvb3NlLnR5cGU9J2J1dHRvbic7Y2hvb3NlLmNsYXNzTmFtZT0nYWx0ZXJuYXRpdmUtY2hvaWNlJzsKICAgICAgICAgICAgICAgIGNob29zZS50ZXh0Q29udGVudD1gJHtwbGFuPydQb3XFvsOtdCc6J090ZXbFmcOtdCd9OiAke2RhdGVGbXQuZm9ybWF0KGNhbmRpZGF0ZS5zdGFydCl9IMK3ICR7dGltZUZtdC5mb3JtYXQoY2FuZGlkYXRlLnN0YXJ0KX3igJMke3RpbWVGbXQuZm9ybWF0KGNhbmRpZGF0ZS5lbmQpfSDCtyAke2NhbmRpZGF0ZS50aXRsZX1gOwogICAgICAgICAgICAgICAgY2hvb3NlLm9uY2xpY2s9YXN5bmMoKT0+ewogICAgICAgICAgICAgICAgICBpZihuYXZpZ2F0aW5nfHxzZWFyY2hpbmcpcmV0dXJuOwogICAgICAgICAgICAgICAgICBpZihwbGFuJiYocGxhbltwbGFuSW5kZXhdIT09c2xvdHx8cmV2aXNpb25PZihwbGFuKSE9PXBsYW5SZXZpc2lvbikpe25vdGUudGV4dENvbnRlbnQ9J07DoXZyaCBzw6lyaWUgc2Ugem3Em25pbC4gTmFqZMSbdGUgYWx0ZXJuYXRpdnUgem5vdnUuJztvcHRpb25zLnByZXBlbmQobm90ZSk7cmV0dXJuO30KICAgICAgICAgICAgICAgICAgaWYoY2FuZGlkYXRlLnN0YXJ0PERhdGUubm93KCl8fERhdGUubm93KCktbG9hZGVkPj1NQVhfQUdF",
      "fHxsb2FkZWRDaGFuZ2VzIT09c3RhdGUuY2hhbmdlcyl7bm90ZS50ZXh0Q29udGVudD0nRGF0YSBhbHRlcm5hdGl2IHplc3TDoXJsYSBuZWJvIHNlIHptxJtuaWwga2FsZW5kw6HFmS4gS2xpa27Em3RlIHpub3Z1IG5hIE5hasOtdCBhbHRlcm5hdGl2dS4nO29wdGlvbnMucHJlcGVuZChub3RlKTtyZXR1cm47fQogICAgICAgICAgICAgICAgICBpZihwbGFuKXsKICAgICAgICAgICAgICAgICAgICBpZighYWx0ZXJuYXRpdmVBbGxvd2VkKGNhbmRpZGF0ZSxzbG90LHBsYW4scGxhbkluZGV4LGZpcnN0QmVmb3JlLG1vZGUpKXtub3RlLnRleHRDb250ZW50PSdTw6lyaWUgc2UgbWV6aXTDrW0gem3Em25pbGEuIE5hamTEm3RlIGFsdGVybmF0aXZ1IHpub3Z1Lic7b3B0aW9ucy5wcmVwZW5kKG5vdGUpO3JldHVybjt9CiAgICAgICAgICAgICAgICAgICAgY29uc3QgcG9zaXRpb249c2xvdC5zZXJpZXNQb3NpdGlvbjtzbG90PXsuLi5jYW5kaWRhdGUsc2VyaWVzUG9zaXRpb246cG9zaXRpb259O3BsYW5bcGxhbkluZGV4XT1zbG90O3RvdWNoUGxhbihwbGFuKTtwYWludCgpO29wdGlvbnMuaGlkZGVuPXRydWU7b25QbGFuQ2hhbmdlKCk7CiAgICAgICAgICAgICAgICAgICAgZWwoJ25hdmlnYXRpb24nKS50ZXh0Q29udGVudD0nTsOhdnJoIHPDqXJpZSBieWwgdXByYXZlbi4gVGVybcOtbiB6YXTDrW0gbmVuw60gcmV6ZXJ2b3ZhbsO9Lic7CiAgICAgICAgICAgICAgICAgIH1lbHNlewogICAgICAgICAgICAgICAgICAgIG5hdmlnYXRpbmc9dHJ1ZTtyZW5kZXIoKTt0",
      "cnl7ZWwoJ25hdmlnYXRpb24nKS50ZXh0Q29udGVudD1hd2FpdCBuYXZpZ2F0ZVRvU2xvdChjYW5kaWRhdGUsY2FuZGlkYXRlLnJlc291cmNlSWQpO31jYXRjaChlKXtlbCgnbmF2aWdhdGlvbicpLnRleHRDb250ZW50PWUubWVzc2FnZTt9ZmluYWxseXtuYXZpZ2F0aW5nPWZhbHNlO3JlbmRlcigpO30KICAgICAgICAgICAgICAgICAgfQogICAgICAgICAgICAgICAgfTsKICAgICAgICAgICAgICAgIG9wdGlvbi5hcHBlbmQoY2hvb3NlKTtvcHRpb25zLmFwcGVuZChvcHRpb24pOwogICAgICAgICAgICAgIH0KICAgICAgICAgICAgfWNhdGNoKGUpe29wdGlvbnMucmVwbGFjZUNoaWxkcmVuKCk7bm90ZS50ZXh0Q29udGVudD1gQWx0ZXJuYXRpdnUgbmVsemUgb3bEm8WZaXQ6ICR7ZS5tZXNzYWdlfWA7b3B0aW9ucy5hcHBlbmQobm90ZSk7fQogICAgICAgICAgICBmaW5hbGx5e25hdmlnYXRpbmc9ZmFsc2U7YWx0ZXJuYXRpdmUuZGlzYWJsZWQ9ZmFsc2U7cmVuZGVyKCk7fQogICAgICAgICAgfTsKICAgICAgICAgIGFsdGVybmF0aXZlLm9uY2xpY2s9KCk9PnsKICAgICAgICAgICAgaWYobmF2aWdhdGluZ3x8c2VhcmNoaW5nKXJldHVybjsKICAgICAgICAgICAgb3B0aW9ucy5yZXBsYWNlQ2hpbGRyZW4oKTtvcHRpb25zLmhpZGRlbj1mYWxzZTsKICAgICAgICAgICAgZm9yKGNvbnN0IFttb2RlLGxhYmVsXSBvZiBbWyd0aW1lJywnSmluw70gxI1hcyddLFsnZGF5JywnSmluw70gZGVuJ11dKXsKICAgICAgICAgICAgICBjb25zdCBpdGVtPWRvY3VtZW50LmNy",
      "ZWF0ZUVsZW1lbnQoJ2xpJyksY2hvaWNlPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2J1dHRvbicpO2Nob2ljZS50eXBlPSdidXR0b24nO2Nob2ljZS5jbGFzc05hbWU9J2FsdGVybmF0aXZlLWNob2ljZSc7Y2hvaWNlLnRleHRDb250ZW50PWxhYmVsOwogICAgICAgICAgICAgIGNob2ljZS5vbmNsaWNrPSgpPT5zZWFyY2hBbHRlcm5hdGl2ZShtb2RlKTtpdGVtLmFwcGVuZChjaG9pY2UpO29wdGlvbnMuYXBwZW5kKGl0ZW0pOwogICAgICAgICAgICB9CiAgICAgICAgICB9OwogICAgICAgICAgYWN0aW9ucy5hcHBlbmQoYWx0ZXJuYXRpdmUpOwogICAgICAgICAgaWYocGxhbil7CiAgICAgICAgICAgIGNvbnN0IHJlbW92ZT1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdidXR0b24nKTtyZW1vdmUudHlwZT0nYnV0dG9uJztyZW1vdmUuY2xhc3NOYW1lPSdhbHRlcm5hdGl2ZS1idG4gcmVtb3ZlLXNsb3QnO3JlbW92ZS50ZXh0Q29udGVudD0nw5cnO3JlbW92ZS5zZXRBdHRyaWJ1dGUoJ2FyaWEtbGFiZWwnLCdPZGVicmF0IHRlcm3DrW4geiBuw6F2cmh1IHPDqXJpZScpOwogICAgICAgICAgICByZW1vdmUudGl0bGU9J09kZWJyYXQgcG91emUgeiBuw6F2cmh1IHPDqXJpZSc7CiAgICAgICAgICAgIHJlbW92ZS5vbmNsaWNrPSgpPT57CiAgICAgICAgICAgICAgaWYobmF2aWdhdGluZ3x8c2VhcmNoaW5nfHxwbGFuW3BsYW5JbmRleF0hPT1zbG90KXJldHVybjsKICAgICAgICAgICAgICBwbGFuLnNwbGljZShwbGFuSW5kZXgsMSk7dG91Y2hQbGFuKHBsYW4pO29u",
      "UGxhbkNoYW5nZSgpOwogICAgICAgICAgICAgIGVsKCduYXZpZ2F0aW9uJykudGV4dENvbnRlbnQ9J1Rlcm3DrW4gb2RlYnLDoW4geiBuw6F2cmh1IHPDqXJpZS4gWmLDvXbDoSAnK3BsYW4ubGVuZ3RoKycvJytzZXJpZXNDb3VudCsnIHRlcm3DrW7Fry4gS2FsZW5kw6HFmSBzZSBuZXptxJtuaWwuJzsKICAgICAgICAgICAgfTsKICAgICAgICAgICAgYWN0aW9ucy5hcHBlbmQocmVtb3ZlKTsKICAgICAgICAgIH0KICAgICAgICAgIGxpLmFwcGVuZChhY3Rpb25zKTtsaS5hcHBlbmQob3B0aW9ucyk7CiAgICAgICAgICByZXR1cm4gbGk7CiAgICAgICAgfQogICAgICAgIGxldCBzZXJpZXNSZXN1bHQ9bnVsbDsKICAgICAgICBpZihzZXJpZXNFbmFibGVkKXsKICAgICAgICAgIGlmKHJlc3VsdC5tb3JlKXRocm93IEVycm9yKCdQcm8gc8OpcmlpIG5lYnlsYSB6cHJhY292w6FuYSB2xaFlY2huYSBkb3N0dXBuw6Egb2tuYS4gWmtyYcWldGUgcm96c2FoIGhsZWTDoW7DrS4nKTsKICAgICAgICAgIHNlcmllc1Jlc3VsdD1wbGFuU2VyaWVzKHJlc3VsdC5zbG90cyxzZXJpZXNDb3VudCxzZXJpZXNTaW5nbGUsZmlyc3RCZWZvcmUpOwogICAgICAgICAgY29uc3QgZGlzcGxheWVkUGxhbnM9c2VyaWVzUmVzdWx0LnBsYW5zLmxlbmd0aD9zZXJpZXNSZXN1bHQucGxhbnM6c2VyaWVzUmVzdWx0LnBhcnRpYWxQbGFuczsKICAgICAgICAgIGZvcihjb25zdCBwbGFuIG9mIGRpc3BsYXllZFBsYW5zKXsKICAgICAgICAgICAgY29uc3Qgd3JhcHBlcj1kb2N1bWVudC5jcmVh",
      "dGVFbGVtZW50KCdsaScpO3dyYXBwZXIuY2xhc3NOYW1lPSdzZXJpZXMtcGxhbic7CiAgICAgICAgICAgIGNvbnN0IHBsYW5OYW1lPXNlcmllc1NpbmdsZT9wbGFuWzBdLnRpdGxlOidTw6lyaWUnLHBsYW5SZXNvdXJjZT1wbGFuWzBdLnJlc291cmNlSWQ7CiAgICAgICAgICAgIGNvbnN0IHN0YXR1cz0oKT0+c2VyaWVzU3RhdHVzKHBsYW4sc2VyaWVzQ291bnQsZmlyc3RCZWZvcmUpOwogICAgICAgICAgICBwbGFuU3RhdHVzZXMuc2V0KHBsYW4sc3RhdHVzKTsKICAgICAgICAgICAgY29uc3QgcmVuZGVyUGxhbj0oZWRpdGVkPWZhbHNlKT0+ewogICAgICAgICAgICAgIHdyYXBwZXIucmVwbGFjZUNoaWxkcmVuKCk7CiAgICAgICAgICAgICAgY29uc3QgdGl0bGU9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnc3Ryb25nJyk7dGl0bGUudGV4dENvbnRlbnQ9cGxhbk5hbWUrYCDCtyAke3BsYW4ubGVuZ3RofS8ke3Nlcmllc0NvdW50fSB0ZXJtw61uxa9gKyhwbGFuLmxlbmd0aDxzZXJpZXNDb3VudD8nIMK3IE5Fw5pQTE7DgSc6JycpOwogICAgICAgICAgICAgIHdyYXBwZXIuYXBwZW5kKHRpdGxlKTsKICAgICAgICAgICAgICBjb25zdCBjdXJyZW50U3RhdHVzPXN0YXR1cygpOwogICAgICAgICAgICAgIGlmKGN1cnJlbnRTdGF0dXMuZmlyc3RMYXRlKXsKICAgICAgICAgICAgICAgIGNvbnN0IHdhcm5pbmc9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgncCcpO3dhcm5pbmcuY2xhc3NOYW1lPSdtdXRlZCc7CiAgICAgICAgICAgICAgICB3YXJuaW5nLnRleHRDb250",
      "ZW50PSdQcnZuw60gemLDvXZhasOtY8OtIG7DoXbFoXTEm3ZhIGplIG1pbW8gbGltaXQgNDAgZG7DrS4gWm3Em8WIdGUgamkgbmEgZMWZw612xJtqxaHDrSB0ZXJtw61uIHBvbW9jw60gYWx0ZXJuYXRpdnkgbmVibyBzcHVzxaV0ZSBub3bDqSBobGVkw6Fuw60uJzt3cmFwcGVyLmFwcGVuZCh3YXJuaW5nKTsKICAgICAgICAgICAgICB9CiAgICAgICAgICAgICAgaWYocGxhbi5sZW5ndGg8c2VyaWVzQ291bnQpe2NvbnN0IG5vdGU9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgncCcpO25vdGUuY2xhc3NOYW1lPSdtdXRlZCc7bm90ZS50ZXh0Q29udGVudD1wbGFuLmxlbmd0aD9gRG8gcG/FvmFkb3ZhbsOpaG8gcG/EjXR1IGNoeWLDrSAke3Nlcmllc0NvdW50LXBsYW4ubGVuZ3RofSB0ZXJtw61uxa8uIMSMw61zbGEgemFjaG92w6F2YWrDrSBwxa92b2Ruw60gcG/FmWFkw60gc8OpcmllLmA6J1ogbsOhdnJodSBieWx5IG9kZWJyw6FueSB2xaFlY2hueSB0ZXJtw61ueS4nO3dyYXBwZXIuYXBwZW5kKG5vdGUpO30KICAgICAgICAgICAgICBjb25zdCBsaXN0PWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ29sJyk7cGxhbi5mb3JFYWNoKChzbG90LGluZGV4KT0+bGlzdC5hcHBlbmQoc2xvdEl0ZW0oc2xvdCwoc2xvdC5zZXJpZXNQb3NpdGlvbnx8aW5kZXgrMSktMSxwbGFuLGluZGV4LCgpPT5yZW5kZXJQbGFuKHRydWUpKSkpOwogICAgICAgICAgICAgIGlmKHBsYW4ubGVuZ3RoPHNlcmllc0NvdW50KXsKICAgICAgICAgICAgICAgIGNvbnN0IGFkZD1kb2N1bWVudC5j",
      "cmVhdGVFbGVtZW50KCdidXR0b24nKTthZGQudHlwZT0nYnV0dG9uJzthZGQuY2xhc3NOYW1lPSdhbHRlcm5hdGl2ZS1idG4nO2FkZC50ZXh0Q29udGVudD0nUMWZaWRhdCB0ZXJtw61uJzsKICAgICAgICAgICAgICAgIGNvbnN0IG9wdGlvbnM9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgndWwnKTtvcHRpb25zLmNsYXNzTmFtZT0nYWx0ZXJuYXRpdmUtb3B0aW9ucyc7b3B0aW9ucy5oaWRkZW49dHJ1ZTsKICAgICAgICAgICAgICAgIGFkZC5vbmNsaWNrPWFzeW5jKCk9PnsKICAgICAgICAgICAgICAgICAgaWYobmF2aWdhdGluZ3x8c2VhcmNoaW5nKXJldHVybjsKICAgICAgICAgICAgICAgICAgbmF2aWdhdGluZz10cnVlO3JlbmRlcigpO2FkZC5kaXNhYmxlZD10cnVlO29wdGlvbnMuaGlkZGVuPWZhbHNlO29wdGlvbnMucmVwbGFjZUNoaWxkcmVuKCk7CiAgICAgICAgICAgICAgICAgIGNvbnN0IG5vdGU9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnbGknKTtub3RlLnRleHRDb250ZW50PSdPdsSbxZl1amkgbW/Fvm5vc3RpIHBybyBkb3BsbsSbbsOtIHPDqXJpZeKApic7b3B0aW9ucy5hcHBlbmQobm90ZSk7CiAgICAgICAgICAgICAgICAgIGNvbnN0IGNoYW5nZXM9c3RhdGUuY2hhbmdlcyxwbGFuUmV2aXNpb249cmV2aXNpb25PZihwbGFuKSxhYm9ydD1uZXcgQWJvcnRDb250cm9sbGVyKCksdGltZXI9c2V0VGltZW91dCgoKT0+YWJvcnQuYWJvcnQoKSxUSU1FT1VUUy5zZWFyY2gpOwogICAgICAgICAgICAgICAgICBjb25zdCBjaGVja0FkZD0oKT0+e2lm",
      "KGFib3J0LnNpZ25hbC5hYm9ydGVkfHxjaGFuZ2VzIT09c3RhdGUuY2hhbmdlcyl0aHJvdyBFcnJvcignS2FsZW5kw6HFmSBzZSB6bcSbbmlsIG5lYm8gdnlwcsWhZWwgxI1hcy4gWmt1c3RlIGRvcGxuxJtuw60gem5vdnUuJyk7fTsKICAgICAgICAgICAgICAgICAgdHJ5ewogICAgICAgICAgICAgICAgICAgIGNvbnN0IGF1dGg9e2hlYWRlcnM6bmV3IEhlYWRlcnMoc3RhdGUudHJhbnNwb3J0LmhlYWRlcnMpLGNyZWRlbnRpYWxzOnN0YXRlLnRyYW5zcG9ydC5jcmVkZW50aWFsc307CiAgICAgICAgICAgICAgICAgICAgY29uc3QgbGF0ZXN0PWFycmF5T2YoYXdhaXQgcmVhZEFwaSgnaHR0cHM6Ly9hcGkuZnl6aW9uLmN6L3YxL2NhbGVuZGFyLXVzZXJzL3Jlc291cmNlcy8nLGF1dGgsYWJvcnQuc2lnbmFsKSk7Y2hlY2tBZGQoKTsKICAgICAgICAgICAgICAgICAgICBjb25zdCBhbGxvd2VkPW5ldyBTZXQobWF0Y2hlcy5tYXAocj0+ci5pZCkpOwogICAgICAgICAgICAgICAgICAgIGNvbnN0IGVsaWdpYmxlPWxhdGVzdC5maWx0ZXIocj0+YWxsb3dlZC5oYXMoci5pZCkmJiFwZXJtYW5lbnRseUhpZGRlbi5oYXMoci5pZCkmJighc2VyaWVzU2luZ2xlfHxyLmlkPT09cGxhblJlc291cmNlKSk7CiAgICAgICAgICAgICAgICAgICAgaWYoIWVsaWdpYmxlLmxlbmd0aCl0aHJvdyBFcnJvcignxb3DoWRuw70gcG92b2xlbsO9IHRlcmFwZXV0IHBybyBkb3BsbsSbbsOtLicpOwogICAgICAgICAgICAgICAgICAgIGNvbnN0IGZyZXNoPWF3YWl0IGxvYWRSYW5nZSh7",
      "ZGF0ZSxkYXlzLHJlc291cmNlSWQ6ZWxpZ2libGUubWFwKHI9PnIuaWQpLGNoZWNrOmNoZWNrQWRkLHByb2dyZXNzOigpPT57fSxnZXRFdmVudHM6KGNodW5rLGlkcyk9PnsKICAgICAgICAgICAgICAgICAgICAgIGNvbnN0IHVybD1uZXcgVVJMKCdodHRwczovL2FwaS5meXppb24uY3ovdjEvY2FsZW5kYXItdXNlcnMvZXZlbnRzLycpO3VybC5zZWFyY2hQYXJhbXMuc2V0KCdzdGFydCcsbmV3IERhdGUoY2h1bmsuZnJvbSkudG9JU09TdHJpbmcoKSk7dXJsLnNlYXJjaFBhcmFtcy5zZXQoJ2VuZCcsbmV3IERhdGUoY2h1bmsudG8pLnRvSVNPU3RyaW5nKCkpO2Zvcihjb25zdCBpZCBvZiBpZHMpdXJsLnNlYXJjaFBhcmFtcy5hcHBlbmQoJ3VzZXJfaWRzJyxpZCk7CiAgICAgICAgICAgICAgICAgICAgICByZXR1cm4gcmVhZEFwaSh1cmwsYXV0aCxhYm9ydC5zaWduYWwpOwogICAgICAgICAgICAgICAgICAgIH19KTtjaGVja0FkZCgpOwogICAgICAgICAgICAgICAgICAgIGNvbnN0IGZyZWU9ZmluZEFsbFNsb3RzKHtyZXNvdXJjZXM6ZWxpZ2libGUsZXZlbnRzOmZyZXNoLmV2ZW50cyxmcm9tOmZyZXNoLmZyb20sdG86ZnJlc2gudG8sZHVyYXRpb24scGF0aWVudFByZWZlcmVuY2VzLGluY2x1ZGVPdmVydGltZTpwcmVmZXJlbmNlcy5pbmNsdWRlT3ZlcnRpbWUsYmxvY2tpbmc6cHJlZmVyZW5jZXMsbGltaXQ6TWF0aC5tYXgoMjAwMDAsMjAwMDAqZWxpZ2libGUubGVuZ3RoKX0pOwogICAgICAgICAgICAgICAgICAgIGlmKGZyZWUubW9yZSl0aHJvdyBFcnJv",
      "cignTW/Fvm5vc3TDrSBqZSBwxZnDrWxpxaEgbW5vaG8uIFprcmHFpXRlIHJvenNhaCBobGVkw6Fuw60uJyk7CiAgICAgICAgICAgICAgICAgICAgY29uc3QgZm91bmQ9c2VyaWVzQWRkaXRpb25zKGZyZWUuc2xvdHMscGxhbixzZXJpZXNDb3VudCxmaXJzdEJlZm9yZSkuc2xpY2UoMCwxMik7CiAgICAgICAgICAgICAgICAgICAgb3B0aW9ucy5yZXBsYWNlQ2hpbGRyZW4oKTsKICAgICAgICAgICAgICAgICAgICBpZighZm91bmQubGVuZ3RoKXtub3RlLnRleHRDb250ZW50PSdQbyBwb3NsZWRuw61tIHRlcm3DrW51IHPDqXJpZSBuZW7DrSB2IHJvenNhaHUgaGxlZMOhbsOtIHZob2Ruw70gdGVybcOtbiBwb2RsZSBtb8W+bm9zdMOtIHBhY2llbnRhIGEgcyBhbGVzcG/FiCBqZWRuw61tIGNlbMO9bSB2b2xuw71tIGRuZW0gbWV6aSBuw6F2xaF0xJt2YW1pLiBQcm8gcG96ZMSbasWhw60gdGVybcOtbnkgenbEm3TFoWV0ZSByb3pzYWggYSBzcHVzxaV0ZSBub3bDqSBobGVkw6Fuw60uJztvcHRpb25zLmFwcGVuZChub3RlKTt9CiAgICAgICAgICAgICAgICAgICAgZm9yKGNvbnN0IGNhbmRpZGF0ZSBvZiBmb3VuZCl7CiAgICAgICAgICAgICAgICAgICAgICBjb25zdCBpdGVtPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2xpJyksY2hvb3NlPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2J1dHRvbicpO2Nob29zZS50eXBlPSdidXR0b24nO2Nob29zZS5jbGFzc05hbWU9J2FsdGVybmF0aXZlLWNob2ljZSc7CiAgICAgICAgICAgICAgICAgICAgICBjaG9vc2UudGV4",
      "dENvbnRlbnQ9YFDFmWlkYXQgJHtjYW5kaWRhdGUuc2VyaWVzUG9zaXRpb259LjogJHtkYXRlRm10LmZvcm1hdChjYW5kaWRhdGUuc3RhcnQpfSDCtyAke3RpbWVGbXQuZm9ybWF0KGNhbmRpZGF0ZS5zdGFydCl94oCTJHt0aW1lRm10LmZvcm1hdChjYW5kaWRhdGUuZW5kKX0gwrcgJHtjYW5kaWRhdGUudGl0bGV9YDsKICAgICAgICAgICAgICAgICAgICAgIGNob29zZS5vbmNsaWNrPSgpPT57CiAgICAgICAgICAgICAgICAgICAgICAgIGlmKG5hdmlnYXRpbmd8fHNlYXJjaGluZylyZXR1cm47CiAgICAgICAgICAgICAgICAgICAgICAgIGlmKGNhbmRpZGF0ZS5zdGFydDxEYXRlLm5vdygpfHxEYXRlLm5vdygpLWZyZXNoLmxvYWRlZD49TUFYX0FHRXx8Y2hhbmdlcyE9PXN0YXRlLmNoYW5nZXN8fHJldmlzaW9uT2YocGxhbikhPT1wbGFuUmV2aXNpb24pe25vdGUudGV4dENvbnRlbnQ9J0RhdGEgemVzdMOhcmxhIG5lYm8gc2Ugem3Em25pbCBrYWxlbmTDocWZLiBLbGlrbsSbdGUgem5vdnUgbmEgUMWZaWRhdCB0ZXJtw61uLic7b3B0aW9ucy5wcmVwZW5kKG5vdGUpO3JldHVybjt9CiAgICAgICAgICAgICAgICAgICAgICAgIGlmKCFzZXJpZXNBZGRpdGlvbnMoW2NhbmRpZGF0ZV0scGxhbixzZXJpZXNDb3VudCxmaXJzdEJlZm9yZSkuc29tZShzPT5zLnNlcmllc1Bvc2l0aW9uPT09Y2FuZGlkYXRlLnNlcmllc1Bvc2l0aW9uKSlyZXR1cm47CiAgICAgICAgICAgICAgICAgICAgICAgIHBsYW4ucHVzaChjYW5kaWRhdGUpO3BsYW4uc29ydCgoYSxiKT0+YS5z",
      "dGFydC1iLnN0YXJ0KTtwbGFuLmZvckVhY2goKHNsb3QsaW5kZXgpPT57c2xvdC5zZXJpZXNQb3NpdGlvbj1pbmRleCsxO30pO3RvdWNoUGxhbihwbGFuKTtyZW5kZXJQbGFuKHRydWUpOwogICAgICAgICAgICAgICAgICAgICAgICBlbCgnbmF2aWdhdGlvbicpLnRleHRDb250ZW50PSdUZXJtw61uIHDFmWlkw6FuIGRvIG7DoXZyaHUgc8OpcmllLiBaYXTDrW0gbmVuw60gcmV6ZXJ2b3ZhbsO9Lic7CiAgICAgICAgICAgICAgICAgICAgICB9OwogICAgICAgICAgICAgICAgICAgICAgaXRlbS5hcHBlbmQoY2hvb3NlKTtvcHRpb25zLmFwcGVuZChpdGVtKTsKICAgICAgICAgICAgICAgICAgICB9CiAgICAgICAgICAgICAgICAgIH1jYXRjaChlKXtvcHRpb25zLnJlcGxhY2VDaGlsZHJlbigpO25vdGUudGV4dENvbnRlbnQ9J0RvcGxuxJtuw60gbmVsemUgb3bEm8WZaXQ6ICcrZS5tZXNzYWdlO29wdGlvbnMuYXBwZW5kKG5vdGUpO30KICAgICAgICAgICAgICAgICAgZmluYWxseXtjbGVhclRpbWVvdXQodGltZXIpO25hdmlnYXRpbmc9ZmFsc2U7YWRkLmRpc2FibGVkPWZhbHNlO3JlbmRlcigpO30KICAgICAgICAgICAgICAgIH07CiAgICAgICAgICAgICAgICB3cmFwcGVyLmFwcGVuZChhZGQpO3dyYXBwZXIuYXBwZW5kKG9wdGlvbnMpOwogICAgICAgICAgICAgIH0KICAgICAgICAgICAgICB3cmFwcGVyLmFwcGVuZChsaXN0KTsKICAgICAgICAgICAgICBpZihlZGl0ZWQpewogICAgICAgICAgICAgICAgY29uc3QgY29tcGxldGU9ZGlzcGxheWVkUGxhbnMu",
      "ZmlsdGVyKHA9PnBsYW5TdGF0dXNlcy5nZXQocCkoKS5jb21wbGV0ZSkubGVuZ3RoOwogICAgICAgICAgICAgICAgZWwoJ21lc3NhZ2UnKS50ZXh0Q29udGVudD1gTsOhdnJoeSBydcSNbsSbIHVwcmF2ZW55IMK3IGtvbXBsZXRuw60gc8OpcmllOiAke2NvbXBsZXRlfSwgbmXDunBsbsOpOiAke2Rpc3BsYXllZFBsYW5zLmxlbmd0aC1jb21wbGV0ZX0uIE9kZWJyYW7DqSB0ZXJtw61ueSBzZSBhdXRvbWF0aWNreSBuZWRvcGzFiHVqw60uYDsKICAgICAgICAgICAgICB9CiAgICAgICAgICAgIH07CiAgICAgICAgICAgIHJlbmRlclBsYW4oKTtlbCgncmVzdWx0cycpLmFwcGVuZCh3cmFwcGVyKTsKICAgICAgICAgIH0KICAgICAgICB9ZWxzZXsKICAgICAgICAgIGNvbnN0IGRheUZtdD1uZXcgSW50bC5EYXRlVGltZUZvcm1hdCgnY3MtQ1onLHt0aW1lWm9uZTpaT05FLHdlZWtkYXk6J2xvbmcnLGRheTonbnVtZXJpYycsbW9udGg6J251bWVyaWMnLHllYXI6J251bWVyaWMnfSk7CiAgICAgICAgICBmb3IoY29uc3QgZ3JvdXAgb2YgZ3JvdXBTbG90c0J5RGF5KHJlc3VsdC5zbG90cykpewogICAgICAgICAgICBjb25zdCB3cmFwcGVyPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2xpJyk7d3JhcHBlci5jbGFzc05hbWU9J2RheS1ncm91cCc7CiAgICAgICAgICAgIGNvbnN0IGRldGFpbHM9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnZGV0YWlscycpO2RldGFpbHMuY2xhc3NOYW1lPSdkYXktcmVzdWx0JzsKICAgICAgICAgICAgY29uc3Qgc3VtbWFyeT1kb2N1bWVu",
      "dC5jcmVhdGVFbGVtZW50KCdzdW1tYXJ5JyksaGVhZGluZz1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdzcGFuJyk7aGVhZGluZy5jbGFzc05hbWU9J2RheS10aXRsZSc7CiAgICAgICAgICAgIGNvbnN0IGxhYmVsPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3NwYW4nKSxjaGV2cm9uPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3NwYW4nKTtjaGV2cm9uLmNsYXNzTmFtZT0nZGF5LWNoZXZyb24nO2NoZXZyb24udGV4dENvbnRlbnQ9J+KWtic7Y2hldnJvbi5zZXRBdHRyaWJ1dGUoJ2FyaWEtaGlkZGVuJywndHJ1ZScpOwogICAgICAgICAgICBjb25zdCBkYXk9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnc3Ryb25nJyk7ZGF5LnRleHRDb250ZW50PWRheUZtdC5mb3JtYXQoZ3JvdXAuc2xvdHNbMF0uc3RhcnQpO2xhYmVsLmFwcGVuZChjaGV2cm9uKTtsYWJlbC5hcHBlbmQoZGF5KTsKICAgICAgICAgICAgY29uc3QgY291bnQ9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnc3BhbicpO2NvdW50LmNsYXNzTmFtZT0nZGF5LWNvdW50Jztjb3VudC50ZXh0Q29udGVudD1gTW/Fvm5vc3RpOiAke2dyb3VwLnNsb3RzLmxlbmd0aH1gOwogICAgICAgICAgICBoZWFkaW5nLmFwcGVuZChsYWJlbCk7aGVhZGluZy5hcHBlbmQoY291bnQpOwogICAgICAgICAgICBjb25zdCBwcmV2aWV3PWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3NwYW4nKTtwcmV2aWV3LmNsYXNzTmFtZT0nZGF5LXByZXZpZXcnOwogICAgICAgICAgICBwcmV2aWV3LnRleHRDb250ZW50PWdyb3VwLnByZXZp",
      "ZXcubWFwKHQ9PnRpbWVGbXQuZm9ybWF0KHQpKS5qb2luKCcgwrcgJykrKGdyb3VwLm1vcmVUaW1lcz9gIMK3ICske2dyb3VwLm1vcmVUaW1lc30gZGFsxaHDrWNoIMSNYXPFr2A6JycpKyhncm91cC50aGVyYXBpc3RDb3VudD4xP2AgwrcgVGVyYXBldXRpOiAke2dyb3VwLnRoZXJhcGlzdENvdW50fWA6JycpOwogICAgICAgICAgICBzdW1tYXJ5LmFwcGVuZChoZWFkaW5nKTtzdW1tYXJ5LmFwcGVuZChwcmV2aWV3KTtkZXRhaWxzLmFwcGVuZChzdW1tYXJ5KTsKICAgICAgICAgICAgbGV0IHBvcHVsYXRlZD1mYWxzZTsKICAgICAgICAgICAgZGV0YWlscy5vbnRvZ2dsZT0oKT0+ewogICAgICAgICAgICAgIGlmKCFkZXRhaWxzLm9wZW58fHBvcHVsYXRlZClyZXR1cm47CiAgICAgICAgICAgICAgY29uc3QgbGlzdD1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCd1bCcpO2xpc3QuY2xhc3NOYW1lPSdkYXktb3B0aW9ucyc7CiAgICAgICAgICAgICAgZm9yKGNvbnN0IHNsb3Qgb2YgZ3JvdXAuc2xvdHMpbGlzdC5hcHBlbmQoc2xvdEl0ZW0oc2xvdCkpOwogICAgICAgICAgICAgIGRldGFpbHMuYXBwZW5kKGxpc3QpO3BvcHVsYXRlZD10cnVlOwogICAgICAgICAgICB9OwogICAgICAgICAgICB3cmFwcGVyLmFwcGVuZChkZXRhaWxzKTtlbCgncmVzdWx0cycpLmFwcGVuZCh3cmFwcGVyKTsKICAgICAgICAgIH0KICAgICAgICB9CiAgICAgICAgY29uc3QgZGF0ZUZtdEZ1bGwgPSBuZXcgSW50bC5EYXRlVGltZUZvcm1hdCgnY3MtQ1onLCB7IHRpbWVab25lOiBaT05F",
      "LCBkYXRlU3R5bGU6ICdzaG9ydCcgfSk7CiAgICAgICAgY29uc3QgcmFuZ2VUZXh0ID0gYCR7ZGF0ZUZtdEZ1bGwuZm9ybWF0KGJhdGNoLmZyb20pfeKAkyR7ZGF0ZUZtdEZ1bGwuZm9ybWF0KGxvY2FsTXMoYWRkRGF5cyhkYXRlLCBkYXlzIC0gMSksICcxMjowMDowMCcpKX1gOwogICAgICAgIGVsKCdtZXNzYWdlJykudGV4dENvbnRlbnQgPSBgJHtyYW5nZVRleHR9IMK3ICR7ZGF5c30gZG7DrSBvdsSbxZllbm8uICR7Zmlyc3RCZWZvcmU9PT1JbmZpbml0eT8nJzpgUHJ2bsOtIG7DoXbFoXTEm3ZhIGRvIDQwIGRuw60gb2QgdnlzdGF2ZW7DrSBGVCBwb3VrYXp1ICgke2VsKCd2b3VjaGVyLWlzc3VlZCcpLnZhbHVlfSkuIGB9YCArIChzZXJpZXNFbmFibGVkPwogICAgICAgICAgKHNlcmllc1Jlc3VsdC5wbGFucy5sZW5ndGg/YE5hbGV6ZW5vICR7c2VyaWVzUmVzdWx0LnBsYW5zLmxlbmd0aH0gbsOhdnJoxa8ga29tcGxldG7DrSBzw6lyaWUgcG8gJHtzZXJpZXNDb3VudH0gdGVybcOtbmVjaC4gTWV6aSBuw6F2xaF0xJt2YW1pIGFsZXNwb8WIIGplZGVuIGNlbMO9IHZvbG7DvSBkZW4uIEtsaWtudXTDrSBwb3V6ZSBvdGV2xZllIGthbGVuZMOhxZkuYDoKICAgICAgICAgICAgYEtvbXBsZXRuw60gc8OpcmllIG5lbmFsZXplbmEuIFpvYnJhenVqaSAke3Nlcmllc1Jlc3VsdC5wYXJ0aWFsUGxhbnMubGVuZ3RofSBuZcO6cGxuw71jaCB2YXJpYW50OyBuZWpsZXDFocOtIG3DoSAke3Nlcmllc1Jlc3VsdC5hdmFpbGFibGVDb3VudH0vJHtzZXJpZXNDb3VudH0g",
      "dGVybcOtbsWvJHtzZXJpZXNTaW5nbGU/JyB1IGplZG5vaG8gdGVyYXBldXRhJzonJ30uIE1lemkgbsOhdsWhdMSbdmFtaSBhbGVzcG/FiCBqZWRlbiBjZWzDvSB2b2xuw70gZGVuLiBadsSbdMWhZXRlIHJvenNhaCBuZWJvIHVwcmF2dGUgemFkw6Fuw60uYCk6CiAgICAgICAgICAocmVzdWx0LnNsb3RzLmxlbmd0aCA/CiAgICAgICAgICBgJHtyZXN1bHQuc2xvdHMubGVuZ3RofSBtb8W+bm9zdMOtJHtyZXN1bHQubW9yZSA/ICcgKHpvYnJhemVubyBwcnZuw61jaCAxMCAwMDApJyA6ICcnfS4gS2xpa251dMOtbSBuYSBkZW4gcm96YmFsw610ZSDEjWFzeS4gUMWZZWQgcG91xb5pdMOtbSBwb3Jvdm5lanRlIHMga2FsZW5kw6HFmWVtLmAgOiAnTmVieWwgbmFsZXplbiB2b2xuw70gdGVybcOtbi4nKSk7CiAgICAgIH0gY2F0Y2ggKGUpIHsKICAgICAgICBjbGVhcigpOyByZXN1bHRMb2FkZWQgPSBudWxsOwogICAgICAgIGVsKCdtZXNzYWdlJykudGV4dENvbnRlbnQgPSBgSGxlZMOhbsOtIHphc3RhdmVubzogJHtzaWduYWwuYWJvcnRlZCA/ICdacnXFoWVubywgdnlwcsWhZWwgxI1hcyBuYcSNw610w6Fuw60gbmVibyBzZSB6bcSbbmlsIGthbGVuZMOhxZkuIFNwdXPFpXRlIGhsZWTDoW7DrSB6bm92dS4nIDogZS5tZXNzYWdlfWA7CiAgICAgIH0gZmluYWxseSB7IGNsZWFyVGltZW91dCh0aW1lb3V0KTsgc2VhcmNoaW5nID0gZmFsc2U7IGNvbnRyb2xsZXIgPSBudWxsOyByZW5kZXIoKTsgfQogICAgfTsKICAgIGNvbnN0IGRyYWZ0S2V5PSgpPT4gJ2Z5emlv",
      "bi1wbHVzLXNlYXJjaC1kcmFmdC12MTonKyAocGF0aWVudENhcmRLZXkobG9jYXRpb24ucGF0aG5hbWUpfHwnY2FsZW5kYXInKTsKICAgIGZ1bmN0aW9uIHZhbGlkYXRlU2VhcmNoRHJhZnQoZHJhZnQpewogICAgICBpZighZHJhZnR8fGRyYWZ0LnNjaGVtYSE9PTF8fHR5cGVvZiBkcmFmdC5zZWxlY3RlZCE9PSdzdHJpbmcnfHwhZHJhZnQuc2VsZWN0ZWR8fCFBcnJheS5pc0FycmF5KGRyYWZ0LmV4Y2x1ZGVkKXx8ZHJhZnQuZXhjbHVkZWQubGVuZ3RoPjEwMDB8fGRyYWZ0LmV4Y2x1ZGVkLnNvbWUoaWQ9PnR5cGVvZiBpZCE9PSdzdHJpbmcnfHwhaWQpKXRocm93IEVycm9yKCdVbG/FvmVuw6kgemFkw6Fuw60gbmVuw60gcGxhdG7DqS4nKTsKICAgICAgY29uc3QgdmFsaWREYXRlPWRhdGU9PnR5cGVvZiBkYXRlPT09J3N0cmluZycmJi9eXGR7NH0tXGR7Mn0tXGR7Mn0kLy50ZXN0KGRhdGUpJiZOdW1iZXIuaXNGaW5pdGUoRGF0ZS5wYXJzZShkYXRlKydUMTI6MDA6MDBaJykpJiZuZXcgRGF0ZShkYXRlKydUMTI6MDA6MDBaJykudG9JU09TdHJpbmcoKS5zbGljZSgwLDEwKT09PWRhdGU7CiAgICAgIGlmKCF2YWxpZERhdGUoZHJhZnQuZnJvbSl8fHR5cGVvZiBkcmFmdC52b3VjaGVyIT09J3N0cmluZyd8fGRyYWZ0LnZvdWNoZXIhPT0nJyYmIXZhbGlkRGF0ZShkcmFmdC52b3VjaGVyKSl0aHJvdyBFcnJvcignVWxvxb5lbsOpIHphZMOhbsOtIG9ic2FodWplIG5lcGxhdG7DqSBkYXR1bS4nKTsKICAgICAgY29uc3Qgc2V0dGluZ3M9dmFsaWRhdGVQcmVmZXJl",
      "bmNlcyhkcmFmdC5zZXR0aW5ncyk7CiAgICAgIGNvbnN0IHBhdGllbnQ9dmFsaWRhdGVQYXRpZW50UHJlZmVyZW5jZXMoZHJhZnQucGF0aWVudCk7CiAgICAgIHJldHVybiB7Li4uZHJhZnQsc2V0dGluZ3MscGF0aWVudH07CiAgICB9CiAgICBmdW5jdGlvbiByZW1lbWJlclNlYXJjaERyYWZ0KCl7CiAgICAgIHRyeXsKICAgICAgICBjb25zdCBkcmFmdD12YWxpZGF0ZVNlYXJjaERyYWZ0KHtzY2hlbWE6MSxzZWxlY3RlZDplbCgndGhlcmFwaXN0JykudmFsdWV8fHJlbWVtYmVyZWRUaGVyYXBpc3QsZXhjbHVkZWQ6Wy4uLmV4Y2x1ZGVkXSxmcm9tOmVsKCdmcm9tJykudmFsdWUsdm91Y2hlcjplbCgndm91Y2hlci1pc3N1ZWQnKS52YWx1ZSwKICAgICAgICAgIHNldHRpbmdzOntkdXJhdGlvbjpOdW1iZXIoZWwoJ2R1cmF0aW9uJykudmFsdWUpLGRheXM6TnVtYmVyKGVsKCdkYXlzJykudmFsdWUpLHNlcmllc01vZHVsZTpwcmVmZXJlbmNlcy5zZXJpZXNNb2R1bGUsaW5jbHVkZU92ZXJ0aW1lOnByZWZlcmVuY2VzLmluY2x1ZGVPdmVydGltZSxmaXJzdFdpdGhpbjQwOmVsKCdmaXJzdC13aXRoaW40MCcpLmNoZWNrZWQsc2VyaWVzQ291bnQ6TnVtYmVyKGVsKCdzZXJpZXMtY291bnQnKS52YWx1ZSksc2VyaWVzU2luZ2xlOmVsKCdzZXJpZXMtc2luZ2xlJykuY2hlY2tlZH0scGF0aWVudDpyZWFkUGF0aWVudFByZWZlcmVuY2VzKCl9KTsKICAgICAgICBzZXNzaW9uU3RvcmFnZS5zZXRJdGVtKGRyYWZ0S2V5KCksSlNPTi5zdHJpbmdpZnkoZHJhZnQpKTsKICAg",
      "ICAgfWNhdGNoKF8pey8qIELEm2hlbSByb3plcHNhbsOpaG8gbmVibyBuZXBsYXRuw6lobyB2c3R1cHUgemFjaG92YXQgcG9zbGVkbsOtIHBsYXRuw6kgemFkw6Fuw60uICovfQogICAgfQogICAgZWwoJ3Jlc3RvcmUtc2VhcmNoJykub25jbGljaz0oKT0+ewogICAgICBpZihzZWFyY2hpbmd8fG5hdmlnYXRpbmcpcmV0dXJuOwogICAgICB0cnl7CiAgICAgICAgY29uc3QgcmF3PXNlc3Npb25TdG9yYWdlLmdldEl0ZW0oZHJhZnRLZXkoKSk7CiAgICAgICAgaWYoIXJhdyl7ZWwoJ25hdmlnYXRpb24nKS50ZXh0Q29udGVudD0nUHJvIHR1dG8ga2FydHUgemF0w61tIG5lbsOtIHVsb8W+ZW7DqSB6YWTDoW7DrS4gTmFzdGF2dGUgaGxlZMOhbsOtOyDDumRhamUgc2UgdWNob3ZhasOtIHBybyBvYm5vdmVuw60gcG8gcmVmcmVzaGkuJztyZXR1cm47fQogICAgICAgIGNvbnN0IGRyYWZ0PXZhbGlkYXRlU2VhcmNoRHJhZnQoSlNPTi5wYXJzZShyYXcpKTsKICAgICAgICBpZighc3RhdGUucmVzb3VyY2VzKXRocm93IEVycm9yKCdOZWpwcnZlIG90ZXbFmWV0ZSBrYWxlbmTDocWZIGEgbmHEjXTEm3RlIHRlcmFwZXV0eS4nKTsKICAgICAgICBpZihkcmFmdC5zZWxlY3RlZCE9PSdfX2FsbF9fJyYmKCFzdGF0ZS5yZXNvdXJjZXMuc29tZShyPT5yLmlkPT09ZHJhZnQuc2VsZWN0ZWQpfHxwZXJtYW5lbnRseUhpZGRlbi5oYXMoZHJhZnQuc2VsZWN0ZWQpKSl0aHJvdyBFcnJvcignUMWvdm9kbsOtIHRlcmFwZXV0IG5lbsOtIGRvc3R1cG7DvS4gWmtvbnRyb2x1anRlIHNl",
      "em5hbSB0ZXJhcGV1dMWvLicpOwogICAgICAgIGNvbnN0IGtleXM9WydkdXJhdGlvbicsJ2RheXMnLCdzZXJpZXNNb2R1bGUnLCdpbmNsdWRlT3ZlcnRpbWUnLCdmaXJzdFdpdGhpbjQwJywnc2VyaWVzQ291bnQnLCdzZXJpZXNTaW5nbGUnXTsKICAgICAgICBwcmVmZXJlbmNlcz12YWxpZGF0ZVByZWZlcmVuY2VzKHsuLi5wcmVmZXJlbmNlcywuLi5PYmplY3QuZnJvbUVudHJpZXMoa2V5cy5tYXAoa2V5PT5ba2V5LGRyYWZ0LnNldHRpbmdzW2tleV1dKSl9KTsKICAgICAgICBleGNsdWRlZC5jbGVhcigpO2RyYWZ0LmV4Y2x1ZGVkLmZvckVhY2goaWQ9PmV4Y2x1ZGVkLmFkZChpZCkpO3JlbWVtYmVyZWRUaGVyYXBpc3Q9ZHJhZnQuc2VsZWN0ZWQ7c2VsZWN0aW9uS2V5PW51bGw7CiAgICAgICAgc3luY1ByZWZlcmVuY2VDb250cm9scygpO2VsKCdkdXJhdGlvbicpLnZhbHVlPVN0cmluZyhkcmFmdC5zZXR0aW5ncy5kdXJhdGlvbik7ZWwoJ2Zyb20nKS52YWx1ZT1kcmFmdC5mcm9tO2VsKCd2b3VjaGVyLWlzc3VlZCcpLnZhbHVlPWRyYWZ0LnZvdWNoZXI7CiAgICAgICAgdm91Y2hlclBhdGllbnRJZD1wYXRpZW50Q2FyZEtleShsb2NhdGlvbi5wYXRobmFtZSk7CiAgICAgICAgZm9yKGNvbnN0IFtkYXksaW5wdXRdIG9mIHBhdGllbnREYXlzKWlucHV0LmNoZWNrZWQ9ZHJhZnQucGF0aWVudC5kYXlzLmluY2x1ZGVzKGRheSk7CiAgICAgICAgZWwoJ3BhdGllbnQtZnJvbScpLnZhbHVlPWRyYWZ0LnBhdGllbnQuZnJvbTtlbCgncGF0aWVudC10bycpLnZhbHVl",
      "PWRyYWZ0LnBhdGllbnQudG87CiAgICAgICAgY2xlYXIoKTtyZXN1bHRMb2FkZWQ9bnVsbDtyZW5kZXIoKTtlbCgndGhlcmFwaXN0JykudmFsdWU9ZHJhZnQuc2VsZWN0ZWQ7cmVuZGVyKCk7c2F2ZVRoZXJhcGlzdFNlbGVjdGlvbigpO3BlcnNpc3RQcmVmZXJlbmNlcygpOwogICAgICAgIGVsKCduYXZpZ2F0aW9uJykudGV4dENvbnRlbnQ9J1Bvc2xlZG7DrSBuYXN0YXZlbsOhIGRhdGEgb2Jub3ZlbmEuIEtsaWtuxJt0ZSBuYSBOYWrDrXQgdGVybcOtbnkgcHJvIGFrdHXDoWxuw60gZG9zdHVwbm9zdC4nOwogICAgICB9Y2F0Y2goZSl7ZWwoJ25hdmlnYXRpb24nKS50ZXh0Q29udGVudD0nWmFkw6Fuw60gbmVsemUgb2Jub3ZpdDogJytlLm1lc3NhZ2U7fQogICAgfTsKICAgIGNvbnN0IGRyYWZ0SW5wdXRzPW5ldyBTZXQoWyd0aGVyYXBpc3QnLCdkdXJhdGlvbicsJ2Zyb20nLCdkYXlzJywnZmlyc3Qtd2l0aGluNDAnLCd2b3VjaGVyLWlzc3VlZCcsJ3Nlcmllcy1jb3VudCcsJ3Nlcmllcy1zaW5nbGUnLCdwYXRpZW50LWZyb20nLCdwYXRpZW50LXRvJywncGx1cy1zZXJpZXNNb2R1bGUnLCdwbHVzLWluY2x1ZGVPdmVydGltZScsJ3BsdXMtZHVyYXRpb24nXSk7CiAgICBjb25zdCByZW1lbWJlckRyYWZ0RXZlbnQ9ZT0+e2lmKGRyYWZ0SW5wdXRzLmhhcyhlLnRhcmdldC5pZCl8fFsuLi5wYXRpZW50RGF5cy52YWx1ZXMoKV0uaW5jbHVkZXMoZS50YXJnZXQpKXJlbWVtYmVyU2VhcmNoRHJhZnQoKTt9OwogICAgZm9yKGNvbnN0IHN1cmZhY2Ugb2YgW3Jvb3Qs",
      "c2V0dGluZ3NSb290XSlmb3IoY29uc3QgdHlwZSBvZiBbJ2lucHV0JywnY2hhbmdlJ10pc3VyZmFjZS5hZGRFdmVudExpc3RlbmVyKHR5cGUscmVtZW1iZXJEcmFmdEV2ZW50KTsKICAgIGZvcihjb25zdCBpZCBvZiBbJ3NlbGVjdC1hbGwnLCdzZWxlY3Qtbm9uZSddKWVsKGlkKS5hZGRFdmVudExpc3RlbmVyKCdjbGljaycscmVtZW1iZXJTZWFyY2hEcmFmdCk7CiAgICBlbCgndGhlcmFwaXN0LWxpc3QnKS5hZGRFdmVudExpc3RlbmVyKCdjaGFuZ2UnLHJlbWVtYmVyU2VhcmNoRHJhZnQpOwogICAgZWwoJ3NlYXJjaCcpLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJyxyZW1lbWJlclNlYXJjaERyYWZ0KTsKICAgIHJlbmRlcigpOyBzZXRJbnRlcnZhbChyZW5kZXIsIDEwMDApOwogIH0KICBpZiAoZG9jdW1lbnQucmVhZHlTdGF0ZSA9PT0gJ2xvYWRpbmcnKSBkb2N1bWVudC5hZGRFdmVudExpc3RlbmVyKCdET01Db250ZW50TG9hZGVkJywgbW91bnQsIHsgb25jZTogdHJ1ZSB9KTsgZWxzZSBtb3VudCgpOwp9KSgpOwoKLy8gVHJlYXRtZW50IHJlcG9ydCBjbGVhbnVwIGFuZCBjb21wYWN0IHByaW50aW5nLiBFZGl0b3IgY2xlYW51cCBlbWl0cyB0aGUKLy8gbmF0aXZlIGlucHV0IGV2ZW50OyBzYXZpbmcvc2VuZGluZyByZW1haW5zIGFuIGV4cGxpY2l0IGFjdGlvbiBpbiBGeXppb24uCigoKSA9PiB7CiAgJ3VzZSBzdHJpY3QnOwogIGlmKHR5cGVvZiB3aW5kb3c9PT0ndW5kZWZpbmVkJ3x8d2luZG93Ll9fZnl6aW9uQ29tcGFjdFJlcG9ydEluc3RhbGxlZCly",
      "ZXR1cm47CiAgd2luZG93Ll9fZnl6aW9uQ29tcGFjdFJlcG9ydEluc3RhbGxlZD10cnVlOwogIGNvbnN0IEtFWT0nZnl6aW9uLXBsdXMtcmVwb3J0LXByaW50LXYxJyxyZWNvcmRzPW5ldyBNYXAoKTsKICBjb25zdCBjbGVhbj10ZXh0PT5TdHJpbmcodGV4dHx8JycpLm5vcm1hbGl6ZSgnTkZEJykucmVwbGFjZSgvW1x1MDMwMC1cdTAzNmZdL2csJycpLnRvTG93ZXJDYXNlKCkucmVwbGFjZSgvXHMrL2csJyAnKS50cmltKCk7CiAgbGV0IHNldHRpbmdzPXtlbmFibGVkOnRydWUsc2l6ZToxMC41LGNsZWFuRWRpdG9yOnRydWV9LG1vZHVsZUNvbnRyb2w9bnVsbCxjbGVhbnVwQ29udHJvbD1udWxsOwogIHRyeXtjb25zdCBzYXZlZD1KU09OLnBhcnNlKGxvY2FsU3RvcmFnZS5nZXRJdGVtKEtFWSl8fCdudWxsJyk7aWYoc2F2ZWQmJnR5cGVvZiBzYXZlZC5lbmFibGVkPT09J2Jvb2xlYW4nJiZbOSw5LjUsMTAsMTAuNSwxMSwxMl0uaW5jbHVkZXMoc2F2ZWQuc2l6ZSkpc2V0dGluZ3M9e2VuYWJsZWQ6c2F2ZWQuZW5hYmxlZCxzaXplOnNhdmVkLnNpemUsY2xlYW5FZGl0b3I6c2F2ZWQuY2xlYW5FZGl0b3IhPT1mYWxzZX07fWNhdGNoKF8pe30KICB3aW5kb3cuYWRkRXZlbnRMaXN0ZW5lcignZnl6aW9uLXBsdXMtbW9kdWxlLXNldHRpbmdzLWltcG9ydGVkJywoKT0+ewogICAgdHJ5e2NvbnN0IHZhbHVlPUpTT04ucGFyc2UobG9jYWxTdG9yYWdlLmdldEl0ZW0oS0VZKXx8J251bGwnKTtpZih2YWx1ZSYmdHlwZW9mIHZhbHVlLmVuYWJsZWQ9PT0nYm9vbGVhbicm",
      "Jls5LDkuNSwxMCwxMC41LDExLDEyXS5pbmNsdWRlcyh2YWx1ZS5zaXplKSYmdHlwZW9mIHZhbHVlLmNsZWFuRWRpdG9yPT09J2Jvb2xlYW4nKXtzZXR0aW5ncz12YWx1ZTtzYXZlKCk7c2NoZWR1bGUoKTt9fWNhdGNoKF8pe30KICB9KTsKICBjb25zdCB0ZXh0T2Y9YnV0dG9uPT57Y29uc3QgY29weT1idXR0b24uY2xvbmVOb2RlKHRydWUpO2NvcHkucXVlcnlTZWxlY3RvckFsbCgnaSxzdmcsLnEtaWNvbicpLmZvckVhY2gobm9kZT0+bm9kZS5yZW1vdmUoKSk7cmV0dXJuIGNsZWFuKGNvcHkudGV4dENvbnRlbnQpO307CiAgZnVuY3Rpb24gc2F2ZSgpe3RyeXtsb2NhbFN0b3JhZ2Uuc2V0SXRlbShLRVksSlNPTi5zdHJpbmdpZnkoc2V0dGluZ3MpKTt9Y2F0Y2goXyl7fWlmKG1vZHVsZUNvbnRyb2wpbW9kdWxlQ29udHJvbC5jaGVja2VkPXNldHRpbmdzLmVuYWJsZWQ7aWYoY2xlYW51cENvbnRyb2wpY2xlYW51cENvbnRyb2wuY2hlY2tlZD1zZXR0aW5ncy5jbGVhbkVkaXRvcjtmb3IoY29uc3QgciBvZiByZWNvcmRzLnZhbHVlcygpKXtyLmVuYWJsZWQuY2hlY2tlZD1zZXR0aW5ncy5lbmFibGVkO3Iuc2l6ZS52YWx1ZT1TdHJpbmcoc2V0dGluZ3Muc2l6ZSk7ci5jbGVhbmVyLmNoZWNrZWQ9c2V0dGluZ3MuY2xlYW5FZGl0b3I7fX0KICBmdW5jdGlvbiByZXBvcnRMaW5lcyhyb290KXsKICAgIGNvbnN0IGxpbmVzPVtdO2xldCBwYXJ0cz1bXTsKICAgIGNvbnN0IGZpbmlzaD1icj0+e2lmKHBhcnRzLmxlbmd0aClsaW5lcy5wdXNoKHtwYXJ0cyx0ZXh0OnBh",
      "cnRzLm1hcChwYXJ0PT5wYXJ0Lm5vZGUuZGF0YS5zbGljZShwYXJ0LnN0YXJ0LHBhcnQuZW5kKSkuam9pbignJyksYnJ9KTtwYXJ0cz1bXTt9OwogICAgY29uc3QgYmxvY2s9bmV3IFNldChbJ1AnLCdESVYnLCdMSScsJ0gxJywnSDInLCdIMycsJ0g0JywnSDUnLCdINicsJ1RSJywnQkxPQ0tRVU9URScsJ1NFQ1RJT04nLCdIRUFERVInXSk7CiAgICBmdW5jdGlvbiB2aXNpdChub2RlKXsKICAgICAgaWYobm9kZS5ub2RlVHlwZT09PTMpe2xldCBzdGFydD0wO2NvbnN0IHZhbHVlPW5vZGUuZGF0YTtmb3IobGV0IGk9MDtpPD12YWx1ZS5sZW5ndGg7aSsrKWlmKGk9PT12YWx1ZS5sZW5ndGh8fHZhbHVlW2ldPT09J1xuJyl7aWYoaT5zdGFydClwYXJ0cy5wdXNoKHtub2RlLHN0YXJ0LGVuZDppfSk7aWYoaTx2YWx1ZS5sZW5ndGgpZmluaXNoKG51bGwpO3N0YXJ0PWkrMTt9cmV0dXJuO30KICAgICAgaWYobm9kZS5ub2RlVHlwZSE9PTEpcmV0dXJuO2lmKG5vZGUudGFnTmFtZT09PSdCUicpe2ZpbmlzaChub2RlKTtyZXR1cm47fQogICAgICBpZihibG9jay5oYXMobm9kZS50YWdOYW1lKSlmaW5pc2gobnVsbCk7CiAgICAgIGZvcihjb25zdCBjaGlsZCBvZiBub2RlLmNoaWxkTm9kZXMpdmlzaXQoY2hpbGQpOwogICAgICBpZihibG9jay5oYXMobm9kZS50YWdOYW1lKSlmaW5pc2gobnVsbCk7CiAgICB9CiAgICBmb3IoY29uc3Qgbm9kZSBvZiByb290LmNoaWxkTm9kZXMpdmlzaXQobm9kZSk7ZmluaXNoKG51bGwpO3JldHVybiBsaW5lczsKICB9CiAgZnVuY3Rp",
      "b24gcHJ1bmVFbXB0eShyb290KXtmb3IoY29uc3Qgbm9kZSBvZiBbLi4ucm9vdC5xdWVyeVNlbGVjdG9yQWxsKCdwLGRpdixzcGFuLHN0cm9uZyxiLGVtLGksbGknKV0ucmV2ZXJzZSgpKWlmKCFjbGVhbihub2RlLnRleHRDb250ZW50KSYmIW5vZGUucXVlcnlTZWxlY3RvcignaW1nLHN2ZyxjYW52YXMsdGFibGUsaHInKSlub2RlLnJlbW92ZSgpO30KICBmdW5jdGlvbiByZW1vdmVWaXNpdFNjaGVkdWxlKGNvcHkpewogICAgY29uc3QgaGVhZGluZz10ZXh0PT4vXih0ZXJtaW55KD86IG5hdnN0ZXZ8IHRlcmFwaWl8IG9zZXRyZW5pKT98cHJlaGxlZCAoPzp0ZXJtaW51fG5hdnN0ZXYpfGRhdGEgbmF2c3RldnxuYXZzdGV2eSlbOi5dPyQvLnRlc3QoY2xlYW4odGV4dCkpOwogICAgY29uc3Qgb25seURhdGVzPXRleHQ9PnsKICAgICAgbGV0IHZhbHVlPWNsZWFuKHRleHQpO2lmKCEvKD86XGR7MSwyfVwuXHMqXGR7MSwyfVwufFxkezR9LVxkezJ9LVxkezJ9KS8udGVzdCh2YWx1ZSkpcmV0dXJuIGZhbHNlOwogICAgICB2YWx1ZT12YWx1ZS5yZXBsYWNlKC9cZHs0fS1cZHsyfS1cZHsyfXxcZHsxLDJ9XC5ccypcZHsxLDJ9XC4oPzpccypcZHs0fSk/fFxkezEsMn06XGR7Mn0vZywnJykucmVwbGFjZSgvXGIoPzpwb25kZWxpfHV0ZXJ5fHN0cmVkYXxjdHZydGVrfHBhdGVrfHNvYm90YXxuZWRlbGV8cG98dXR8c3R8Y3R8cGF8c298bmV8dnxob2R8aG9kaW4pXGIvZywnJyk7CiAgICAgIHJldHVybiAvXltccyw7fOKAosK3KClcW1xdXC3igJPigJRdKiQvLnRlc3Qo",
      "dmFsdWUpOwogICAgfTsKICAgIGNvbnN0IHByZXZpb3VzSGVhZGluZz1ub2RlPT57bGV0IHA9bm9kZS5wcmV2aW91c0VsZW1lbnRTaWJsaW5nO3doaWxlKHAmJiFjbGVhbihwLnRleHRDb250ZW50KSYmIXAucXVlcnlTZWxlY3RvcignaW1nLHRhYmxlJykpe2NvbnN0IG9sZD1wO3A9cC5wcmV2aW91c0VsZW1lbnRTaWJsaW5nO29sZC5yZW1vdmUoKTt9cmV0dXJuIHAmJmhlYWRpbmcocC50ZXh0Q29udGVudCk/cDpudWxsO307CiAgICBjb25zdCBjb2x1bW5zPW5ldyBTZXQoWydkYXR1bScsJ2NhcycsJ2RhdHVtIGEgY2FzJywndGVybWluJywnZGF0dW0gbmF2c3RldnknLCd0ZXJtaW4gbmF2c3RldnknLCdkYXR1bSBvc2V0cmVuaScsJ3NsdXpiYScsJ3Z5a29uJywndGVyYXBldXQnLCdmeXppb3RlcmFwZXV0JywnZGVsa2EnLCdkZWxrYSBuYXZzdGV2eScsJ29kJywnZG8nXSk7CiAgICBmb3IoY29uc3QgdGFibGUgb2YgWy4uLmNvcHkucXVlcnlTZWxlY3RvckFsbCgndGFibGUnKV0pewogICAgICBjb25zdCByb3c9dGFibGUucm93c1swXSxsYWJlbHM9cm93P1suLi5yb3cuY2VsbHNdLm1hcChjZWxsPT5jbGVhbihjZWxsLnRleHRDb250ZW50KS5yZXBsYWNlKC86JC8sJycpKTpbXTsKICAgICAgaWYobGFiZWxzLmxlbmd0aCYmbGFiZWxzLnNvbWUobGFiZWw9PlsnZGF0dW0nLCdkYXR1bSBhIGNhcycsJ3Rlcm1pbicsJ2RhdHVtIG5hdnN0ZXZ5JywndGVybWluIG5hdnN0ZXZ5JywnZGF0dW0gb3NldHJlbmknXS5pbmNsdWRlcyhsYWJlbCkpJiZsYWJlbHMuZXZl",
      "cnkobGFiZWw9PmNvbHVtbnMuaGFzKGxhYmVsKSkpe3ByZXZpb3VzSGVhZGluZyh0YWJsZSk/LnJlbW92ZSgpO3RhYmxlLnJlbW92ZSgpO30KICAgIH0KICAgIGZvcihjb25zdCBsaXN0IG9mIFsuLi5jb3B5LnF1ZXJ5U2VsZWN0b3JBbGwoJ3VsLG9sJyldKWlmKHByZXZpb3VzSGVhZGluZyhsaXN0KSYmWy4uLmxpc3QuY2hpbGRyZW5dLmxlbmd0aCYmWy4uLmxpc3QuY2hpbGRyZW5dLmV2ZXJ5KGl0ZW09Pm9ubHlEYXRlcyhpdGVtLnRleHRDb250ZW50KSkpe3ByZXZpb3VzSGVhZGluZyhsaXN0KT8ucmVtb3ZlKCk7bGlzdC5yZW1vdmUoKTt9CiAgICBmb3IoY29uc3Qgbm9kZSBvZiBbLi4uY29weS5xdWVyeVNlbGVjdG9yQWxsKCdwLGRpdixoMSxoMixoMyxoNCcpXSl7CiAgICAgIGlmKG5vZGUucXVlcnlTZWxlY3RvcigncCxkaXYsaDEsaDIsaDMsaDQsdGFibGUsdWwsb2wnKSljb250aW51ZTsKICAgICAgY29uc3QgbWF0Y2g9L14odGVybWlueSg/OiBuYXZzdGV2fCB0ZXJhcGlpfCBvc2V0cmVuaSk/fHByZWhsZWQgdGVybWludXxkYXRhIG5hdnN0ZXYpXHMqOlxzKiguKykkLy5leGVjKGNsZWFuKG5vZGUudGV4dENvbnRlbnQpKTsKICAgICAgaWYobWF0Y2gmJm9ubHlEYXRlcyhtYXRjaFsyXSkpbm9kZS5yZW1vdmUoKTsKICAgIH0KICAgIGNvbnN0IG1vbnRocz0nbGVkbmF8dW5vcmF8YnJlem5hfGR1Ym5hfGt2ZXRuYXxjZXJ2bmF8Y2VydmVuY2V8c3JwbmF8emFyaXxyaWpuYXxsaXN0b3BhZHV8cHJvc2luY2UnOwogICAgY29uc3QgZGF0ZT0nKD86XFxk",
      "ezR9LVxcZHsyfS1cXGR7Mn18XFxkezEsMn1cXC5cXHMqKD86Jyttb250aHMrJylcXHMrXFxkezR9fFxcZHsxLDJ9XFwuXFxzKlxcZHsxLDJ9XFwuKD86XFxzKlxcZHs0fSk/KSc7CiAgICBjb25zdCB2aXNpdExpbmU9bmV3IFJlZ0V4cCgnXicrZGF0ZSsnKD86XFxzKlst4oCT4oCU4oCiOl0/XFxzKig/OnByb3ZlZGVuZSApP3Z5a29ueVxccyo6LiopPyQnKTsKICAgIGNvbnN0IGFjdGlvbnNMaW5lPXRleHQ9PnsKICAgICAgY29uc3QgcHJlZml4PS9eW1xbKF0/XHMqKD86cHJvdmVkZW5lICk/dnlrb255XHMqOlxzKi8uZXhlYyh0ZXh0KTsKICAgICAgaWYoIXByZWZpeClyZXR1cm4gZmFsc2U7Y29uc3QgcmVzdD10ZXh0LnNsaWNlKHByZWZpeFswXS5sZW5ndGgpOwogICAgICByZXR1cm4gIXJlc3R8fC9cYlxkezV9XGIvLnRlc3QocmVzdCl8fC9eXChwb3pcLi8udGVzdChyZXN0KTsKICAgIH07CiAgICBjb25zdCBiaWxsaW5nQ29udGludWF0aW9uPXRleHQ9PnsKICAgICAgaWYoL15cKHBvelwuW14pXSpcKVxzKiQvLnRlc3QodGV4dCkpcmV0dXJuIHRydWU7CiAgICAgIGlmKCEvXGJcZHs1fVxiLy50ZXN0KHRleHQpKXJldHVybiBmYWxzZTsKICAgICAgcmV0dXJuIC9eW1xzLDt84oCiwrdcW1xdKClcLeKAk+KAlF0qJC8udGVzdCh0ZXh0LnJlcGxhY2UoL1woW14pXSpcKS9nLCcnKS5yZXBsYWNlKC9cYlxkK1xzKnhccyovZywnJykucmVwbGFjZSgvXGJcZHs1fVxiL2csJycpKTsKICAgIH07CiAgICAvLyBHZW5lcmF0ZWQgcmVwb3J0cyBhbHNvIHVzZSBh",
      "IGZsYXQgbGlzdDogQ3plY2ggZGF0ZSArIGJpbGxlZCBhY3Rpb25zLgogICAgLy8gUmVtb3ZlIHRoZSBmdWxsIGFkbWluaXN0cmF0aXZlIHJvdyB3aGlsZSBwcmVzZXJ2aW5nIGRhdGVkIGNsaW5pY2FsIHByb3NlLgogICAgZm9yKGNvbnN0IHJvdyBvZiBbLi4uY29weS5xdWVyeVNlbGVjdG9yQWxsKCd0cicpXSl7Y29uc3QgdGV4dD1jbGVhbihbLi4ucm93LmNlbGxzXS5tYXAoY2VsbD0+Y2VsbC50ZXh0Q29udGVudCkuam9pbignICcpKTtpZih2aXNpdExpbmUudGVzdCh0ZXh0KXx8YWN0aW9uc0xpbmUodGV4dCkpcm93LnJlbW92ZSgpO30KICAgIGxldCBpbkFjdGlvbnM9ZmFsc2U7Y29uc3QgcmVtb3ZlPVtdOwogICAgZm9yKGNvbnN0IGxpbmUgb2YgcmVwb3J0TGluZXMoY29weSkpewogICAgICBjb25zdCB0ZXh0PWNsZWFuKGxpbmUudGV4dCk7CiAgICAgIGlmKGFjdGlvbnNMaW5lKHRleHQpKXtpbkFjdGlvbnM9dHJ1ZTtyZW1vdmUucHVzaChsaW5lKTt9CiAgICAgIGVsc2UgaWYodmlzaXRMaW5lLnRlc3QodGV4dCkpe2luQWN0aW9ucz1mYWxzZTtyZW1vdmUucHVzaChsaW5lKTt9CiAgICAgIGVsc2UgaWYoaW5BY3Rpb25zJiZiaWxsaW5nQ29udGludWF0aW9uKHRleHQpKXJlbW92ZS5wdXNoKGxpbmUpOwogICAgICBlbHNlIGlmKHRleHQpaW5BY3Rpb25zPWZhbHNlOwogICAgfQogICAgZm9yKGNvbnN0IGxpbmUgb2YgcmVtb3ZlLnJldmVyc2UoKSl7CiAgICAgIGNvbnN0IGZpcnN0PWxpbmUucGFydHNbMF0sbGFzdD1saW5lLnBhcnRzW2xpbmUucGFy",
      "dHMubGVuZ3RoLTFdLHJhbmdlPWRvY3VtZW50LmNyZWF0ZVJhbmdlKCk7cmFuZ2Uuc2V0U3RhcnQoZmlyc3Qubm9kZSxmaXJzdC5zdGFydCk7cmFuZ2Uuc2V0RW5kKGxhc3Qubm9kZSxsYXN0LmVuZCk7cmFuZ2UuZGVsZXRlQ29udGVudHMoKTtsaW5lLmJyPy5yZW1vdmUoKTsKICAgIH0KICAgIHBydW5lRW1wdHkoY29weSk7CiAgICBjb25zdCBoZWFkZXJzPW5ldyBTZXQoKTsKICAgIGZvcihjb25zdCBoZWFkZXIgb2YgY29weS5xdWVyeVNlbGVjdG9yQWxsKCcucHJpbnQtaGVhZGVyLC5oZWFkLGhlYWRlcicpKXsKICAgICAgY29uc3QgdGV4dD1jbGVhbihoZWFkZXIudGV4dENvbnRlbnQpO2lmKCF0ZXh0KWNvbnRpbnVlOwogICAgICBpZihoZWFkZXJzLmhhcyh0ZXh0KSloZWFkZXIucmVtb3ZlKCk7ZWxzZSBoZWFkZXJzLmFkZCh0ZXh0KTsKICAgIH0KICB9CiAgZnVuY3Rpb24gcmVtb3ZlU2FsdXRhdGlvbihjb3B5KXsKICAgIGNvbnN0IGxpbmVzPXJlcG9ydExpbmVzKGNvcHkpLmZpbHRlcihsaW5lPT5jbGVhbihsaW5lLnRleHQpKTsKICAgIGNvbnN0IGluZGV4PWxpbmVzLmZpbmRMYXN0SW5kZXgobGluZT0+L15zXHMqcG9benldZHJhdmVtKD86XHN8WywuOiFdfCQpLy50ZXN0KGNsZWFuKGxpbmUudGV4dCkpKTsKICAgIGlmKGluZGV4PDApcmV0dXJuOwogICAgLy8gQSByZWFsIGNsb3NpbmcgaXMgYSBzaG9ydCB0YWlsLiBOZXZlciBlcmFzZSBhIGxvbmcgY2xpbmljYWwgcGFzc2FnZSBhZnRlciBhbiBpbmNpZGVudGFsIGdyZWV0aW5nLgogICAgY29u",
      "c3QgdGFpbD1saW5lcy5zbGljZShpbmRleCsxKTsKICAgIGNvbnN0IGxpbmU9bGluZXNbaW5kZXhdLGZpcnN0PWxpbmUucGFydHNbMF0sbGFzdD1saW5lLnBhcnRzW2xpbmUucGFydHMubGVuZ3RoLTFdLHJhbmdlPWRvY3VtZW50LmNyZWF0ZVJhbmdlKCk7CiAgICByYW5nZS5zZXRTdGFydChmaXJzdC5ub2RlLGZpcnN0LnN0YXJ0KTsKICAgIGlmKHRhaWwubGVuZ3RoPD00JiZ0YWlsLmV2ZXJ5KHJvdz0+Y2xlYW4ocm93LnRleHQpLmxlbmd0aDw9MTIwJiYhL1suIT9dXHMrXHB7THV9L3UudGVzdChyb3cudGV4dCkpKXJhbmdlLnNldEVuZChjb3B5LGNvcHkuY2hpbGROb2Rlcy5sZW5ndGgpOwogICAgZWxzZSByYW5nZS5zZXRFbmQobGFzdC5ub2RlLGxhc3QuZW5kKTsKICAgIHJhbmdlLmRlbGV0ZUNvbnRlbnRzKCk7bGluZS5icj8ucmVtb3ZlKCk7cHJ1bmVFbXB0eShjb3B5KTsKICB9CiAgZnVuY3Rpb24gY2xlYW5FZGl0b3IocmVjb3JkLGZvcmNlPWZhbHNlKXsKICAgIGlmKCFzZXR0aW5ncy5jbGVhbkVkaXRvcilyZXR1cm47CiAgICBjb25zdCBlZGl0b3I9cmVjb3JkLmNvbnRhaW5lci5xdWVyeVNlbGVjdG9yKCcucS1lZGl0b3JfX2NvbnRlbnQnKTsKICAgIGlmKCFlZGl0b3J8fGVkaXRvci5nZXRBdHRyaWJ1dGUoJ2NvbnRlbnRlZGl0YWJsZScpPT09J2ZhbHNlJ3x8IWNsZWFuKGVkaXRvci50ZXh0Q29udGVudCkpcmV0dXJuOwogICAgaWYoIWZvcmNlJiYocmVjb3JkLnVzZXJFZGl0ZWR8fGVkaXRvcj09PWRvY3VtZW50LmFjdGl2ZUVsZW1lbnR8fGVk",
      "aXRvci5jb250YWlucyhkb2N1bWVudC5hY3RpdmVFbGVtZW50KSkpcmV0dXJuOwogICAgY29uc3QgYmVmb3JlPWVkaXRvci5pbm5lckhUTUw7aWYoYmVmb3JlPT09cmVjb3JkLmNsZWFuZWQpcmV0dXJuOwogICAgY29uc3QgY29weT1lZGl0b3IuY2xvbmVOb2RlKHRydWUpO3JlbW92ZVZpc2l0U2NoZWR1bGUoY29weSk7cmVtb3ZlU2FsdXRhdGlvbihjb3B5KTsKICAgIGNvbnN0IGFmdGVyPWNvcHkuaW5uZXJIVE1MO2lmKGJlZm9yZT09PWFmdGVyKXJldHVybjsKICAgIHJlY29yZC5vcmlnaW5hbD1iZWZvcmU7cmVjb3JkLmNsZWFuZWQ9YWZ0ZXI7cmVjb3JkLnVzZXJFZGl0ZWQ9ZmFsc2U7cmVjb3JkLnVuZG8uZGlzYWJsZWQ9ZmFsc2U7CiAgICBlZGl0b3IuaW5uZXJIVE1MPWFmdGVyO2VkaXRvci5kaXNwYXRjaEV2ZW50KG5ldyBJbnB1dEV2ZW50KCdpbnB1dCcse2J1YmJsZXM6dHJ1ZSxpbnB1dFR5cGU6J2luc2VydFJlcGxhY2VtZW50VGV4dCd9KSk7CiAgICByZWNvcmQubm90ZS50ZXh0Q29udGVudD0nWmUgenByw6F2eSBvZHN0cmFuxJtueSByb3pwb3puYW7DqSB0ZXJtw61ueSwgdsO9cGlzeSB2w71rb27FryBhIGNlbMO9IHrDoXbEm3Igb2Qg4oCeUyBwb3pkcmF2ZW3igJwuIFptxJtueSB6YXTDrW0gbmVqc291IHVsb8W+ZW7DqS4nOwogIH0KICBmdW5jdGlvbiBwcmludENvbnRlbnQoZWRpdG9yKXsKICAgIGlmKGVkaXRvci5xdWVyeVNlbGVjdG9yKCdzdmcsbWF0aCxjYW52YXMsaWZyYW1lLG9iamVjdCxlbWJlZCcpKXRocm93IEVycm9yKCdQb3XF",
      "vmlqdGUgcMWvdm9kbsOtIHRpc2sgcHJvIHZsb8W+ZW5vdSBncmFmaWt1LicpOwogICAgY29uc3QgY29weT1lZGl0b3IuY2xvbmVOb2RlKHRydWUpOwogICAgaWYoc2V0dGluZ3MuY2xlYW5FZGl0b3Ipe3JlbW92ZVZpc2l0U2NoZWR1bGUoY29weSk7cmVtb3ZlU2FsdXRhdGlvbihjb3B5KTt9CiAgICBjb3B5LnF1ZXJ5U2VsZWN0b3JBbGwoJ3NjcmlwdCxzdHlsZSxsaW5rLG1ldGEsaWZyYW1lLG9iamVjdCxlbWJlZCxmb3JtLGlucHV0LGJ1dHRvbix0ZXh0YXJlYSxzZWxlY3Qsc3ZnLG1hdGgnKS5mb3JFYWNoKG5vZGU9Pm5vZGUucmVtb3ZlKCkpOwogICAgY29uc3QgdGFncz1uZXcgU2V0KCdESVYgUCBTUEFOIEZPTlQgU1RST05HIEIgRU0gSSBVIFMgU1VCIFNVUCBCUiBIUiBIMSBIMiBIMyBINCBINSBINiBUQUJMRSBUSEVBRCBUQk9EWSBURk9PVCBUUiBURCBUSCBVTCBPTCBMSSBCTE9DS1FVT1RFIElNRyBBJy5zcGxpdCgnICcpKTsKICAgIGZvcihjb25zdCBub2RlIG9mIFsuLi5jb3B5LnF1ZXJ5U2VsZWN0b3JBbGwoJyonKV0pewogICAgICBpZighdGFncy5oYXMobm9kZS50YWdOYW1lKSl7bm9kZS5yZXBsYWNlV2l0aCguLi5ub2RlLmNoaWxkTm9kZXMpO2NvbnRpbnVlO30KICAgICAgY29uc3Qgc3R5bGU9bm9kZS5zdHlsZSxrZXB0PVtdOwogICAgICBmb3IoY29uc3QgcHJvcCBvZiBbJ3RleHQtYWxpZ24nLCdmb250LXdlaWdodCcsJ2ZvbnQtc3R5bGUnLCd0ZXh0LWRlY29yYXRpb24nLCdjb2xvcicsJ2JvcmRlcicsJ2JvcmRlci13aWR0aCcsJ2Jv",
      "cmRlci1zdHlsZScsJ2JvcmRlci1jb2xvciddKXsKICAgICAgICBjb25zdCB2YWx1ZT1zdHlsZS5nZXRQcm9wZXJ0eVZhbHVlKHByb3ApO2lmKHZhbHVlJiYhL3VybHxleHByZXNzaW9ufHZhclwofEAvaS50ZXN0KHZhbHVlKSlrZXB0LnB1c2gocHJvcCsnOicrdmFsdWUpOwogICAgICB9CiAgICAgIGNvbnN0IGltYWdlPW5vZGUudGFnTmFtZT09PSdJTUcnP25vZGUuZ2V0QXR0cmlidXRlKCdzcmMnKTpudWxsOwogICAgICBjb25zdCBjb2xzPW5vZGUuZ2V0QXR0cmlidXRlKCdjb2xzcGFuJykscm93cz1ub2RlLmdldEF0dHJpYnV0ZSgncm93c3BhbicpOwogICAgICBmb3IoY29uc3QgYXR0ciBvZiBbLi4ubm9kZS5hdHRyaWJ1dGVzXSlub2RlLnJlbW92ZUF0dHJpYnV0ZShhdHRyLm5hbWUpOwogICAgICBpZihrZXB0Lmxlbmd0aClub2RlLnNldEF0dHJpYnV0ZSgnc3R5bGUnLGtlcHQuam9pbignOycpKTsKICAgICAgaWYobm9kZS50YWdOYW1lPT09J1REJ3x8bm9kZS50YWdOYW1lPT09J1RIJylmb3IoY29uc3QgW2tleSx2YWx1ZV1vZiBbWydjb2xzcGFuJyxjb2xzXSxbJ3Jvd3NwYW4nLHJvd3NdXSlpZigvXlsxLTldXGQ/JC8udGVzdCh2YWx1ZXx8JycpKW5vZGUuc2V0QXR0cmlidXRlKGtleSx2YWx1ZSk7CiAgICAgIGlmKGltYWdlKXtjb25zdCB1cmw9bmV3IFVSTChpbWFnZSxsb2NhdGlvbi5ocmVmKTtpZih1cmwucHJvdG9jb2w9PT0nYmxvYjonfHx1cmwucHJvdG9jb2w9PT0naHR0cHM6JyYmWydodHRwczovL2FwcC5meXppb24uY3onLCdodHRwczov",
      "L2FwaS5meXppb24uY3onXS5pbmNsdWRlcyh1cmwub3JpZ2luKXx8L15kYXRhOmltYWdlXC8ocG5nfGpwZWd8Z2lmfHdlYnApO2Jhc2U2NCwvaS50ZXN0KGltYWdlKSlub2RlLnNldEF0dHJpYnV0ZSgnc3JjJyx1cmwuaHJlZik7ZWxzZSB0aHJvdyBFcnJvcignUG91xb5panRlIHDFr3ZvZG7DrSB0aXNrIHBybyBleHRlcm7DrSBvYnLDoXplay4nKTt9CiAgICB9CiAgICByZXR1cm4gY29weS5pbm5lckhUTUw7CiAgfQogIGZ1bmN0aW9uIGRvY3VtZW50SHRtbChjb250ZW50LHNpemUpewogICAgcmV0dXJuIGA8IWRvY3R5cGUgaHRtbD48aHRtbCBsYW5nPSJjcyI+PGhlYWQ+PG1ldGEgY2hhcnNldD0idXRmLTgiPjx0aXRsZT5aw6F2xJtyZcSNbsOhIHpwcsOhdmEg4oCTIHRpc2sgQTQ8L3RpdGxlPjxzdHlsZT4KICAgICAgQHBhZ2V7c2l6ZTpBNCBwb3J0cmFpdDttYXJnaW46MTJtbX0qe2JveC1zaXppbmc6Ym9yZGVyLWJveH1ib2R5e21hcmdpbjowO2NvbG9yOiMxMTE7YmFja2dyb3VuZDp3aGl0ZTtmb250LWZhbWlseTpBcmlhbCxzYW5zLXNlcmlmfQogICAgICAjcmVwb3J0e3dpZHRoOjE4Nm1tO21hcmdpbjowIGF1dG87Zm9udC1zaXplOnZhcigtLXJlcG9ydC1mb250LCR7c2l6ZX1wdCk7bGluZS1oZWlnaHQ6MS4xNTtvdmVyZmxvdy13cmFwOmFueXdoZXJlfQogICAgICAjcmVwb3J0ICp7Zm9udC1zaXplOmluaGVyaXQhaW1wb3J0YW50O2xpbmUtaGVpZ2h0OmluaGVyaXQhaW1wb3J0YW50O21heC13aWR0aDoxMDAlO2hlaWdodDphdXRvO292ZXJmbG93",
      "OnZpc2libGV9CiAgICAgICNyZXBvcnQgcHttYXJnaW46MCAwIDEuNW1tfSNyZXBvcnQgZGl2e21hcmdpbi10b3A6MDttYXJnaW4tYm90dG9tOjB9I3JlcG9ydCBoMSwjcmVwb3J0IGgyLCNyZXBvcnQgaDN7Zm9udC1zaXplOjEuMTJlbSFpbXBvcnRhbnQ7bWFyZ2luOjJtbSAwIDFtbTticmVhay1hZnRlcjphdm9pZH0KICAgICAgI3JlcG9ydCB1bCwjcmVwb3J0IG9se21hcmdpbjoxbW0gMDtwYWRkaW5nLWxlZnQ6NW1tfSNyZXBvcnQgbGl7bWFyZ2luOjB9I3JlcG9ydCB0YWJsZXt3aWR0aDoxMDAlO2JvcmRlci1jb2xsYXBzZTpjb2xsYXBzZX0jcmVwb3J0IHRkLCNyZXBvcnQgdGh7cGFkZGluZzoxbW07dmVydGljYWwtYWxpZ246dG9wfQogICAgICAjcmVwb3J0IHRye2JyZWFrLWluc2lkZTphdm9pZH0jcmVwb3J0IGJsb2NrcXVvdGV7bWFyZ2luOjFtbSAwIDFtbSA0bW19I3JlcG9ydCBpbWd7bWF4LXdpZHRoOjEwMCU7bWF4LWhlaWdodDo1NW1tO29iamVjdC1maXQ6Y29udGFpbn0KICAgICAgI3JlcG9ydCB0aGVhZCwjcmVwb3J0IHRmb290e2Rpc3BsYXk6dGFibGUtcm93LWdyb3VwIWltcG9ydGFudH0KICAgICAgI3ByaW50LXRvb2xze3Bvc2l0aW9uOnN0aWNreTt0b3A6MDtwYWRkaW5nOjEwcHg7YmFja2dyb3VuZDojZjFmNWY5O2ZvbnQ6MTNweC8xLjQgQXJpYWwsc2Fucy1zZXJpZjtkaXNwbGF5OmZsZXg7ZmxleC13cmFwOndyYXA7YWxpZ24taXRlbXM6Y2VudGVyO2dhcDo4cHh9CiAgICAgICNwcmludC10b29scyBidXR0b257cGFkZGluZzo2cHgg",
      "MTBweH0jbWVhc3VyZXtwb3NpdGlvbjphYnNvbHV0ZTt3aWR0aDoxbW07aGVpZ2h0OjFtbTt2aXNpYmlsaXR5OmhpZGRlbn0KICAgICAgQG1lZGlhIHNjcmVlbnsjcmVwb3J0e3BhZGRpbmc6Nm1tIDB9Ym9keXtiYWNrZ3JvdW5kOiNmYWZhZmF9I3JlcG9ydHtiYWNrZ3JvdW5kOndoaXRlfX0KICAgICAgQG1lZGlhIHByaW50eyNwcmludC10b29scywjbWVhc3VyZXtkaXNwbGF5Om5vbmUhaW1wb3J0YW50fSNyZXBvcnR7cGFkZGluZzowfWh0bWwsYm9keXt3aWR0aDphdXRvO2hlaWdodDphdXRvO292ZXJmbG93OnZpc2libGV9fQogICAgPC9zdHlsZT48L2hlYWQ+PGJvZHk+PGRpdiBpZD0icHJpbnQtdG9vbHMiPjxidXR0b24gaWQ9InByaW50Ij5WeXRpc2tub3V0IC8gdWxvxb5pdCBQREY8L2J1dHRvbj48YnV0dG9uIGlkPSJjbG9zZSI+WmF2xZnDrXQ8L2J1dHRvbj48c3BhbiBpZD0icHJpbnQtc3RhdHVzIiByb2xlPSJzdGF0dXMiPlDFmWlwcmF2dWppIMO6c3Bvcm7DvSB0aXNr4oCmPC9zcGFuPjwvZGl2PjxpIGlkPSJtZWFzdXJlIj48L2k+PG1haW4gaWQ9InJlcG9ydCI+JHtjb250ZW50fTwvbWFpbj48c2NyaXB0PgogICAgICAoYXN5bmMoKT0+ewogICAgICAgIGNvbnN0IHJlcG9ydD1kb2N1bWVudC5nZXRFbGVtZW50QnlJZCgncmVwb3J0Jyksc3RhdHVzPWRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdwcmludC1zdGF0dXMnKTsKICAgICAgICBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgncHJpbnQnKS5vbmNsaWNrPSgpPT53aW5kb3cucHJpbnQoKTtk",
      "b2N1bWVudC5nZXRFbGVtZW50QnlJZCgnY2xvc2UnKS5vbmNsaWNrPSgpPT53aW5kb3cuY2xvc2UoKTsKICAgICAgICBpZihkb2N1bWVudC5mb250cylhd2FpdCBkb2N1bWVudC5mb250cy5yZWFkeTsKICAgICAgICBhd2FpdCBQcm9taXNlLmFsbChbLi4ucmVwb3J0LnF1ZXJ5U2VsZWN0b3JBbGwoJ2ltZycpXS5tYXAoaW1nPT5pbWcuY29tcGxldGU/bnVsbDpuZXcgUHJvbWlzZShyZXNvbHZlPT57aW1nLm9ubG9hZD1pbWcub25lcnJvcj1yZXNvbHZlO3NldFRpbWVvdXQocmVzb2x2ZSwzMDAwKTt9ICkpKTsKICAgICAgICBjb25zdCBtbT1kb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnbWVhc3VyZScpLmdldEJvdW5kaW5nQ2xpZW50UmVjdCgpLmhlaWdodCxhdmFpbGFibGU9MjcxKm1tOwogICAgICAgIGxldCBzaXplPSR7c2l6ZX07CiAgICAgICAgY29uc3QgbWVhc3VyZT0oKT0+e3JlcG9ydC5zdHlsZS5zZXRQcm9wZXJ0eSgnLS1yZXBvcnQtZm9udCcsc2l6ZSsncHQnKTtyZXR1cm4gcmVwb3J0LmdldEJvdW5kaW5nQ2xpZW50UmVjdCgpLmhlaWdodC0xMiptbTt9OwogICAgICAgIGxldCBoZWlnaHQ9bWVhc3VyZSgpO3doaWxlKGhlaWdodD5hdmFpbGFibGUmJnNpemU+OSl7c2l6ZT1NYXRoLm1heCg5LHNpemUtLjUpO2hlaWdodD1tZWFzdXJlKCk7fQogICAgICAgIC8vIFNjcmVlbi1vbmx5IHBhZGRpbmcgaXMgZXhjbHVkZWQgZnJvbSB0aGUgbWVhc3VyZW1lbnQuIE5vIGNvbnRlbnQgaXMKICAgICAgICAvLyBjbGlwcGVkIGFuZCBtdWx0aS1wYWdlIGZs",
      "b3cgaXMgcmV0YWluZWQgYXQgdGhlIG1pbmltdW0gcmVhZGFibGUgc2l6ZS4KICAgICAgICBjb25zdCBmaXRzPWhlaWdodDw9YXZhaWxhYmxlOwogICAgICAgIHJlcG9ydC5kYXRhc2V0LmZpdD1maXRzPydvbmUtcGFnZSc6J211bHRpcGxlLXBhZ2VzJztyZXBvcnQuZGF0YXNldC5mb250PVN0cmluZyhzaXplKTsKICAgICAgICBzdGF0dXMudGV4dENvbnRlbnQ9J1DDrXNtbyAnK3NpemUrJyBiLiAnKyhmaXRzPydSb3p2csW+ZW7DrSBwcm8gamVkZW4gbGlzdCBBNC4nOidacHLDoXZhIGplIGRlbMWhw60gbmXFviBqZWRlbiBsaXN0IEE0OyB2eXRpc2tuZSBzZSBjZWzDoSBuYSB2w61jZSBzdHJhbsOhY2guJyk7CiAgICAgICAgZG9jdW1lbnQuZG9jdW1lbnRFbGVtZW50LmRhdGFzZXQucmVhZHk9J3RydWUnOwogICAgICAgIGlmKGZpdHMpc2V0VGltZW91dCgoKT0+d2luZG93LnByaW50KCksMTUwKTsKICAgICAgfSkoKTsKICAgIDwvc2NyaXB0PjwvYm9keT48L2h0bWw+YDsKICB9CiAgZG9jdW1lbnQuYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLGV2ZW50PT57CiAgICBjb25zdCBidXR0b249ZXZlbnQudGFyZ2V0LmNsb3Nlc3Q/LignYnV0dG9uJyk7aWYoIWJ1dHRvbilyZXR1cm47CiAgICBmb3IoY29uc3QgcmVjb3JkIG9mIHJlY29yZHMudmFsdWVzKCkpaWYocmVjb3JkLmNvbnRhaW5lci5jb250YWlucyhidXR0b24pJiZbJ3Z5dGlza25vdXQnLCd1bG96aXQnLCdvZGVzbGF0IHBhY2llbnRvdmknXS5pbmNsdWRlcyh0ZXh0T2YoYnV0dG9uKSkpY2xlYW5F",
      "ZGl0b3IocmVjb3JkLHRydWUpOwogICAgY29uc3QgcmVjb3JkPXJlY29yZHMuZ2V0KGJ1dHRvbik7CiAgICBpZighcmVjb3JkfHwhcmVjb3JkLm1hcmtlci5pc0Nvbm5lY3RlZHx8IXNldHRpbmdzLmVuYWJsZWR8fGJ1dHRvbi5kaXNhYmxlZClyZXR1cm47CiAgICBldmVudC5wcmV2ZW50RGVmYXVsdCgpO2V2ZW50LnN0b3BJbW1lZGlhdGVQcm9wYWdhdGlvbigpOwogICAgdHJ5ewogICAgICBjb25zdCBlZGl0b3I9cmVjb3JkLmNvbnRhaW5lci5xdWVyeVNlbGVjdG9yKCcucS1lZGl0b3JfX2NvbnRlbnQnKTtpZighZWRpdG9yKXRocm93IEVycm9yKCdUZXh0IHpwcsOhdnkgbmVuw60gbmHEjXRlbsO9LicpOwogICAgICBjb25zdCB1cmw9VVJMLmNyZWF0ZU9iamVjdFVSTChuZXcgQmxvYihbZG9jdW1lbnRIdG1sKHByaW50Q29udGVudChlZGl0b3IpLHNldHRpbmdzLnNpemUpXSx7dHlwZTondGV4dC9odG1sO2NoYXJzZXQ9dXRmLTgnfSkpOwogICAgICBjb25zdCBwb3B1cD13aW5kb3cub3Blbih1cmwsJ19ibGFuaycpO3NldFRpbWVvdXQoKCk9PlVSTC5yZXZva2VPYmplY3RVUkwodXJsKSw2MDAwMCk7CiAgICAgIHJlY29yZC5ub3RlLnRleHRDb250ZW50PXBvcHVwPycnOidQcm9obMOtxb5lxI0gemFibG9rb3ZhbCB0aXNrb3bDqSBva25vLiBQb3ZvbHRlIHZ5c2tha292YWPDrSBva25hIHBybyBGeXppb24uJzsKICAgIH1jYXRjaChfKXtyZWNvcmQubm90ZS50ZXh0Q29udGVudD0nw5pzcG9ybsO9IHRpc2sgc2UgbmVwb2RhxZlpbG8gcMWZaXByYXZpdC4g",
      "VnlwbsSbdGUgamVqIGEgcG91xb5panRlIHDFr3ZvZG7DrSB0aXNrIEZ5emlvbnUuJzt9CiAgfSx0cnVlKTsKICBkb2N1bWVudC5hZGRFdmVudExpc3RlbmVyKCdpbnB1dCcsZXZlbnQ9PntpZighZXZlbnQuaXNUcnVzdGVkKXJldHVybjtmb3IoY29uc3QgcmVjb3JkIG9mIHJlY29yZHMudmFsdWVzKCkpaWYocmVjb3JkLmNvbnRhaW5lci5xdWVyeVNlbGVjdG9yKCcucS1lZGl0b3JfX2NvbnRlbnQnKT8uY29udGFpbnMoZXZlbnQudGFyZ2V0KSlyZWNvcmQudXNlckVkaXRlZD10cnVlO30sdHJ1ZSk7CiAgZnVuY3Rpb24gc3luYygpewogICAgaWYoIW1vZHVsZUNvbnRyb2w/LmlzQ29ubmVjdGVkKXsKICAgICAgY29uc3Qgcm9vdD1bLi4uZG9jdW1lbnQuZG9jdW1lbnRFbGVtZW50LmNoaWxkcmVuXS5tYXAobm9kZT0+bm9kZS5zaGFkb3dSb290KS5maW5kKHJvb3Q9PnJvb3Q/LnF1ZXJ5U2VsZWN0b3IoJyNwbHVzLWJvb2tpbmdNb2R1bGUnKSk7CiAgICAgIGNvbnN0IG1vZHVsZXM9cm9vdD8ucXVlcnlTZWxlY3RvcignI3BsdXMtYm9va2luZ01vZHVsZScpPy5jbG9zZXN0KCdkZXRhaWxzJyk/LnF1ZXJ5U2VsZWN0b3IoJy5wbHVzLXN3aXRjaGVzJyk7CiAgICAgIGlmKG1vZHVsZXMpe2NvbnN0IGxhYmVsPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2xhYmVsJyk7bW9kdWxlQ29udHJvbD1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdpbnB1dCcpO21vZHVsZUNvbnRyb2wudHlwZT0nY2hlY2tib3gnO21vZHVsZUNvbnRyb2wuaWQ9J3BsdXMtcmVwb3J0UHJpbnQn",
      "O21vZHVsZUNvbnRyb2wuY2hlY2tlZD1zZXR0aW5ncy5lbmFibGVkOwogICAgICAgIG1vZHVsZUNvbnRyb2wub25jaGFuZ2U9KCk9PntzZXR0aW5ncy5lbmFibGVkPW1vZHVsZUNvbnRyb2wuY2hlY2tlZDtzYXZlKCk7fTtsYWJlbC5hcHBlbmQobW9kdWxlQ29udHJvbCwnIMOac3Bvcm7DvSB0aXNrIHrDoXbEm3JlxI1uw6kgenByw6F2eSAoQTQpJyk7bW9kdWxlcy5pbnNlcnRCZWZvcmUobGFiZWwsbW9kdWxlcy5xdWVyeVNlbGVjdG9yKCdmaWVsZHNldCcpKTsKICAgICAgICBjb25zdCBjbGVhbnVwTGFiZWw9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnbGFiZWwnKTtjbGVhbnVwQ29udHJvbD1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdpbnB1dCcpO2NsZWFudXBDb250cm9sLnR5cGU9J2NoZWNrYm94JztjbGVhbnVwQ29udHJvbC5pZD0ncGx1cy1yZXBvcnRDbGVhbnVwJztjbGVhbnVwQ29udHJvbC5jaGVja2VkPXNldHRpbmdzLmNsZWFuRWRpdG9yO2NsZWFudXBDb250cm9sLm9uY2hhbmdlPSgpPT57c2V0dGluZ3MuY2xlYW5FZGl0b3I9Y2xlYW51cENvbnRyb2wuY2hlY2tlZDtzYXZlKCk7aWYoc2V0dGluZ3MuY2xlYW5FZGl0b3IpZm9yKGNvbnN0IHJlY29yZCBvZiByZWNvcmRzLnZhbHVlcygpKWNsZWFuRWRpdG9yKHJlY29yZCx0cnVlKTt9O2NsZWFudXBMYWJlbC5hcHBlbmQoY2xlYW51cENvbnRyb2wsJyBaw6F2xJtyZcSNbsOhIHpwcsOhdmEgYmV6IHRlcm3DrW7FryBhIHBvemRyYXZ1Jyk7bW9kdWxlcy5pbnNlcnRCZWZvcmUoY2xlYW51cExhYmVs",
      "LG1vZHVsZXMucXVlcnlTZWxlY3RvcignZmllbGRzZXQnKSk7fQogICAgfQogICAgZm9yKGNvbnN0IFtidXR0b24scl1vZiByZWNvcmRzKWlmKCFidXR0b24uaXNDb25uZWN0ZWR8fCFyLmNvbnRhaW5lci5pc0Nvbm5lY3RlZHx8IXIubWFya2VyLmlzQ29ubmVjdGVkKXtyLmNvbnRyb2xzLnJlbW92ZSgpO3JlY29yZHMuZGVsZXRlKGJ1dHRvbik7fQogICAgLy8gVGhpcyBzdXBwb3J0IHRleHQgYmVsb25ncyBzcGVjaWZpY2FsbHkgdG8gVmlzaXRzUmVwb3J0UHJpbnRFZGl0U2VjdGlvbiwKICAgIC8vIG5vdCB0byByZWNlaXB0cywgYXBwb2ludG1lbnQgbGlzdHMgb3IgaW5kaXZpZHVhbCB2aXNpdCBwcmludG91dHMuCiAgICBmb3IoY29uc3QgbWFya2VyIG9mIGRvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGwoJy5jb3J0ZXgtaGlkZGVuJykpewogICAgICBpZighY2xlYW4obWFya2VyLnRleHRDb250ZW50KS5pbmNsdWRlcygnamlub3Ugc2FibG9udSBwcm8gdHV0byB6cHJhdnUnKSljb250aW51ZTsKICAgICAgbGV0IGNvbnRhaW5lcj1tYXJrZXIucGFyZW50RWxlbWVudDsKICAgICAgZm9yKGxldCBkZXB0aD0wO2NvbnRhaW5lciYmZGVwdGg8ODtkZXB0aCsrLGNvbnRhaW5lcj1jb250YWluZXIucGFyZW50RWxlbWVudCl7CiAgICAgICAgaWYoY29udGFpbmVyLnF1ZXJ5U2VsZWN0b3JBbGwoJy5xLWVkaXRvcl9fY29udGVudCcpLmxlbmd0aCE9PTEpY29udGludWU7CiAgICAgICAgY29uc3QgYnV0dG9ucz1bLi4uY29udGFpbmVyLnF1ZXJ5U2VsZWN0b3JBbGwo",
      "J2J1dHRvbicpXS5maWx0ZXIoYj0+dGV4dE9mKGIpPT09J3Z5dGlza25vdXQnKTsKICAgICAgICBpZihidXR0b25zLmxlbmd0aCE9PTEpY29udGludWU7CiAgICAgICAgY29uc3QgYnV0dG9uPWJ1dHRvbnNbMF07aWYocmVjb3Jkcy5oYXMoYnV0dG9uKSlicmVhazsKICAgICAgICBjb25zdCBjb250cm9scz1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdkaXYnKTtjb250cm9scy5kYXRhc2V0LmZ5emlvblJlcG9ydFByaW50PSd0cnVlJztjb250cm9scy5zdHlsZS5jc3NUZXh0PSdkaXNwbGF5OmZsZXg7ZmxleC13cmFwOndyYXA7YWxpZ24taXRlbXM6Y2VudGVyO2dhcDo2cHggMTBweDtmb250OjEycHgvMS40IEFyaWFsLHNhbnMtc2VyaWY7bWFyZ2luOjdweCAwO2NvbG9yOiM1MjYxNmInOwogICAgICAgIGNvbnN0IGxhYmVsPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2xhYmVsJyksZW5hYmxlZD1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdpbnB1dCcpO2VuYWJsZWQudHlwZT0nY2hlY2tib3gnO2VuYWJsZWQuY2hlY2tlZD1zZXR0aW5ncy5lbmFibGVkO2xhYmVsLmFwcGVuZChlbmFibGVkLCcgw5pzcG9ybsO9IHRpc2sgesOhdsSbcmXEjW7DqSB6cHLDoXZ5IG5hIEE0Jyk7CiAgICAgICAgY29uc3Qgc2l6ZT1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdzZWxlY3QnKTtzaXplLnNldEF0dHJpYnV0ZSgnYXJpYS1sYWJlbCcsJ1ZlbGlrb3N0IHDDrXNtYSB0aXNrb3bDqSB6cHLDoXZ5Jyk7CiAgICAgICAgZm9yKGNvbnN0IG4gb2YgWzksOS41LDEwLDEwLjUsMTEs",
      "MTJdKXtjb25zdCBvcHRpb249ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnb3B0aW9uJyk7b3B0aW9uLnZhbHVlPVN0cmluZyhuKTtvcHRpb24udGV4dENvbnRlbnQ9bisnIGIuJztzaXplLmFwcGVuZChvcHRpb24pO31zaXplLnZhbHVlPVN0cmluZyhzZXR0aW5ncy5zaXplKTsKICAgICAgICBjb25zdCBub3RlPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3NwYW4nKTtub3RlLnNldEF0dHJpYnV0ZSgncm9sZScsJ3N0YXR1cycpOwogICAgICAgIGNvbnN0IGNsZWFudXBMYWJlbD1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdsYWJlbCcpLGNsZWFuZXI9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnaW5wdXQnKTtjbGVhbmVyLnR5cGU9J2NoZWNrYm94JztjbGVhbmVyLmNoZWNrZWQ9c2V0dGluZ3MuY2xlYW5FZGl0b3I7Y2xlYW51cExhYmVsLmFwcGVuZChjbGVhbmVyLCcgT2RzdHJhbml0IHRlcm3DrW55IG7DoXbFoXTEm3YgYSDigJ5TIHBvemRyYXZlbeKAnCcpOwogICAgICAgIGNvbnN0IHVuZG89ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnYnV0dG9uJyk7dW5kby50eXBlPSdidXR0b24nO3VuZG8udGV4dENvbnRlbnQ9J1Zyw6F0aXQgb2RzdHJhbsSbbsOpIMSNw6FzdGknO3VuZG8uZGlzYWJsZWQ9dHJ1ZTsKICAgICAgICBlbmFibGVkLm9uY2hhbmdlPSgpPT57c2V0dGluZ3MuZW5hYmxlZD1lbmFibGVkLmNoZWNrZWQ7c2F2ZSgpO307c2l6ZS5vbmNoYW5nZT0oKT0+e3NldHRpbmdzLnNpemU9TnVtYmVyKHNpemUudmFsdWUpO3NhdmUoKTt9OwogICAgICAgIGNv",
      "bnRyb2xzLmFwcGVuZChsYWJlbCxzaXplLGNsZWFudXBMYWJlbCx1bmRvLG5vdGUpO2xldCByb3c9YnV0dG9uO3doaWxlKHJvdy5wYXJlbnRFbGVtZW50IT09Y29udGFpbmVyKXJvdz1yb3cucGFyZW50RWxlbWVudDtjb250YWluZXIuaW5zZXJ0QmVmb3JlKGNvbnRyb2xzLHJvdyk7CiAgICAgICAgY29uc3QgcmVjb3JkPXtjb250YWluZXIsY29udHJvbHMsZW5hYmxlZCxzaXplLG5vdGUsbWFya2VyLGNsZWFuZXIsdW5kb307CiAgICAgICAgY2xlYW5lci5vbmNoYW5nZT0oKT0+e3NldHRpbmdzLmNsZWFuRWRpdG9yPWNsZWFuZXIuY2hlY2tlZDtzYXZlKCk7aWYoc2V0dGluZ3MuY2xlYW5FZGl0b3IpY2xlYW5FZGl0b3IocmVjb3JkLHRydWUpO307CiAgICAgICAgdW5kby5vbmNsaWNrPSgpPT57Y29uc3QgZWRpdG9yPWNvbnRhaW5lci5xdWVyeVNlbGVjdG9yKCcucS1lZGl0b3JfX2NvbnRlbnQnKTtpZighZWRpdG9yfHwhcmVjb3JkLm9yaWdpbmFsKXJldHVybjsKICAgICAgICAgIGlmKGVkaXRvci5pbm5lckhUTUwhPT1yZWNvcmQuY2xlYW5lZCl7bm90ZS50ZXh0Q29udGVudD0nVGV4dCBieWwgbWV6aXTDrW0gcnXEjW7EmyB1cHJhdmVuLiBBdXRvbWF0aWNrw6kgdnLDoWNlbsOtIGJ5IGplaiBwxZllcHNhbG87IHDFr3ZvZG7DrSDEjcOhc3RpIHrFr3N0w6F2YWrDrSB1Y2hvdmFuw6kgZG8gemF2xZllbsOtIHpwcsOhdnkuJztyZXR1cm47fQogICAgICAgICAgc2V0dGluZ3MuY2xlYW5FZGl0b3I9ZmFsc2U7c2F2ZSgpO2VkaXRvci5pbm5lckhUTUw9cmVj",
      "b3JkLm9yaWdpbmFsO2VkaXRvci5kaXNwYXRjaEV2ZW50KG5ldyBJbnB1dEV2ZW50KCdpbnB1dCcse2J1YmJsZXM6dHJ1ZSxpbnB1dFR5cGU6J2hpc3RvcnlVbmRvJ30pKTt1bmRvLmRpc2FibGVkPXRydWU7bm90ZS50ZXh0Q29udGVudD0nUMWvdm9kbsOtIMSNw6FzdGkgb2Jub3Zlbnk7IGF1dG9tYXRpY2vDqSDEjWnFoXTEm27DrSB2eXBudXRvLic7fTsKICAgICAgICByZWNvcmRzLnNldChidXR0b24scmVjb3JkKTticmVhazsKICAgICAgfQogICAgfQogICAgZm9yKGNvbnN0IHJlY29yZCBvZiByZWNvcmRzLnZhbHVlcygpKWNsZWFuRWRpdG9yKHJlY29yZCk7CiAgfQogIGxldCBxdWV1ZWQ9ZmFsc2U7CiAgY29uc3Qgc2NoZWR1bGU9KCk9PntpZihxdWV1ZWQpcmV0dXJuO3F1ZXVlZD10cnVlO3NldFRpbWVvdXQoKCk9PntxdWV1ZWQ9ZmFsc2U7c3luYygpO30sODApO307CiAgZnVuY3Rpb24gc3RhcnQoKXtuZXcgTXV0YXRpb25PYnNlcnZlcihzY2hlZHVsZSkub2JzZXJ2ZShkb2N1bWVudC5ib2R5LHtjaGlsZExpc3Q6dHJ1ZSxzdWJ0cmVlOnRydWV9KTtzeW5jKCk7fQogIGlmKGRvY3VtZW50LnJlYWR5U3RhdGU9PT0nbG9hZGluZycpZG9jdW1lbnQuYWRkRXZlbnRMaXN0ZW5lcignRE9NQ29udGVudExvYWRlZCcsc3RhcnQse29uY2U6dHJ1ZX0pO2Vsc2Ugc3RhcnQoKTsKfSkoKTsKCigoKSA9PiB7CiAgJ3VzZSBzdHJpY3QnOwogIGlmKHR5cGVvZiB3aW5kb3c9PT0ndW5kZWZpbmVkJ3x8d2luZG93Ll9fZnl6aW9uRnRPdmVydmlld0luc3RhbGxlZCly",
      "ZXR1cm47CiAgd2luZG93Ll9fZnl6aW9uRnRPdmVydmlld0luc3RhbGxlZD10cnVlOwogIGNvbnN0IGNsZWFuPXRleHQ9PlN0cmluZyh0ZXh0fHwnJykubm9ybWFsaXplKCdORkQnKS5yZXBsYWNlKC9bXHUwMzAwLVx1MDM2Zl0vZywnJykudG9Mb3dlckNhc2UoKS5yZXBsYWNlKC9ccysvZywnICcpLnRyaW0oKTsKICBjb25zdCBwYXRpZW50PSgpPT4vXlwvcGF0aWVudHNcLyg/OmRldGFpbFwvKT8oWzAtOV0rfFswLTlhLWYtXXszNn0pKD86XC98JCkvaS5leGVjKGxvY2F0aW9uLnBhdGhuYW1lKT8uWzFdfHxudWxsOwogIGNvbnN0IGNhY2hlPW5ldyBNYXAoKSxyb3dzPW5ldyBNYXAoKSxoaW50cz1uZXcgTWFwKCksS0VZPSdmeXppb24tcGx1cy1mdC1vdmVydmlldy12MSc7CiAgbGV0IHByZWZzPXtjb3VudDp0cnVlLGRlYWRsaW5lOnRydWV9LHF1ZXVlZD1mYWxzZSxsYXN0UGF0aWVudD1wYXRpZW50KCksY291bnRDb250cm9sPW51bGwsZGVhZGxpbmVDb250cm9sPW51bGw7CiAgdHJ5e2NvbnN0IHZhbHVlPUpTT04ucGFyc2UobG9jYWxTdG9yYWdlLmdldEl0ZW0oS0VZKXx8J251bGwnKTtpZih2YWx1ZSYmdHlwZW9mIHZhbHVlLmNvdW50PT09J2Jvb2xlYW4nJiZ0eXBlb2YgdmFsdWUuZGVhZGxpbmU9PT0nYm9vbGVhbicpcHJlZnM9dmFsdWU7fWNhdGNoKF8pe30KICBmdW5jdGlvbiBzYXZlKCl7dHJ5e2xvY2FsU3RvcmFnZS5zZXRJdGVtKEtFWSxKU09OLnN0cmluZ2lmeShwcmVmcykpO31jYXRjaChfKXt9c2NoZWR1bGUoKTt9CiAgd2luZG93LmFkZEV2",
      "ZW50TGlzdGVuZXIoJ2Z5emlvbi1wbHVzLW1vZHVsZS1zZXR0aW5ncy1pbXBvcnRlZCcsKCk9PnsKICAgIHRyeXtjb25zdCB2YWx1ZT1KU09OLnBhcnNlKGxvY2FsU3RvcmFnZS5nZXRJdGVtKEtFWSl8fCdudWxsJyk7aWYodmFsdWUmJnR5cGVvZiB2YWx1ZS5jb3VudD09PSdib29sZWFuJyYmdHlwZW9mIHZhbHVlLmRlYWRsaW5lPT09J2Jvb2xlYW4nKXtwcmVmcz12YWx1ZTtpZihjb3VudENvbnRyb2wpY291bnRDb250cm9sLmNoZWNrZWQ9cHJlZnMuY291bnQ7aWYoZGVhZGxpbmVDb250cm9sKWRlYWRsaW5lQ29udHJvbC5jaGVja2VkPXByZWZzLmRlYWRsaW5lO3NjaGVkdWxlKCk7fX1jYXRjaChfKXt9CiAgfSk7CiAgZnVuY3Rpb24gcGFyc2VEYXRlKHJhdyl7CiAgICBsZXQgZGF0ZT1TdHJpbmcocmF3fHwnJykudHJpbSgpO2NvbnN0IG1hdGNoPS9eKFxkezEsMn0pXC5ccyooXGR7MSwyfSlcLlxzKihcZHs0fSkkLy5leGVjKGRhdGUpOwogICAgaWYobWF0Y2gpZGF0ZT1tYXRjaFszXSsnLScrbWF0Y2hbMl0ucGFkU3RhcnQoMiwnMCcpKyctJyttYXRjaFsxXS5wYWRTdGFydCgyLCcwJyk7CiAgICBpZighL15cZHs0fS1cZHsyfS1cZHsyfSQvLnRlc3QoZGF0ZSl8fGRhdGUuc3RhcnRzV2l0aCgnMDAwMCcpKXJldHVybiBudWxsOwogICAgY29uc3QgbXM9RGF0ZS5wYXJzZShkYXRlKydUMTI6MDA6MDBaJyk7cmV0dXJuIE51bWJlci5pc0Zpbml0ZShtcykmJm5ldyBEYXRlKG1zKS50b0lTT1N0cmluZygpLnNsaWNlKDAsMTApPT09ZGF0ZT97ZGF0ZSxtc306",
      "bnVsbDsKICB9CiAgZnVuY3Rpb24gdG9kYXkoKXtyZXR1cm4gbmV3IEludGwuRGF0ZVRpbWVGb3JtYXQoJ3N2LVNFJyx7dGltZVpvbmU6J0V1cm9wZS9QcmFndWUnLHllYXI6J251bWVyaWMnLG1vbnRoOicyLWRpZ2l0JyxkYXk6JzItZGlnaXQnfSkuZm9ybWF0KERhdGUubm93KCkpO30KICBjb25zdCBsYWJlbERhdGU9ZGF0ZT0+e2NvbnN0IFt5LG0sZF09ZGF0ZS5zcGxpdCgnLScpO3JldHVybiBOdW1iZXIoZCkrJy4gJytOdW1iZXIobSkrJy4gJyt5O307CiAgZnVuY3Rpb24gcGFyc2VBY3Rpb25Db3VudCh2YWx1ZSl7CiAgICBjb25zdCB0ZXh0PVN0cmluZyh2YWx1ZT8/JycpLnRyaW0oKTsKICAgIGlmKCEvXlxkKyQvLnRlc3QodGV4dCkpcmV0dXJuIG51bGw7CiAgICBjb25zdCBjb3VudD1OdW1iZXIodGV4dCk7cmV0dXJuIE51bWJlci5pc1NhZmVJbnRlZ2VyKGNvdW50KT9jb3VudDpudWxsOwogIH0KICBmdW5jdGlvbiBjb3VudFZpc2l0cyhhY3Rpb25zKXsKICAgIGlmKCFBcnJheS5pc0FycmF5KGFjdGlvbnMpKXJldHVybiBudWxsO2NvbnN0IGlkcz1uZXcgU2V0KCk7CiAgICBmb3IoY29uc3Qgcm93IG9mIGFjdGlvbnMpe2lmKCFyb3d8fHR5cGVvZiByb3chPT0nb2JqZWN0JylyZXR1cm4gbnVsbDtjb25zdCBpZD1yb3cudmlzaXRfaWQ7CiAgICAgIGlmKGlkPT1udWxsfHxpZD09PScnKXtpZihyb3cudmlzaXRfZGF0ZSlyZXR1cm4gbnVsbDtjb250aW51ZTt9CiAgICAgIGlmKCFbJ3N0cmluZycsJ251bWJlciddLmluY2x1ZGVzKHR5cGVvZiBpZCl8",
      "fCFTdHJpbmcoaWQpLnRyaW0oKXx8U3RyaW5nKGlkKS5sZW5ndGg+MjAwKXJldHVybiBudWxsO2lkcy5hZGQoU3RyaW5nKGlkKSk7CiAgICB9cmV0dXJuIGlkcy5zaXplOwogIH0KICBmdW5jdGlvbiBlbmRwb2ludChyYXcsbWV0aG9kKXt0cnl7Y29uc3QgdXJsPW5ldyBVUkwocmF3LGxvY2F0aW9uLmhyZWYpO2lmKHVybC5vcmlnaW4hPT0naHR0cHM6Ly9hcGkuZnl6aW9uLmN6JylyZXR1cm4gbnVsbDsKICAgIGNvbnN0IG1hdGNoPS9eXC92MVwvZnQtdGlja2V0c1wvKFswLTldK3xbMC05YS1mLV17MzZ9KSg/OlwvKFswLTldK3xbMC05YS1mLV17MzZ9KSk/XC8kL2kuZXhlYyh1cmwucGF0aG5hbWUpOwogICAgaWYobWV0aG9kIT09J0dFVCcpe2lmKC9eXC92MVwvKD86ZnQtdGlja2V0c3xmdC1hY3Rpb24tdmlzaXRzfHZpc2l0cylcLy8udGVzdCh1cmwucGF0aG5hbWUpfHwvbG9nb3V0Ly50ZXN0KHVybC5wYXRobmFtZSkpe2NhY2hlLmNsZWFyKCk7c2NoZWR1bGUoKTt9cmV0dXJuIG51bGw7fQogICAgcmV0dXJuIG1hdGNoP3twYXRpZW50SWQ6bWF0Y2hbMV0sdGlja2V0SWQ6bWF0Y2hbMl18fG51bGx9Om51bGw7CiAgfWNhdGNoKF8pe3JldHVybiBudWxsO319CiAgZnVuY3Rpb24gYWJzb3JiKGluZm8sc3RhdHVzLGJvZHkpewogICAgY29uc3QgY3VycmVudD1wYXRpZW50KCk7aWYoaW5mby5wYXRpZW50SWQhPT1jdXJyZW50KXJldHVybjsKICAgIGlmKGN1cnJlbnQhPT1sYXN0UGF0aWVudCl7Y2FjaGUuY2xlYXIoKTtsYXN0UGF0aWVudD1jdXJyZW50O30K",
      "ICAgIGlmKHN0YXR1cyE9PTIwMCl7Y2FjaGUuZGVsZXRlKGluZm8ucGF0aWVudElkKTtzY2hlZHVsZSgpO3JldHVybjt9CiAgICBjb25zdCBsaXN0PWluZm8udGlja2V0SWQ/W2JvZHldOkFycmF5LmlzQXJyYXkoYm9keSk/Ym9keTpib2R5JiZBcnJheS5pc0FycmF5KGJvZHkucmVzdWx0cykmJmJvZHkubmV4dD09PW51bGwmJihib2R5LmNvdW50PT09dW5kZWZpbmVkfHxOdW1iZXIoYm9keS5jb3VudCk9PT1ib2R5LnJlc3VsdHMubGVuZ3RoKT9ib2R5LnJlc3VsdHM6bnVsbDtpZighQXJyYXkuaXNBcnJheShsaXN0KSl7Y2FjaGUuZGVsZXRlKGluZm8ucGF0aWVudElkKTtzY2hlZHVsZSgpO3JldHVybjt9CiAgICBsZXQgdGlja2V0cz1pbmZvLnRpY2tldElkPyhjYWNoZS5nZXQoaW5mby5wYXRpZW50SWQpfHxbXSk6W107CiAgICBmb3IoY29uc3QgaXRlbSBvZiBsaXN0KXtpZighaXRlbXx8IWl0ZW0uaWQpY29udGludWU7Y29uc3QgcmF3PVN0cmluZyhpdGVtLmlzc3VlX2RhdGV8fCcnKTsKICAgICAgY29uc3QgbG9jYWxEYXRlPXJhdy5pbmNsdWRlcygnVCcpJiZOdW1iZXIuaXNGaW5pdGUoRGF0ZS5wYXJzZShyYXcpKT9uZXcgSW50bC5EYXRlVGltZUZvcm1hdCgnc3YtU0UnLHt0aW1lWm9uZTonRXVyb3BlL1ByYWd1ZScseWVhcjonbnVtZXJpYycsbW9udGg6JzItZGlnaXQnLGRheTonMi1kaWdpdCd9KS5mb3JtYXQobmV3IERhdGUocmF3KSk6cmF3OwogICAgICBjb25zdCBpc3N1ZWQ9cGFyc2VEYXRlKGxvY2FsRGF0ZSk7CiAgICAgIGNvbnN0IGVudHJ5",
      "PXtpZDpTdHJpbmcoaXRlbS5pZCksZGF0ZTppc3N1ZWQ/LmRhdGV8fG51bGwsZGlhZ25vc2lzOmNsZWFuKGl0ZW0uZGlhZ25vc2lzPy5jb2RlX3dpdGhfZG90fHxpdGVtLmRpYWdub3Npcz8uY29kZSkucmVwbGFjZSgvXC4vZywnJyksaWNwOlN0cmluZyhpdGVtLmluc3VyYW5jZV93b3Jrc3BhY2U/LmljcHx8JycpLGFjdGlvbnM6cGFyc2VBY3Rpb25Db3VudChpdGVtLmFjdGlvbnNfY291bnRfdG90YWwpLGNvdW50OmNvdW50VmlzaXRzKGl0ZW0uZnRfYWN0aW9ucyksbG9hZGVkOkRhdGUubm93KCl9OwogICAgICB0aWNrZXRzPXRpY2tldHMuZmlsdGVyKHRpY2tldD0+dGlja2V0LmlkIT09ZW50cnkuaWQpO3RpY2tldHMucHVzaChlbnRyeSk7CiAgICB9CiAgICBjYWNoZS5zZXQoaW5mby5wYXRpZW50SWQsdGlja2V0cyk7aWYoY2FjaGUuc2l6ZT41KWNhY2hlLmRlbGV0ZShjYWNoZS5rZXlzKCkubmV4dCgpLnZhbHVlKTtzY2hlZHVsZSgpOwogIH0KICBjb25zdCBvcmlnaW5hbEZldGNoPXdpbmRvdy5mZXRjaDsKICB3aW5kb3cuZmV0Y2g9ZnVuY3Rpb24oaW5wdXQsaW5pdCl7Y29uc3QgaW5mbz1lbmRwb2ludCh0eXBlb2YgaW5wdXQ9PT0nc3RyaW5nJ3x8aW5wdXQgaW5zdGFuY2VvZiBVUkw/U3RyaW5nKGlucHV0KTppbnB1dC51cmwsU3RyaW5nKGluaXQ/Lm1ldGhvZHx8aW5wdXQ/Lm1ldGhvZHx8J0dFVCcpLnRvVXBwZXJDYXNlKCkpOwogICAgY29uc3QgcmVzdWx0PW9yaWdpbmFsRmV0Y2guYXBwbHkodGhpcyxhcmd1bWVudHMpO2lmKGluZm8pcmVzdWx0",
      "LnRoZW4ocmVzcG9uc2U9PnJlc3BvbnNlLmNsb25lKCkuanNvbigpLnRoZW4oYm9keT0+YWJzb3JiKGluZm8scmVzcG9uc2Uuc3RhdHVzLGJvZHkpLCgpPT5hYnNvcmIoaW5mbyxyZXNwb25zZS5zdGF0dXMsbnVsbCkpLCgpPT57fSk7cmV0dXJuIHJlc3VsdDsKICB9OwogIGNvbnN0IG9wZW49WE1MSHR0cFJlcXVlc3QucHJvdG90eXBlLm9wZW4sc2VuZD1YTUxIdHRwUmVxdWVzdC5wcm90b3R5cGUuc2VuZCxyZXF1ZXN0cz1uZXcgV2Vha01hcCgpOwogIFhNTEh0dHBSZXF1ZXN0LnByb3RvdHlwZS5vcGVuPWZ1bmN0aW9uKG1ldGhvZCx1cmwpe3JlcXVlc3RzLnNldCh0aGlzLGVuZHBvaW50KFN0cmluZyh1cmwpLFN0cmluZyhtZXRob2QpLnRvVXBwZXJDYXNlKCkpKTtyZXR1cm4gb3Blbi5hcHBseSh0aGlzLGFyZ3VtZW50cyk7fTsKICBYTUxIdHRwUmVxdWVzdC5wcm90b3R5cGUuc2VuZD1mdW5jdGlvbigpe2NvbnN0IGluZm89cmVxdWVzdHMuZ2V0KHRoaXMpO2lmKGluZm8pdGhpcy5hZGRFdmVudExpc3RlbmVyKCdsb2FkZW5kJywoKT0+e2xldCBib2R5PW51bGw7dHJ5e2JvZHk9dGhpcy5yZXNwb25zZVR5cGU9PT0nanNvbic/dGhpcy5yZXNwb25zZTpKU09OLnBhcnNlKHRoaXMucmVzcG9uc2VUZXh0KTt9Y2F0Y2goXyl7fWFic29yYihpbmZvLHRoaXMuc3RhdHVzLGJvZHkpO30se29uY2U6dHJ1ZX0pO3JldHVybiBzZW5kLmFwcGx5KHRoaXMsYXJndW1lbnRzKTt9OwogIGZ1bmN0aW9uIHNldFRleHQobm9kZSx0ZXh0KXtpZihub2RlLnRleHRDb250ZW50",
      "IT09dGV4dClub2RlLnRleHRDb250ZW50PXRleHQ7fQogIGZ1bmN0aW9uIHN5bmNDb3VudHMoKXsKICAgIGZvcihjb25zdCBbZGV0YWlscyxyb3ddb2Ygcm93cylpZighZGV0YWlscy5pc0Nvbm5lY3RlZHx8IXByZWZzLmNvdW50KXtyb3cucmVtb3ZlKCk7cm93cy5kZWxldGUoZGV0YWlscyk7fQogICAgaWYoIXByZWZzLmNvdW50KXJldHVybjsKICAgIGZvcihjb25zdCBkZXRhaWxzIG9mIGRvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGwoJy5mdC10aWNrZXQtZGV0YWlscycpKXsKICAgICAgbGV0IHJvdz1yb3dzLmdldChkZXRhaWxzKTtjb25zdCBzb3VyY2U9Wy4uLmRldGFpbHMucXVlcnlTZWxlY3RvckFsbCgndHInKV0uZmluZChyb3c9PmNsZWFuKHJvdy5jZWxsc1swXT8udGV4dENvbnRlbnQpLnJlcGxhY2UoLzokLywnJyk9PT0ncG9jZXQgdnlrb251Jyk7CiAgICAgIGlmKCFzb3VyY2Upe2lmKHJvdyl7cm93LnJlbW92ZSgpO3Jvd3MuZGVsZXRlKGRldGFpbHMpO31jb250aW51ZTt9CiAgICAgIGlmKCFyb3cpe3Jvdz1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCd0cicpO3Jvdy5kYXRhc2V0LmZ5emlvbkZ0VmlzaXRDb3VudD0ndHJ1ZSc7Y29uc3QgbGFiZWw9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgndGQnKSx2YWx1ZT1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCd0ZCcpLHN0cm9uZz1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdzdHJvbmcnKTtsYWJlbC50ZXh0Q29udGVudD0nUG/EjWV0IG7DoXbFoXTEm3Y6Jzt2YWx1ZS5hcHBlbmQoc3Ryb25nKTtyb3cu",
      "YXBwZW5kKGxhYmVsLHZhbHVlKTtzb3VyY2UuYWZ0ZXIocm93KTtyb3dzLnNldChkZXRhaWxzLHJvdyk7fQogICAgICBjb25zdCBjYXJkPWRldGFpbHMuY2xvc2VzdCgnLnEtZXhwYW5zaW9uLWl0ZW0nKSx0aXRsZT1jYXJkPy5xdWVyeVNlbGVjdG9yKCcuZnQtdGl0bGUnKT8udGV4dENvbnRlbnR8fCcnLGRhdGVNYXRjaD0vKFxkezEsMn1cLlxzKlxkezEsMn1cLlxzKlxkezR9fFxkezR9LVxkezJ9LVxkezJ9KS8uZXhlYyh0aXRsZSksaXNzdWVkPWRhdGVNYXRjaD9wYXJzZURhdGUoZGF0ZU1hdGNoWzFdKTpudWxsOwogICAgICBjb25zdCBpY3BSb3c9Wy4uLmRldGFpbHMucXVlcnlTZWxlY3RvckFsbCgndHInKV0uZmluZChyb3c9PmNsZWFuKHJvdy5jZWxsc1swXT8udGV4dENvbnRlbnQpLnJlcGxhY2UoLzokLywnJyk9PT0naWNwJyksaWNwPWljcFJvdz8uY2VsbHNbMV0/LnRleHRDb250ZW50LnRyaW0oKTsKICAgICAgY29uc3Qgbm9ybWFsaXplZFRpdGxlPWNsZWFuKHRpdGxlKS5yZXBsYWNlKC9cLi9nLCcnKSxhY3Rpb25zPXBhcnNlQWN0aW9uQ291bnQoc291cmNlLmNlbGxzWzFdPy50ZXh0Q29udGVudCk7CiAgICAgIGNvbnN0IGNhbmRpZGF0ZXM9KGNhY2hlLmdldChwYXRpZW50KCkpfHxbXSkuZmlsdGVyKHRpY2tldD0+dGlja2V0LmRhdGU9PT1pc3N1ZWQ/LmRhdGUmJnRpY2tldC5pY3A9PT1pY3AmJnRpY2tldC5kaWFnbm9zaXMmJm5vcm1hbGl6ZWRUaXRsZS5zcGxpdCgvW15hLXowLTldKy8pLmluY2x1ZGVzKHRpY2tldC5kaWFnbm9zaXMpJiZh",
      "Y3Rpb25zIT09bnVsbCYmdGlja2V0LmFjdGlvbnM9PT1hY3Rpb25zKTsKICAgICAgY29uc3QgdmFsdWU9cm93LnF1ZXJ5U2VsZWN0b3IoJ3N0cm9uZycpOwogICAgICBpZihjYW5kaWRhdGVzLmxlbmd0aD09PTEmJmNhbmRpZGF0ZXNbMF0uY291bnQhPT1udWxsKXtzZXRUZXh0KHZhbHVlLFN0cmluZyhjYW5kaWRhdGVzWzBdLmNvdW50KSk7cm93LnRpdGxlPSdKZWRpbmXEjW7DqSBuw6F2xaF0xJt2eSBzIGFsZXNwb8WIIGplZG7DrW0gemFwc2Fuw71tIHbDvWtvbmVtIHRvaG90byBGVCBwb3VrYXp1LiBWw61jZSB2w71rb27FryBwxZlpIGplZG7DqSBuw6F2xaF0xJt2xJsgc2UgcG/EjcOtdMOhIGplZG5vdS4gU3RhdiBwb2RsZSBwb3NsZWRuw61obyBuYcSNdGVuw60gcG91a2F6dS4nO30KICAgICAgZWxzZXtzZXRUZXh0KHZhbHVlLCdOZWx6ZSBvdsSbxZlpdCcpO3Jvdy50aXRsZT1jYW5kaWRhdGVzLmxlbmd0aD4xPydQb3VrYXogbmVsemUgamVkbm96bmHEjW7EmyBwxZlpxZlhZGl0Lic6J1BybyBvdsSbxZllbsOtIHBvxI10dSBvYm5vdnRlIMO6ZGFqZSBwb3VrYXrFryB2ZSBGeXppb251LiBOw6F2xaF0xJt2eSBiZXogcMWZacWZYXplbsO9Y2ggdsO9a29uxa8gc2UgbmV6YXBvxI3DrXTDoXZhasOtLic7fQogICAgfQogIH0KICBmdW5jdGlvbiBzeW5jRGVhZGxpbmVzKCl7CiAgICBmb3IoY29uc3QgW2ZpZWxkLGhpbnRdb2YgaGludHMpaWYoIWZpZWxkLmlzQ29ubmVjdGVkfHwhcHJlZnMuZGVhZGxpbmUpe2hpbnQucmVtb3ZlKCk7aGludHMuZGVsZXRl",
      "KGZpZWxkKTt9CiAgICBpZighcHJlZnMuZGVhZGxpbmUpcmV0dXJuOwogICAgZm9yKGNvbnN0IGZvcm0gb2YgZG9jdW1lbnQucXVlcnlTZWxlY3RvckFsbCgnZm9ybS5xLWZvcm0nKSl7CiAgICAgIGNvbnN0IGZpZWxkcz1bLi4uZm9ybS5xdWVyeVNlbGVjdG9yQWxsKCdsYWJlbC5xLWZpZWxkJyldOwogICAgICBpZighZmllbGRzLnNvbWUoZmllbGQ9PmNsZWFuKGZpZWxkLnF1ZXJ5U2VsZWN0b3IoJy5xLWZpZWxkX19iZWZvcmUgcCcpPy50ZXh0Q29udGVudCkucmVwbGFjZSgvXCovZywnJykudHJpbSgpPT09J2ljcCB6YWRhdGVsZScpfHwhZmllbGRzLnNvbWUoZmllbGQ9PmNsZWFuKGZpZWxkLnF1ZXJ5U2VsZWN0b3IoJy5xLWZpZWxkX19iZWZvcmUgcCcpPy50ZXh0Q29udGVudCkucmVwbGFjZSgvXCovZywnJykudHJpbSgpPT09J2RhdHVtIGV4cGlyYWNlJykpY29udGludWU7CiAgICAgIGNvbnN0IGlzc3VlPWZpZWxkcy5maWx0ZXIoZmllbGQ9PmNsZWFuKGZpZWxkLnF1ZXJ5U2VsZWN0b3IoJy5xLWZpZWxkX19iZWZvcmUgcCcpPy50ZXh0Q29udGVudCkucmVwbGFjZSgvXCovZywnJykudHJpbSgpPT09J2RhdHVtIHZ5c3RhdmVuaScpO2lmKGlzc3VlLmxlbmd0aCE9PTEpY29udGludWU7CiAgICAgIGNvbnN0IGZpZWxkPWlzc3VlWzBdLGlucHV0PWZpZWxkLnF1ZXJ5U2VsZWN0b3IoJ2lucHV0LnEtZmllbGRfX25hdGl2ZScpO2lmKCFpbnB1dCljb250aW51ZTsKICAgICAgbGV0IGhpbnQ9aGludHMuZ2V0KGZpZWxkKTtpZighaGludCl7aGludD1kb2N1",
      "bWVudC5jcmVhdGVFbGVtZW50KCdwJyk7aGludC5kYXRhc2V0LmZ5emlvbkZ0RGVhZGxpbmU9J3RydWUnO2hpbnQuc2V0QXR0cmlidXRlKCdyb2xlJywnc3RhdHVzJyk7aGludC5zdHlsZS5jc3NUZXh0PSdib3gtc2l6aW5nOmJvcmRlci1ib3g7d2lkdGg6MTAwJTttYXJnaW46NHB4IDAgMTBweDtwYWRkaW5nOjVweCA4cHg7Ym9yZGVyLWxlZnQ6MnB4IHNvbGlkICNkY2U0ZTg7Y29sb3I6IzUyNjU3MTtmb250OjEycHgvMS40NSBBcmlhbCxzYW5zLXNlcmlmJztsZXQgYW5jaG9yPWZpZWxkO3doaWxlKGFuY2hvci5wYXJlbnRFbGVtZW50IT09Zm9ybSYmYW5jaG9yLnBhcmVudEVsZW1lbnQ/LmNsYXNzTGlzdC5jb250YWlucygncm93JykpYW5jaG9yPWFuY2hvci5wYXJlbnRFbGVtZW50O2FuY2hvci5hZnRlcihoaW50KTtoaW50cy5zZXQoZmllbGQsaGludCk7fQogICAgICBjb25zdCBkYXRlPXBhcnNlRGF0ZShpbnB1dC52YWx1ZSksbm93PXBhcnNlRGF0ZSh0b2RheSgpKTtsZXQgd2FybmluZz1mYWxzZSx0ZXh0OwogICAgICBpZighaW5wdXQudmFsdWUudHJpbSgpKXRleHQ9J1BvIHphZMOhbsOtIGRhdGEgdnlzdGF2ZW7DrSB6b2JyYXrDrW0gNDBkZW5uw60gbGjFr3R1IHBybyBwcnZuw60gbsOhdsWhdMSbdnUuJzsKICAgICAgZWxzZSBpZighZGF0ZSl7d2FybmluZz10cnVlO3RleHQ9J0RhdHVtIHZ5c3RhdmVuw60gbmVuw60gcGxhdG7DqS4gTGjFr3R1IG5lbHplIHZ5cG/EjcOtdGF0Lic7fQogICAgICBlbHNle2NvbnN0IGRheXM9TWF0aC5yb3VuZCgo",
      "bm93Lm1zLWRhdGUubXMpLzg2NDAwMDAwKSxsYXN0PWxhYmVsRGF0ZShuZXcgRGF0ZShkYXRlLm1zKzQwKjg2NDAwMDAwKS50b0lTT1N0cmluZygpLnNsaWNlKDAsMTApKTt3YXJuaW5nPWRheXM8MHx8ZGF5cz40MDsKICAgICAgICB0ZXh0PWRheXM8MD8nRGF0dW0gdnlzdGF2ZW7DrSBqZSB2IGJ1ZG91Y25vc3RpLiBaa29udHJvbHVqdGUgamVqLic6ZGF5cz40MD8nT2QgdnlzdGF2ZW7DrSAnK2RheXMrJyBkbsOtLiBMaMWvdGEgNDAgZG7DrSBwcm8gcHJ2bsOtIG7DoXbFoXTEm3Z1IHNrb27EjWlsYSAnK2xhc3QrJyAocMWZZWtyb8SNZW5hIG8gJysoZGF5cy00MCkrJyBkbsOtKS4nOmRheXM9PT00MD8nRG5lcyBqZSBwb3NsZWRuw60gZGVuIDQwZGVubsOtIGxoxa90eSBwcm8gcHJ2bsOtIG7DoXbFoXTEm3Z1ICgnK2xhc3QrJykuJzonT2QgdnlzdGF2ZW7DrSAnK2RheXMrJyBkbsOtIHogNDAuIFBydm7DrSBuw6F2xaF0xJt2YSBuZWpwb3pkxJtqaSAnK2xhc3QrJzsgemLDvXbDoSAnKyg0MC1kYXlzKSsnIGRuw60uJzsKICAgICAgfQogICAgICBzZXRUZXh0KGhpbnQsdGV4dCk7aGludC5kYXRhc2V0Lndhcm5pbmc9U3RyaW5nKHdhcm5pbmcpO2hpbnQuc3R5bGUuY29sb3I9d2FybmluZz8nI2EzM2QyYyc6JyM1MjY1NzEnO2hpbnQuc3R5bGUuYm9yZGVyQ29sb3I9d2FybmluZz8nI2Q2OTc4OSc6JyNkY2U0ZTgnOwogICAgfQogIH0KICBmdW5jdGlvbiBtb2R1bGVzKCl7CiAgICBpZihjb3VudENvbnRyb2w/LmlzQ29ubmVjdGVkJiZkZWFkbGluZUNvbnRy",
      "b2w/LmlzQ29ubmVjdGVkKXJldHVybjsKICAgIGNvbnN0IHJvb3Q9Wy4uLmRvY3VtZW50LmRvY3VtZW50RWxlbWVudC5jaGlsZHJlbl0ubWFwKG5vZGU9Pm5vZGUuc2hhZG93Um9vdCkuZmluZChyb290PT5yb290Py5xdWVyeVNlbGVjdG9yKCcjcGx1cy1ib29raW5nTW9kdWxlJykpOwogICAgY29uc3QgZ3JvdXA9cm9vdD8ucXVlcnlTZWxlY3RvcignI3BsdXMtYm9va2luZ01vZHVsZScpPy5jbG9zZXN0KCdkZXRhaWxzJyk/LnF1ZXJ5U2VsZWN0b3IoJy5wbHVzLXN3aXRjaGVzJyk7aWYoIWdyb3VwKXJldHVybjsKICAgIGZvcihjb25zdCBba2V5LGlkLHRleHRdb2YgW1snY291bnQnLCdwbHVzLWZ0VmlzaXRDb3VudCcsJ1BvxI1ldCBuw6F2xaF0xJt2IHUgRlQgcG91a2F6dSddLFsnZGVhZGxpbmUnLCdwbHVzLWZ0QWNjZXB0YW5jZURlYWRsaW5lJywnTGjFr3RhIDQwIGRuw60gcMWZaSBwxZlpamV0w60gRlQgcG91a2F6dSddXSl7CiAgICAgIGNvbnN0IGxhYmVsPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2xhYmVsJyksaW5wdXQ9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnaW5wdXQnKTtpbnB1dC50eXBlPSdjaGVja2JveCc7aW5wdXQuaWQ9aWQ7aW5wdXQuY2hlY2tlZD1wcmVmc1trZXldO2lucHV0Lm9uY2hhbmdlPSgpPT57cHJlZnNba2V5XT1pbnB1dC5jaGVja2VkO3NhdmUoKTt9O2xhYmVsLmFwcGVuZChpbnB1dCwnICcrdGV4dCk7Z3JvdXAuaW5zZXJ0QmVmb3JlKGxhYmVsLGdyb3VwLnF1ZXJ5U2VsZWN0b3IoJ2ZpZWxkc2V0JykpO2lmKGtleT09",
      "PSdjb3VudCcpY291bnRDb250cm9sPWlucHV0O2Vsc2UgZGVhZGxpbmVDb250cm9sPWlucHV0OwogICAgfQogIH0KICBmdW5jdGlvbiBzeW5jKCl7cXVldWVkPWZhbHNlO2NvbnN0IGN1cnJlbnQ9cGF0aWVudCgpO2lmKGN1cnJlbnQhPT1sYXN0UGF0aWVudCl7Y2FjaGUuY2xlYXIoKTtsYXN0UGF0aWVudD1jdXJyZW50O31tb2R1bGVzKCk7c3luY0NvdW50cygpO3N5bmNEZWFkbGluZXMoKTt9CiAgZnVuY3Rpb24gc2NoZWR1bGUoKXtpZihxdWV1ZWQpcmV0dXJuO3F1ZXVlZD10cnVlO3NldFRpbWVvdXQoc3luYyw4MCk7fQogIGZ1bmN0aW9uIHN0YXJ0KCl7bmV3IE11dGF0aW9uT2JzZXJ2ZXIoc2NoZWR1bGUpLm9ic2VydmUoZG9jdW1lbnQuYm9keSx7Y2hpbGRMaXN0OnRydWUsc3VidHJlZTp0cnVlfSk7ZG9jdW1lbnQuYWRkRXZlbnRMaXN0ZW5lcignaW5wdXQnLHNjaGVkdWxlLHRydWUpO2RvY3VtZW50LmFkZEV2ZW50TGlzdGVuZXIoJ2NoYW5nZScsc2NoZWR1bGUsdHJ1ZSk7c2V0SW50ZXJ2YWwoc2NoZWR1bGUsMTAwMCk7c3luYygpO30KICBpZihkb2N1bWVudC5yZWFkeVN0YXRlPT09J2xvYWRpbmcnKWRvY3VtZW50LmFkZEV2ZW50TGlzdGVuZXIoJ0RPTUNvbnRlbnRMb2FkZWQnLHN0YXJ0LHtvbmNlOnRydWV9KTtlbHNlIHN0YXJ0KCk7Cn0pKCk7CgoKLy8gR3JvdXAgdGhlIGV4aXN0aW5nIGNvbnRyb2xzOyB0aGVpciB2YWx1ZXMgYW5kIGV2ZW50IGhhbmRsZXJzIHN0YXkgYXR0YWNoZWQuCigoKSA9PiB7CiAgJ3VzZSBzdHJpY3QnOwogIGlmKHR5",
      "cGVvZiBkb2N1bWVudD09PSd1bmRlZmluZWQnfHx3aW5kb3cuX19meXppb25TdGFibGVNb2R1bGVDYXRlZ29yaWVzKXJldHVybjsKICB3aW5kb3cuX19meXppb25TdGFibGVNb2R1bGVDYXRlZ29yaWVzPXRydWU7CiAgY29uc3QgZGVmaW5pdGlvbnM9WwogICAgWydwbHVzLXNlYXJjaC1tb2R1bGVzJywnSGxlZMOhbsOtIHRlcm3DrW7FrycsWydwbHVzLWluY2x1ZGVPdmVydGltZScsJ3BsdXMtc2VyaWVzTW9kdWxlJ11dLAogICAgWydwbHVzLWJvb2tpbmctbW9kdWxlcycsJ1DFmcOtcHJhdmEgbsOhdsWhdMSbdnknLFsncGx1cy1ib29raW5nTW9kdWxlJywncGx1cy1zaG93UHJlcGFyYXRpb25NZXNzYWdlcyddXSwKICAgIFsncGx1cy1mdC1tb2R1bGVzJywnRlQgcG91a2F6eScsWydwbHVzLXZvdWNoZXJDb3VudGVyJywncGx1cy1mdFZpc2l0Q291bnQnLCdwbHVzLWZ0QWNjZXB0YW5jZURlYWRsaW5lJ11dLAogICAgWydwbHVzLXJlcG9ydC1tb2R1bGVzJywnWsOhdsSbcmXEjW7DqSB6cHLDoXZ5JyxbJ3BsdXMtcmVwb3J0UHJpbnQnLCdwbHVzLXJlcG9ydENsZWFudXAnXV0sCiAgICBbJ3BsdXMtY2FsZW5kYXItbW9kdWxlcycsJ0thbGVuZMOhxZkgYSB0ZXJhcGV1dGknLFsncGx1cy1jYWxlbmRhcldlZWtMYWJlbCcsJ3BsdXMtdGhlcmFwaXN0c01vZHVsZScsJ3BsdXMtdGhlcmFwaXN0QXV0b0hpZGUnXV0KICBdOwogIGZ1bmN0aW9uIHN5bmMoKXsKICAgIGNvbnN0IHJvb3Q9Wy4uLmRvY3VtZW50LmRvY3VtZW50RWxlbWVudC5jaGlsZHJlbl0ubWFwKG5v",
      "ZGU9Pm5vZGUuc2hhZG93Um9vdCkuZmluZChyb290PT5yb290Py5nZXRFbGVtZW50QnlJZCgncGx1cy1ib29raW5nTW9kdWxlJykpOwogICAgY29uc3QgcGFyZW50PXJvb3Q/LmdldEVsZW1lbnRCeUlkKCdwbHVzLWJvb2tpbmdNb2R1bGUnKT8uY2xvc2VzdCgnZGV0YWlscycpPy5xdWVyeVNlbGVjdG9yKCcucGx1cy1zd2l0Y2hlcycpOwogICAgaWYoIXBhcmVudClyZXR1cm47CiAgICBpZighcm9vdC5nZXRFbGVtZW50QnlJZCgncGx1cy1jYXRlZ29yeS1zdHlsZScpKXsKICAgICAgY29uc3Qgc3R5bGU9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnc3R5bGUnKTtzdHlsZS5pZD0ncGx1cy1jYXRlZ29yeS1zdHlsZSc7CiAgICAgIHN0eWxlLnRleHRDb250ZW50PScucGx1cy1tb2R1bGUtZ3JvdXB7bWluLXdpZHRoOjA7bWFyZ2luOjEwcHggMDtwYWRkaW5nOjhweCAxMnB4O2JvcmRlcjoxcHggc29saWQgI2Q5ZTFlODtib3JkZXItcmFkaXVzOjhweH0ucGx1cy1tb2R1bGUtZ3JvdXAgbGVnZW5ke3BhZGRpbmc6MCA1cHg7Zm9udC13ZWlnaHQ6NjAwfSc7cm9vdC5hcHBlbmQoc3R5bGUpOwogICAgfQogICAgZGVmaW5pdGlvbnMuZm9yRWFjaCgoW2lkLHRpdGxlLGlkc10saW5kZXgpPT57CiAgICAgIGxldCBncm91cD1yb290LmdldEVsZW1lbnRCeUlkKGlkKTsKICAgICAgaWYoIWdyb3VwKXtncm91cD1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdmaWVsZHNldCcpO2dyb3VwLmlkPWlkO2dyb3VwLmNsYXNzTmFtZT0ncGx1cy1tb2R1bGUtZ3JvdXAnO2NvbnN0IGxl",
      "Z2VuZD1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdsZWdlbmQnKTtsZWdlbmQudGV4dENvbnRlbnQ9dGl0bGU7Z3JvdXAuYXBwZW5kKGxlZ2VuZCk7cGFyZW50LmFwcGVuZChncm91cCk7fQogICAgICBsZXQgYXQ9MTsKICAgICAgZm9yKGNvbnN0IGNvbnRyb2xJZCBvZiBpZHMpe2NvbnN0IGxhYmVsPXJvb3QuZ2V0RWxlbWVudEJ5SWQoY29udHJvbElkKT8uY2xvc2VzdCgnbGFiZWwnKTtpZihsYWJlbCYmZ3JvdXAuY2hpbGRyZW5bYXRdIT09bGFiZWwpZ3JvdXAuaW5zZXJ0QmVmb3JlKGxhYmVsLGdyb3VwLmNoaWxkcmVuW2F0XXx8bnVsbCk7aWYobGFiZWwpYXQrKzt9CiAgICAgIGlmKHBhcmVudC5jaGlsZHJlbltpbmRleF0hPT1ncm91cClwYXJlbnQuaW5zZXJ0QmVmb3JlKGdyb3VwLHBhcmVudC5jaGlsZHJlbltpbmRleF18fG51bGwpOwogICAgfSk7CiAgfQogIGZ1bmN0aW9uIHN0YXJ0KCl7c3luYygpO3NldEludGVydmFsKHN5bmMsMTAwMCk7fQogIGlmKGRvY3VtZW50LnJlYWR5U3RhdGU9PT0nbG9hZGluZycpZG9jdW1lbnQuYWRkRXZlbnRMaXN0ZW5lcignRE9NQ29udGVudExvYWRlZCcsc3RhcnQse29uY2U6dHJ1ZX0pO2Vsc2Ugc3RhcnQoKTsKfSkoKTsK",
    ].join('');
function validateSource(source) {
  if(typeof source!=='string'||source.length>4000000)throw Error('Neplatný nebo příliš velký soubor.');
  const header=/^\s*\/\/\s*==UserScript==[\s\S]*?^\s*\/\/\s*==\/UserScript==[^\r\n]*/m.exec(source);
  if(!header||!/^\s*\/\/\s*@name\s+[^\r\n]*Fyzion\+/im.test(header[0])||!/^\s*\/\/\s*@match\s+https:\/\/app\.fyzion\.cz\//im.test(header[0]))throw Error('Vyberte skutečný Fyzion+ .user.js pro app.fyzion.cz.');
  return {headerEnd:header.index+header[0].length,version:header[0].match(/^\s*\/\/\s*@version\s+([^\r\n]+)/m)?.[1]?.trim()||'neuvedena'};
}
function syntaxCheck(source) {
  try { new Function(source); return 'Kontrola syntaxe úspěšná.'; }
  catch(e) { if(e instanceof EvalError||/unsafe-eval|content security policy/i.test(e.message))return 'Prohlížeč blokuje kontrolu syntaxe (CSP); zkontrolujte kód v Tampermonkey.'; throw Error('Chyba syntaxe: '+e.message); }
}
function applyPackage(source,pkg) {
  const meta=validateSource(source);
  if(!pkg||pkg.format!=='fyzion-plus-patch-v1'||typeof pkg.title!=='string'||pkg.title.length>150||!/^FYZION_[A-Z0-9_]{5,100}$/.test(pkg.marker)||!Array.isArray(pkg.edits)||!pkg.edits.length||pkg.edits.length>30)throw Error('Nepodporovaný formát aktualizačního balíčku.');
  if(source.includes(pkg.marker))throw Error('Tato aktualizace již byla použita.');
  if(pkg.versions!==undefined&&(!Array.isArray(pkg.versions)||!pkg.versions.includes(meta.version)))throw Error('Balíček není určen pro verzi '+meta.version+'.');
  if(pkg.requires!==undefined&&(!Array.isArray(pkg.requires)||pkg.requires.some(k=>typeof k!=='string'||!k||!source.includes(k))))throw Error('Chybí požadovaná část zdrojového kódu.');
  let result=source;
  for(const edit of pkg.edits){
    if(!edit||typeof edit.find!=='string'||!edit.find||typeof edit.replace!=='string'||edit.replace.length>1000000||/==\/?UserScript==/.test(edit.replace))throw Error('Neplatná operace v balíčku.');
    const index=result.indexOf(edit.find);
    if(index<meta.headerEnd||result.indexOf(edit.find,index+1)!==-1)throw Error('Místo úpravy není jednoznačné nebo je v metadatech. Skript nebyl změněn.');
    result=result.slice(0,index)+edit.replace+result.slice(index+edit.find.length);
  }
  if(!result.includes(pkg.marker))throw Error('Balíček neobsahuje svůj identifikátor.');
  validateSource(result);const status=syntaxCheck(result);return {result,status,version:meta.version,title:pkg.title};
}
function downloadScript(result,name){
  const url=URL.createObjectURL(new Blob([result],{type:'text/javascript;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
}

const snapshotPattern=()=>/^(\s*const fzUpdaterSnapshot = )(?:"[A-Za-z0-9+/=]*"|\[\n(?:[ \t]*"[A-Za-z0-9+/=]*",?\n)*[ \t]*\]\.join\(''\))(;[ \t]*)$/gm;
function stripSnapshot(source){
  const hits=[...source.matchAll(snapshotPattern())];
  if(hits.length!==1)throw Error('Chybí jednoznačný lokální otisk skriptu.');
  return source.replace(snapshotPattern(),(_m,a,b)=>a+'""'+b);
}
function encodeSource(source){
  const bytes=new TextEncoder().encode(source);let binary='';
  for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
  return btoa(binary);
}
function decodeSource(encoded){return new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)));}
function sealSource(source){
  const clean=stripSnapshot(source);validateSource(clean);
  const encoded=encodeSource(clean);
  const lines=encoded.match(/.{1,1024}/g)||[];
  return clean.replace(snapshotPattern(),(_m,a,b)=>a+'[\n'+lines.map(s=>'      "'+s+'",').join('\n')+'\n    ].join(\'\')'+b);
}
function normalizeSnapshot(source){
  const clean=stripSnapshot(source);if(!clean.includes('FYZION_EMBEDDED_UPDATER_V2'))throw Error('Chybí aktualizátor 2.0.');
  validateSource(clean);return clean;
}


      const settings=el('settings');if(!settings||settings.querySelector('#fyzion-embedded-updater'))return;
      const details=document.createElement('details');details.id='fyzion-embedded-updater';
      const summary=document.createElement('summary');summary.textContent='Aktualizátor JSON · 2.2';
      const intro=document.createElement('p');intro.className='muted';intro.textContent='Vyberte pouze důvěryhodný JSON balíček. Zdroj skriptu je součástí nainstalované verze. Nic se neodesílá na internet.';
      const status=document.createElement('p');status.className='muted';status.setAttribute('role','status');status.style.whiteSpace='pre-wrap';
      const label=document.createElement('label');label.textContent='Aktualizační balíček (.json)';
      const pack=document.createElement('input');pack.type='file';pack.accept='.json,application/json';pack.setAttribute('aria-label','Aktualizační balíček');label.append(pack);
      const button=document.createElement('button');button.type='button';button.textContent='Vytvořit aktualizovaný skript';button.style.cssText='width:100%;background:#a52352;color:white;border:0;border-radius:7px;padding:10px;margin:6px 0;';
      const backup=document.createElement('button');backup.type='button';backup.textContent='Stáhnout zálohu současné verze';
      const advanced=document.createElement('details');const advTitle=document.createElement('summary');advTitle.textContent='Pokročilé: použít jiný aktuální skript';
      const manual=document.createElement('input');manual.type='file';manual.accept='.js,.txt';manual.setAttribute('aria-label','Volitelný aktuální skript');advanced.append(advTitle,manual);
      const hint=document.createElement('p');hint.className='muted';hint.textContent='Po vytvoření nahraďte současný skript v Tampermonkey a obnovte Fyzion. Pokud jste zdroj ručně měnili mimo aktualizátor, použijte Pokročilé a vyberte skutečný aktuální soubor, jinak by se změny ztratily. Instalaci potvrzujete ručně.';
      let local=null,busy=false;
      try{local=normalizeSnapshot(decodeSource(fzUpdaterSnapshot));status.textContent='Zdroj připraven · '+validateSource(local).version+' · vyberte JSON.';}catch(e){status.textContent='Zdroj nelze načíst: '+e.message+' Použijte Pokročilé.';}
      const sync=()=>{button.disabled=busy||!pack.files.length||(!local&&!manual.files.length);backup.disabled=busy||!local;};
      pack.onchange=manual.onchange=sync;
      backup.onclick=()=>{try{downloadScript(sealSource(local),'fyzion-plus-backup.user.js');}catch(e){status.textContent=e.message;}};
      button.onclick=async()=>{if(button.disabled)return;busy=true;sync();try{
        const f=pack.files[0];if(f.size>2000000)throw Error('Balíček je příliš velký.');
        let source=local;
        if(manual.files.length){const file=manual.files[0];if(file.size>10000000)throw Error('Soubor je příliš velký.');source=normalizeSnapshot((await file.text()).replace(/\r\n/g,'\n'));}
        const pkg=JSON.parse(await f.text());
        if(!confirm('Použít aktualizaci „'+String(pkg?.title||'bez názvu')+'“? Používejte pouze balíčky, kterým důvěřujete.'))return;
        const out=applyPackage(source,pkg);const sealed=sealSource(out.result);syntaxCheck(sealed);
        downloadScript(sealed,'fyzion-plus-'+out.version+'-updated.user.js');
        status.textContent='Vytvořeno: '+out.title+'\n'+out.status+'\nNainstalujte v Tampermonkey. Aktivní zdroj se zatím nezměnil.';
      }catch(e){status.textContent='Aktualizace zastavena: '+e.message;}finally{busy=false;sync();}};
      details.append(summary,intro,label,button,status,backup,advanced,hint);settings.append(details);sync();
      // FYZION_DRIVE_UPDATES_V1: read-only access to the selected sync folder.
      const driveBox=document.createElement('details');
      const driveHeading=document.createElement('summary');driveHeading.textContent='Google Drive · aktualizace';
      const driveInfo=document.createElement('p');driveInfo.className='muted';driveInfo.textContent='Google Drive pro počítače: vyberte pouze složku Fyzion+ aktualizace. Soubory se načítají lokálně, nic se neodesílá. Nepoužívejte složku s údaji pacientů.';
      const driveStatus=document.createElement('p');driveStatus.className='muted';driveStatus.setAttribute('role','status');driveStatus.style.whiteSpace='pre-wrap';
      const driveButton=text=>{const b=document.createElement('button');b.type='button';b.textContent=text;b.style.margin='4px 0';return b;};
      const connectDrive=driveButton('Připojit složku Google Drive');
      const refreshDrive=driveButton('Zkontrolovat aktualizace');
      const disconnectDrive=driveButton('Odpojit složku');
      const driveSelect=document.createElement('select');driveSelect.setAttribute('aria-label','Dostupná aktualizace');driveSelect.hidden=true;
      const applyDrive=driveButton('Připravit vybranou aktualizaci');applyDrive.hidden=true;
      const copyDrive=driveButton('Kopírovat aktualizovaný skript');copyDrive.hidden=true;
      const saveDrive=driveButton('Uložit aktualizovaný skript');saveDrive.hidden=true;
      const outputDrive=document.createElement('textarea');outputDrive.readOnly=true;outputDrive.hidden=true;outputDrive.rows=5;outputDrive.setAttribute('aria-label','Aktualizovaný kód pro ruční kopírování');
      const linkDrive=document.createElement('a');linkDrive.href='https://drive.google.com/drive/my-drive';linkDrive.target='_blank';linkDrive.rel='noopener noreferrer';linkDrive.textContent='Otevřít Google Drive';
      driveBox.append(driveHeading,driveInfo,linkDrive,connectDrive,refreshDrive,disconnectDrive,driveStatus,driveSelect,applyDrive,copyDrive,saveDrive,outputDrive);
      details.insertBefore(driveBox,label);
      let driveHandle=null,driveBusy=false,driveCandidates=[],driveOutput='';
      const driveSupported=typeof window.showDirectoryPicker==='function'&&typeof indexedDB!=='undefined';
      function driveDb(action,value){return new Promise((resolve,reject)=>{
        const req=indexedDB.open('fyzion-plus-updater-drive-v1',1);
        req.onupgradeneeded=()=>req.result.createObjectStore('folders');
        req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('Úložiště prohlížeče je blokováno.'));
        req.onsuccess=()=>{const db=req.result;let tx,r;
          try{tx=db.transaction('folders',action==='get'?'readonly':'readwrite');const store=tx.objectStore('folders');r=action==='get'?store.get('updates'):action==='put'?store.put(value,'updates'):store.delete('updates');}
          catch(e){db.close();reject(e);return;}
          tx.oncomplete=()=>{db.close();resolve(r.result);};tx.onabort=tx.onerror=()=>{db.close();reject(tx.error||Error('Úložiště není dostupné.'));};
        };
      });}
      function driveReset(){driveCandidates=[];driveSelect.replaceChildren();driveSelect.hidden=true;applyDrive.hidden=true;driveOutput='';outputDrive.value='';outputDrive.hidden=true;copyDrive.hidden=true;saveDrive.hidden=true;}
      function driveSync(){connectDrive.disabled=!driveSupported||driveBusy;refreshDrive.disabled=!driveHandle||driveBusy||!local;disconnectDrive.disabled=!driveHandle||driveBusy;applyDrive.disabled=driveBusy||!driveCandidates.length;driveSelect.disabled=driveBusy;copyDrive.disabled=driveBusy||!driveOutput;saveDrive.disabled=driveBusy||!driveOutput;}
      async function scanDrive(){
        if(!driveHandle||!local)throw Error('Chybí složka nebo zdrojový kód.');
        if(await driveHandle.queryPermission({mode:'read'})!=='granted')throw Error('Povolte čtení složky tlačítkem Zkontrolovat aktualizace.');
        driveReset();let scanned=0,used=0,other=0;const candidates=[];
        for await(const entry of driveHandle.values()){
          if(++scanned>200)throw Error('Složka obsahuje příliš mnoho položek. Vyberte samostatnou složku aktualizací.');
          if(entry.kind!=='file'||!/^fyzion-plus-[a-z0-9._-]+\.json$/i.test(entry.name))continue;
          try{
            const f=await entry.getFile();if(f.size>2000000)throw Error('Příliš velký balíček.');
            const pkg=JSON.parse(await f.text());
            if(pkg.format!=='fyzion-plus-patch-v1'||!/^FYZION_[A-Z0-9_]{5,100}$/.test(pkg.marker))throw Error('Neplatný balíček.');
            if(local.includes(pkg.marker)){used++;continue;}
            applyPackage(local,pkg); // validate against the current snapshot; never execute.
            candidates.push({name:f.name,pkg,modified:f.lastModified});
          }catch(_){other++;}
        }
        candidates.sort((a,b)=>a.modified-b.modified||a.name.localeCompare(b.name,'cs'));driveCandidates=candidates;
        for(const [index,c] of candidates.entries()){const o=document.createElement('option');o.value=String(index);o.textContent=c.pkg.title;driveSelect.append(o);}
        driveSelect.hidden=applyDrive.hidden=!candidates.length;
        driveStatus.textContent='Složka: '+driveHandle.name+'\n'+(candidates.length?'Použitelných aktualizací: '+candidates.length:'Žádná použitelná aktualizace.')+' · Již instalováno: '+used+' · Nekompatibilní/neplatné: '+other+'.';
      }
      connectDrive.onclick=async()=>{if(driveBusy)return;driveBusy=true;driveSync();try{
        const h=await window.showDirectoryPicker({id:'fyzion-updates',mode:'read'});
        if(h.name!=='Fyzion+ aktualizace')throw Error('Vyberte přesně složku Fyzion+ aktualizace, nikoliv celý disk.');
        driveHandle=h;await driveDb('put',h);await scanDrive();
      }catch(e){if(e.name!=='AbortError')driveStatus.textContent='Připojení: '+e.message;}finally{driveBusy=false;driveSync();}};
      refreshDrive.onclick=async()=>{if(driveBusy||!driveHandle)return;driveBusy=true;driveSync();try{
        // Request directly from the user gesture, before any asynchronous storage access.
        if(await driveHandle.requestPermission({mode:'read'})!=='granted')throw Error('Čtení složky nebylo povoleno.');
        await scanDrive();
      }catch(e){driveReset();driveStatus.textContent='Kontrola zastavena: '+e.message;}finally{driveBusy=false;driveSync();}};
      disconnectDrive.onclick=async()=>{if(driveBusy)return;driveBusy=true;driveSync();try{await driveDb('delete');driveHandle=null;driveReset();driveStatus.textContent='Složka odpojena. Pro úplné odebrání oprávnění použijte nastavení webu v prohlížeči.';}catch(e){driveStatus.textContent=e.message;}finally{driveBusy=false;driveSync();}};
      applyDrive.onclick=()=>{if(driveBusy||!local)return;const c=driveCandidates[Number(driveSelect.value)];if(!c)return;
        try{if(!confirm('Použít důvěryhodnou aktualizaci „'+c.pkg.title+'“ ze složky Google Drive?'))return;
          const out=applyPackage(local,c.pkg);const sealed=sealSource(out.result);syntaxCheck(sealed);driveOutput=sealed;
          copyDrive.hidden=saveDrive.hidden=outputDrive.hidden=false;outputDrive.value=sealed;
          driveStatus.textContent='Připraveno: '+out.title+'\n'+out.status+'\nZkopírujte do stávajícího skriptu Tampermonkey a uložte. Aktivní verze se zatím nezměnila.';
        }catch(e){driveOutput='';outputDrive.value='';copyDrive.hidden=saveDrive.hidden=outputDrive.hidden=true;driveStatus.textContent='Aktualizace zastavena: '+e.message;}finally{driveSync();}
      };
      copyDrive.onclick=async()=>{if(!driveOutput)return;outputDrive.focus();outputDrive.select();try{await navigator.clipboard.writeText(driveOutput);driveStatus.textContent='Kód zkopírován. V Tampermonkey nahraďte celý stávající skript (Ctrl+A, Ctrl+V, Ctrl+S).';}catch(_){driveStatus.textContent='Kód označen. Stiskněte Ctrl+C a vložte jej do Tampermonkey.';}};
      saveDrive.onclick=()=>{if(driveOutput)downloadScript(driveOutput,'fyzion-plus-drive-updated.user.js');};
      if(!driveSupported)driveStatus.textContent='Použijte desktopový Chrome nebo Edge s podporou výběru složky.';
      else{driveBusy=true;driveDb('get').then(async h=>{if(h?.kind==='directory'&&h.name==='Fyzion+ aktualizace'){driveHandle=h;driveStatus.textContent='Připojeno: '+h.name+' · klikněte na Zkontrolovat aktualizace.';}else driveStatus.textContent='Připojte složku Google Drive.';}).catch(e=>{driveStatus.textContent='Úložiště nedostupné: '+e.message;}).finally(()=>{driveBusy=false;driveSync();});}
      driveSync();

    })();

    el('search').onclick = async () => {
      clear(); render();
      if (el('search').disabled) return;
      const changes = state.changes;
      resultChanges = changes;
      controller = new AbortController();
      const signal = controller.signal;
      const timeout = setTimeout(() => controller.abort(), TIMEOUTS.search);
      const check = () => {
        if (signal.aborted || changes !== state.changes) throw Error('Hledání bylo zrušeno nebo byla upravena data kalendáře. Spusťte ho znovu.');
      };
      const selected = el('therapist').value, date = el('from').value, days = Number(el('days').value), duration = Number(el('duration').value);
      const seriesEnabled=preferences.seriesModule,seriesCount=Number(el('series-count').value),seriesSingle=el('series-single').checked;
      let firstBefore;
      const transport = { headers: new Headers(state.transport.headers), credentials: state.transport.credentials };
      let patientPreferences;
      try {
        firstBefore=voucherFirstBefore(el('first-within40').checked,el('voucher-issued').value);
        patientPreferences=readPatientPreferences();
        rangeChunks(date, days);
        if (![15, 30, 45, 60].includes(duration)) throw Error('Vyberte délku 15, 30, 45 minut nebo 1 hodinu.');
        if(seriesEnabled&&(!Number.isInteger(seriesCount)||seriesCount<1||seriesCount>30))throw Error('Počet termínů musí být 1–30.');
        searching = true; progressText = 'Načítám aktuální pracovní rozvrh…'; render();
        const resources = arrayOf(await readApi('https://api.fyzion.cz/v1/calendar-users/resources/', transport, signal));
        check();
        const matches = resources.filter(r => !permanentlyHidden.has(r.id) && (selected === '__all__' ? !excluded.has(r.id) && checkboxes.has(r.id) : r.id === selected));
        if (!matches.length || selected !== '__all__' && matches.length !== 1) throw Error('Pracovní rozvrh vybraných terapeutů se nepodařilo ověřit.');
        const ids = matches.map(r => r.id);
        if (ids.some(id => typeof id !== 'string' || !id) || new Set(ids).size !== ids.length) throw Error('Neplatný seznam terapeutů.');
        const batch = await loadRange({ date, days, resourceId: ids, check,
          progress: (done, total) => { progressText = `Načítám období: ${done}/${total} částí…`; render(); },
          getEvents: (chunk, userIds) => {
            const url = new URL('https://api.fyzion.cz/v1/calendar-users/events/');
            url.searchParams.set('start', new Date(chunk.from).toISOString());
            url.searchParams.set('end', new Date(chunk.to).toISOString());
            for (const id of userIds) url.searchParams.append('user_ids', id);
            return readApi(url, transport, signal);
          }
        });
        check();
        if (Date.now() - batch.loaded >= MAX_AGE) throw Error('Načítání trvalo příliš dlouho. Zkuste hledání znovu.');
        const result = findAllSlots({ resources: matches, events: batch.events, from: batch.from, to: batch.to, duration, patientPreferences, includeOvertime:preferences.includeOvertime,blocking:preferences, limit: seriesEnabled?Math.max(20000,20000*matches.length):10000 });
        if(!seriesEnabled)result.slots=result.slots.filter(slot=>slot.start<firstBefore);
        resultLoaded = batch.loaded;
        const dateFmt = new Intl.DateTimeFormat('cs-CZ', { timeZone: ZONE, weekday: 'short', day: 'numeric', month: 'numeric' });
        const timeFmt = new Intl.DateTimeFormat('cs-CZ', { timeZone: ZONE, hour: '2-digit', minute: '2-digit' });
        const planRevisions=new WeakMap(),planStatuses=new WeakMap();
        const revisionOf=plan=>plan?planRevisions.get(plan)||0:0;
        const touchPlan=plan=>planRevisions.set(plan,revisionOf(plan)+1);
        async function freshAlternatives(current,plan,planIndex,mode){
          const changes=state.changes,loaded=Date.now(),abort=new AbortController(),timer=setTimeout(()=>abort.abort(),TIMEOUTS.search);
          const checkAlternative=()=>{if(abort.signal.aborted||changes!==state.changes)throw Error('Načítání alternativ bylo přerušeno změnou kalendáře nebo časovým limitem.');};
          try{
            const auth={headers:new Headers(state.transport.headers),credentials:state.transport.credentials};
            const latest=arrayOf(await readApi('https://api.fyzion.cz/v1/calendar-users/resources/',auth,abort.signal));checkAlternative();
            const originalIds=new Set(matches.map(r=>r.id));
            const eligible=latest.filter(r=>originalIds.has(r.id)&&!permanentlyHidden.has(r.id)&&(!plan||!seriesSingle||r.id===current.resourceId));
            if(!eligible.length)throw Error('Žádný povolený terapeut pro alternativu.');
            const currentDate=parts(current.start).date,dayStart=Math.max(batch.from,localMs(currentDate,'00:00:00')),dayEnd=Math.min(batch.to,localMs(nextDay(currentDate),'00:00:00'));
            const chunks=mode==='time'?[{from:dayStart,to:dayEnd}]:[];
            if(mode==='day')for(const chunk of rangeChunks(date,days))chunks.push(chunk);
            const found=[],seen=new Set();
            for(const chunk of chunks){
              if(chunk.from>=chunk.to)continue;
              checkAlternative();
              const url=new URL('https://api.fyzion.cz/v1/calendar-users/events/');url.searchParams.set('start',new Date(chunk.from).toISOString());url.searchParams.set('end',new Date(chunk.to).toISOString());
              for(const r of eligible)url.searchParams.append('user_ids',r.id);
              const events=availabilityOnly(arrayOf(await readApi(url,auth,abort.signal)));checkAlternative();
              const free=findAllSlots({resources:eligible,events,from:chunk.from,to:chunk.to,duration,patientPreferences,includeOvertime:preferences.includeOvertime,blocking:preferences,limit:Math.max(10000,10000*eligible.length)});
              if(free.more)throw Error('Alternativ je příliš mnoho; úplnost výpočtu nelze potvrdit.');
              for(const candidate of free.slots){
                const key=`${candidate.resourceId}:${candidate.start}:${candidate.end}`;
                if(seen.has(key)||!alternativeAllowed(candidate,current,plan,planIndex,firstBefore,mode))continue;
                seen.add(key);found.push(candidate);
              }
              if(found.length>=8)break;
            }
            found.sort((a,b)=>Number(parts(b.start).date===currentDate)-Number(parts(a.start).date===currentDate)||a.start-b.start||a.title.localeCompare(b.title,'cs'));
            checkAlternative();
            if(Date.now()-loaded>=MAX_AGE)throw Error('Data alternativ jsou příliš stará. Zopakujte hledání.');
            return{slots:found.slice(0,8),loaded,changes};
          }finally{clearTimeout(timer);}
        }
        function slotItem(slot,index=null,plan=null,planIndex=null,onPlanChange=null) {
          const li = document.createElement('li');
          const button = document.createElement('button');
          button.type = 'button'; button.className = 'slot-link';
          const paint=()=>{
            const date=document.createElement('span');date.className='slot-date';date.textContent=`${index===null?'':(index+1)+'. '}${dateFmt.format(slot.start)}`;
            const time=document.createElement('span');time.className='slot-time';time.textContent=`${timeFmt.format(slot.start)}–${timeFmt.format(slot.end)}`;
            const therapist=document.createElement('span');therapist.className='slot-therapist';therapist.textContent=slot.title;
            button.replaceChildren(date,time,therapist);
          };paint();
          button.title = 'Otevřít den a čas v kalendáři';
          button.onclick = async () => {
            if (navigating || searching) return;
            navigating = true; render(); el('navigation').textContent = 'Otevírám termín v kalendáři…';
            try { el('navigation').textContent = await navigateToSlot(slot, slot.resourceId); }
            catch (e) { el('navigation').textContent = `Přechod se nepodařil: ${e.message}`; }
            finally { navigating = false; render(); }
          };
          const actions=document.createElement('div');actions.className='slot-actions';actions.append(button);
          const prepare=document.createElement('button');prepare.type='button';prepare.className='alternative-btn prepare-visit';prepare.textContent='Připravit návštěvu';
          const patientForResult=bookingPatientId;
          prepare.hidden=!patientForResult;
          prepare.onclick=async()=>{if(navigating||searching||!preferences.bookingModule)return;navigating=true;preparationController=new AbortController();const preparationTimer=setTimeout(()=>preparationController?.abort(),TIMEOUTS.preparation);prepare.disabled=true;prepare.textContent='Připravuji…';el('navigation').dataset.preparation='true';el('navigation').textContent=preferences.showPreparationMessages?'Otevírám návštěvu a čekám na načtení polí…':'';render();
            document.getElementById('fyzion-plus-preparation-status')?.remove();
            const status=document.createElement('aside');status.id='fyzion-plus-preparation-status';status.hidden=!preferences.showPreparationMessages;status.setAttribute('role','status');status.setAttribute('aria-live','polite');
            status.style.cssText='position:fixed;top:12px;right:12px;z-index:2147483647;max-width:min(460px,calc(100vw - 24px));padding:14px;background:#fff;border:2px solid #176b50;border-radius:8px;box-shadow:0 4px 24px #0004;color:#203743;font:14px/1.5 Arial,sans-serif';
            const message=document.createElement('p');message.style.margin='0 0 8px';
            const dismiss=document.createElement('button');dismiss.type='button';dismiss.textContent='Zrušit přípravu';dismiss.onclick=()=>preparationController?.abort();status.append(message,dismiss);if(preferences.showPreparationMessages)document.documentElement.append(status);
            el('navigation').dataset.outcome='false';
            const report=(text,outcome=false)=>{el('navigation').dataset.preparation='true';el('navigation').dataset.outcome=String(outcome);status.dataset.outcome=String(outcome);const visible=preferences.showPreparationMessages||outcome;el('navigation').textContent=visible?text:'';message.textContent='Fyzion+ · '+text;status.hidden=!visible;if(visible&&!status.isConnected)document.documentElement.append(status);if(!visible)status.remove();};
            report('Připravuji návštěvu…');
            try{report(await prepareVisit(slot,patientForResult,report,preparationController.signal,preferences.includeOvertime,preferences),true);}
            catch(e){status.style.borderColor='#ae3030';report('Příprava návštěvy: '+e.message,true);}
            finally{dismiss.textContent='Zavřít hlášení';dismiss.onclick=()=>status.remove();clearTimeout(preparationTimer);preparationController=null;prepare.disabled=false;prepare.textContent='Připravit návštěvu';navigating=false;render();}};actions.append(prepare);
          const preview=document.createElement('button');preview.type='button';preview.className='alternative-btn';preview.textContent='Náhled';preview.onclick=()=>{if(!navigating&&!searching)openSlotPreview(slot,preview);};actions.append(preview);
          const alternative=document.createElement('button');alternative.type='button';alternative.className='alternative-btn';alternative.textContent='Najít alternativu';
          const options=document.createElement('ul');options.className='alternative-options';options.hidden=true;
          const searchAlternative=async(mode)=>{
            if(navigating||searching)return;
            navigating=true;render();alternative.disabled=true;options.hidden=false;options.replaceChildren();
            const note=document.createElement('li');note.textContent='Ověřuji jiné volné termíny…';options.append(note);
            try{
              const snapshot=await freshAlternatives(slot,plan,planIndex,mode),found=snapshot.slots,loaded=snapshot.loaded,loadedChanges=snapshot.changes,planRevision=revisionOf(plan);options.replaceChildren();
              if(!found.length){note.textContent=mode==='time'?'Pro tento den nebyl nalezen jiný vhodný čas.':'Ve zvoleném rozsahu není jiný vhodný den se zachováním pořadí série a možností pacienta.';options.append(note);}
              for(const candidate of found){
                const option=document.createElement('li'),choose=document.createElement('button');choose.type='button';choose.className='alternative-choice';
                choose.textContent=`${plan?'Použít':'Otevřít'}: ${dateFmt.format(candidate.start)} · ${timeFmt.format(candidate.start)}–${timeFmt.format(candidate.end)} · ${candidate.title}`;
                choose.onclick=async()=>{
                  if(navigating||searching)return;
                  if(plan&&(plan[planIndex]!==slot||revisionOf(plan)!==planRevision)){note.textContent='Návrh série se změnil. Najděte alternativu znovu.';options.prepend(note);return;}
                  if(candidate.start<Date.now()||Date.now()-loaded>=MAX_AGE||loadedChanges!==state.changes){note.textContent='Data alternativ zestárla nebo se změnil kalendář. Klikněte znovu na Najít alternativu.';options.prepend(note);return;}
                  if(plan){
                    if(!alternativeAllowed(candidate,slot,plan,planIndex,firstBefore,mode)){note.textContent='Série se mezitím změnila. Najděte alternativu znovu.';options.prepend(note);return;}
                    const position=slot.seriesPosition;slot={...candidate,seriesPosition:position};plan[planIndex]=slot;touchPlan(plan);paint();options.hidden=true;onPlanChange();
                    el('navigation').textContent='Návrh série byl upraven. Termín zatím není rezervovaný.';
                  }else{
                    navigating=true;render();try{el('navigation').textContent=await navigateToSlot(candidate,candidate.resourceId);}catch(e){el('navigation').textContent=e.message;}finally{navigating=false;render();}
                  }
                };
                option.append(choose);options.append(option);
              }
            }catch(e){options.replaceChildren();note.textContent=`Alternativu nelze ověřit: ${e.message}`;options.append(note);}
            finally{navigating=false;alternative.disabled=false;render();}
          };
          alternative.onclick=()=>{
            if(navigating||searching)return;
            options.replaceChildren();options.hidden=false;
            for(const [mode,label] of [['time','Jiný čas'],['day','Jiný den']]){
              const item=document.createElement('li'),choice=document.createElement('button');choice.type='button';choice.className='alternative-choice';choice.textContent=label;
              choice.onclick=()=>searchAlternative(mode);item.append(choice);options.append(item);
            }
          };
          actions.append(alternative);
          if(plan){
            const remove=document.createElement('button');remove.type='button';remove.className='alternative-btn remove-slot';remove.textContent='×';remove.setAttribute('aria-label','Odebrat termín z návrhu série');
            remove.title='Odebrat pouze z návrhu série';
            remove.onclick=()=>{
              if(navigating||searching||plan[planIndex]!==slot)return;
              plan.splice(planIndex,1);touchPlan(plan);onPlanChange();
              el('navigation').textContent='Termín odebrán z návrhu série. Zbývá '+plan.length+'/'+seriesCount+' termínů. Kalendář se nezměnil.';
            };
            actions.append(remove);
          }
          li.append(actions);li.append(options);
          return li;
        }
        let seriesResult=null;
        if(seriesEnabled){
          if(result.more)throw Error('Pro sérii nebyla zpracována všechna dostupná okna. Zkraťte rozsah hledání.');
          seriesResult=planSeries(result.slots,seriesCount,seriesSingle,firstBefore);
          const displayedPlans=seriesResult.plans.length?seriesResult.plans:seriesResult.partialPlans;
          for(const plan of displayedPlans){
            const wrapper=document.createElement('li');wrapper.className='series-plan';
            const planName=seriesSingle?plan[0].title:'Série',planResource=plan[0].resourceId;
            const status=()=>seriesStatus(plan,seriesCount,firstBefore);
            planStatuses.set(plan,status);
            const renderPlan=(edited=false)=>{
              wrapper.replaceChildren();
              const title=document.createElement('strong');title.textContent=planName+` · ${plan.length}/${seriesCount} termínů`+(plan.length<seriesCount?' · NEÚPLNÁ':'');
              wrapper.append(title);
              const currentStatus=status();
              if(currentStatus.firstLate){
                const warning=document.createElement('p');warning.className='muted';
                warning.textContent='První zbývající návštěva je mimo limit 40 dní. Změňte ji na dřívější termín pomocí alternativy nebo spusťte nové hledání.';wrapper.append(warning);
              }
              if(plan.length<seriesCount){const note=document.createElement('p');note.className='muted';note.textContent=plan.length?`Do požadovaného počtu chybí ${seriesCount-plan.length} termínů. Čísla zachovávají původní pořadí série.`:'Z návrhu byly odebrány všechny termíny.';wrapper.append(note);}
              const list=document.createElement('ol');plan.forEach((slot,index)=>list.append(slotItem(slot,(slot.seriesPosition||index+1)-1,plan,index,()=>renderPlan(true))));
              if(plan.length<seriesCount){
                const add=document.createElement('button');add.type='button';add.className='alternative-btn';add.textContent='Přidat termín';
                const options=document.createElement('ul');options.className='alternative-options';options.hidden=true;
                add.onclick=async()=>{
                  if(navigating||searching)return;
                  navigating=true;render();add.disabled=true;options.hidden=false;options.replaceChildren();
                  const note=document.createElement('li');note.textContent='Ověřuji možnosti pro doplnění série…';options.append(note);
                  const changes=state.changes,planRevision=revisionOf(plan),abort=new AbortController(),timer=setTimeout(()=>abort.abort(),TIMEOUTS.search);
                  const checkAdd=()=>{if(abort.signal.aborted||changes!==state.changes)throw Error('Kalendář se změnil nebo vypršel čas. Zkuste doplnění znovu.');};
                  try{
                    const auth={headers:new Headers(state.transport.headers),credentials:state.transport.credentials};
                    const latest=arrayOf(await readApi('https://api.fyzion.cz/v1/calendar-users/resources/',auth,abort.signal));checkAdd();
                    const allowed=new Set(matches.map(r=>r.id));
                    const eligible=latest.filter(r=>allowed.has(r.id)&&!permanentlyHidden.has(r.id)&&(!seriesSingle||r.id===planResource));
                    if(!eligible.length)throw Error('Žádný povolený terapeut pro doplnění.');
                    const fresh=await loadRange({date,days,resourceId:eligible.map(r=>r.id),check:checkAdd,progress:()=>{},getEvents:(chunk,ids)=>{
                      const url=new URL('https://api.fyzion.cz/v1/calendar-users/events/');url.searchParams.set('start',new Date(chunk.from).toISOString());url.searchParams.set('end',new Date(chunk.to).toISOString());for(const id of ids)url.searchParams.append('user_ids',id);
                      return readApi(url,auth,abort.signal);
                    }});checkAdd();
                    const free=findAllSlots({resources:eligible,events:fresh.events,from:fresh.from,to:fresh.to,duration,patientPreferences,includeOvertime:preferences.includeOvertime,blocking:preferences,limit:Math.max(20000,20000*eligible.length)});
                    if(free.more)throw Error('Možností je příliš mnoho. Zkraťte rozsah hledání.');
                    const found=seriesAdditions(free.slots,plan,seriesCount,firstBefore).slice(0,12);
                    options.replaceChildren();
                    if(!found.length){note.textContent='Po posledním termínu série není v rozsahu hledání vhodný termín podle možností pacienta a s alespoň jedním celým volným dnem mezi návštěvami. Pro pozdější termíny zvětšete rozsah a spusťte nové hledání.';options.append(note);}
                    for(const candidate of found){
                      const item=document.createElement('li'),choose=document.createElement('button');choose.type='button';choose.className='alternative-choice';
                      choose.textContent=`Přidat ${candidate.seriesPosition}.: ${dateFmt.format(candidate.start)} · ${timeFmt.format(candidate.start)}–${timeFmt.format(candidate.end)} · ${candidate.title}`;
                      choose.onclick=()=>{
                        if(navigating||searching)return;
                        if(candidate.start<Date.now()||Date.now()-fresh.loaded>=MAX_AGE||changes!==state.changes||revisionOf(plan)!==planRevision){note.textContent='Data zestárla nebo se změnil kalendář. Klikněte znovu na Přidat termín.';options.prepend(note);return;}
                        if(!seriesAdditions([candidate],plan,seriesCount,firstBefore).some(s=>s.seriesPosition===candidate.seriesPosition))return;
                        plan.push(candidate);plan.sort((a,b)=>a.start-b.start);plan.forEach((slot,index)=>{slot.seriesPosition=index+1;});touchPlan(plan);renderPlan(true);
                        el('navigation').textContent='Termín přidán do návrhu série. Zatím není rezervovaný.';
                      };
                      item.append(choose);options.append(item);
                    }
                  }catch(e){options.replaceChildren();note.textContent='Doplnění nelze ověřit: '+e.message;options.append(note);}
                  finally{clearTimeout(timer);navigating=false;add.disabled=false;render();}
                };
                wrapper.append(add);wrapper.append(options);
              }
              wrapper.append(list);
              if(edited){
                const complete=displayedPlans.filter(p=>planStatuses.get(p)().complete).length;
                el('message').textContent=`Návrhy ručně upraveny · kompletní série: ${complete}, neúplné: ${displayedPlans.length-complete}. Odebrané termíny se automaticky nedoplňují.`;
              }
            };
            renderPlan();el('results').append(wrapper);
          }
        }else{
          const dayFmt=new Intl.DateTimeFormat('cs-CZ',{timeZone:ZONE,weekday:'long',day:'numeric',month:'numeric',year:'numeric'});
          for(const group of groupSlotsByDay(result.slots)){
            const wrapper=document.createElement('li');wrapper.className='day-group';
            const details=document.createElement('details');details.className='day-result';
            const summary=document.createElement('summary'),heading=document.createElement('span');heading.className='day-title';
            const label=document.createElement('span'),chevron=document.createElement('span');chevron.className='day-chevron';chevron.textContent='▶';chevron.setAttribute('aria-hidden','true');
            const day=document.createElement('strong');day.textContent=dayFmt.format(group.slots[0].start);label.append(chevron);label.append(day);
            const count=document.createElement('span');count.className='day-count';count.textContent=`Možnosti: ${group.slots.length}`;
            heading.append(label);heading.append(count);
            const preview=document.createElement('span');preview.className='day-preview';
            preview.textContent=group.preview.map(t=>timeFmt.format(t)).join(' · ')+(group.moreTimes?` · +${group.moreTimes} dalších časů`:'')+(group.therapistCount>1?` · Terapeuti: ${group.therapistCount}`:'');
            summary.append(heading);summary.append(preview);details.append(summary);
            let populated=false;
            details.ontoggle=()=>{
              if(!details.open||populated)return;
              const list=document.createElement('ul');list.className='day-options';
              for(const slot of group.slots)list.append(slotItem(slot));
              details.append(list);populated=true;
            };
            wrapper.append(details);el('results').append(wrapper);
          }
        }
        const dateFmtFull = new Intl.DateTimeFormat('cs-CZ', { timeZone: ZONE, dateStyle: 'short' });
        const rangeText = `${dateFmtFull.format(batch.from)}–${dateFmtFull.format(localMs(addDays(date, days - 1), '12:00:00'))}`;
        el('message').textContent = `${rangeText} · ${days} dní ověřeno. ${firstBefore===Infinity?'':`První návštěva do 40 dní od vystavení FT poukazu (${el('voucher-issued').value}). `}` + (seriesEnabled?
          (seriesResult.plans.length?`Nalezeno ${seriesResult.plans.length} návrhů kompletní série po ${seriesCount} termínech. Mezi návštěvami alespoň jeden celý volný den. Kliknutí pouze otevře kalendář.`:
            `Kompletní série nenalezena. Zobrazuji ${seriesResult.partialPlans.length} neúplných variant; nejlepší má ${seriesResult.availableCount}/${seriesCount} termínů${seriesSingle?' u jednoho terapeuta':''}. Mezi návštěvami alespoň jeden celý volný den. Zvětšete rozsah nebo upravte zadání.`):
          (result.slots.length ?
          `${result.slots.length} možností${result.more ? ' (zobrazeno prvních 10 000)' : ''}. Kliknutím na den rozbalíte časy. Před použitím porovnejte s kalendářem.` : 'Nebyl nalezen volný termín.'));
      } catch (e) {
        clear(); resultLoaded = null;
        el('message').textContent = `Hledání zastaveno: ${signal.aborted ? 'Zrušeno, vypršel čas načítání nebo se změnil kalendář. Spusťte hledání znovu.' : e.message}`;
      } finally { clearTimeout(timeout); searching = false; controller = null; render(); }
    };
    const draftKey=()=> 'fyzion-plus-search-draft-v1:'+ (patientCardKey(location.pathname)||'calendar');
    function validateSearchDraft(draft){
      if(!draft||draft.schema!==1||typeof draft.selected!=='string'||!draft.selected||!Array.isArray(draft.excluded)||draft.excluded.length>1000||draft.excluded.some(id=>typeof id!=='string'||!id))throw Error('Uložené zadání není platné.');
      const validDate=date=>typeof date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date+'T12:00:00Z'))&&new Date(date+'T12:00:00Z').toISOString().slice(0,10)===date;
      if(!validDate(draft.from)||typeof draft.voucher!=='string'||draft.voucher!==''&&!validDate(draft.voucher))throw Error('Uložené zadání obsahuje neplatné datum.');
      const settings=validatePreferences(draft.settings);
      const patient=validatePatientPreferences(draft.patient);
      return {...draft,settings,patient};
    }
    function rememberSearchDraft(){
      try{
        const draft=validateSearchDraft({schema:1,selected:el('therapist').value||rememberedTherapist,excluded:[...excluded],from:el('from').value,voucher:el('voucher-issued').value,
          settings:{duration:Number(el('duration').value),days:Number(el('days').value),seriesModule:preferences.seriesModule,includeOvertime:preferences.includeOvertime,firstWithin40:el('first-within40').checked,seriesCount:Number(el('series-count').value),seriesSingle:el('series-single').checked},patient:readPatientPreferences()});
        sessionStorage.setItem(draftKey(),JSON.stringify(draft));
      }catch(_){/* Během rozepsaného nebo neplatného vstupu zachovat poslední platné zadání. */}
    }
    el('restore-search').onclick=()=>{
      if(searching||navigating)return;
      try{
        const raw=sessionStorage.getItem(draftKey());
        if(!raw){el('navigation').textContent='Pro tuto kartu zatím není uložené zadání. Nastavte hledání; údaje se uchovají pro obnovení po refreshi.';return;}
        const draft=validateSearchDraft(JSON.parse(raw));
        if(!state.resources)throw Error('Nejprve otevřete kalendář a načtěte terapeuty.');
        if(draft.selected!=='__all__'&&(!state.resources.some(r=>r.id===draft.selected)||permanentlyHidden.has(draft.selected)))throw Error('Původní terapeut není dostupný. Zkontrolujte seznam terapeutů.');
        const keys=['duration','days','seriesModule','includeOvertime','firstWithin40','seriesCount','seriesSingle'];
        preferences=validatePreferences({...preferences,...Object.fromEntries(keys.map(key=>[key,draft.settings[key]]))});
        excluded.clear();draft.excluded.forEach(id=>excluded.add(id));rememberedTherapist=draft.selected;selectionKey=null;
        syncPreferenceControls();el('duration').value=String(draft.settings.duration);el('from').value=draft.from;el('voucher-issued').value=draft.voucher;
        voucherPatientId=patientCardKey(location.pathname);
        for(const [day,input] of patientDays)input.checked=draft.patient.days.includes(day);
        el('patient-from').value=draft.patient.from;el('patient-to').value=draft.patient.to;
        clear();resultLoaded=null;render();el('therapist').value=draft.selected;render();saveTherapistSelection();persistPreferences();
        el('navigation').textContent='Poslední nastavená data obnovena. Klikněte na Najít termíny pro aktuální dostupnost.';
      }catch(e){el('navigation').textContent='Zadání nelze obnovit: '+e.message;}
    };
    const draftInputs=new Set(['therapist','duration','from','days','first-within40','voucher-issued','series-count','series-single','patient-from','patient-to','plus-seriesModule','plus-includeOvertime','plus-duration']);
    const rememberDraftEvent=e=>{if(draftInputs.has(e.target.id)||[...patientDays.values()].includes(e.target))rememberSearchDraft();};
    for(const surface of [root,settingsRoot])for(const type of ['input','change'])surface.addEventListener(type,rememberDraftEvent);
    for(const id of ['select-all','select-none'])el(id).addEventListener('click',rememberSearchDraft);
    el('therapist-list').addEventListener('change',rememberSearchDraft);
    el('search').addEventListener('click',rememberSearchDraft);
    render(); setInterval(render, 1000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true }); else mount();
})();

// Treatment report cleanup and compact printing. Editor cleanup emits the
// native input event; saving/sending remains an explicit action in Fyzion.
(() => {
  'use strict';
  if(typeof window==='undefined'||window.__fyzionCompactReportInstalled)return;
  window.__fyzionCompactReportInstalled=true;
  const KEY='fyzion-plus-report-print-v1',records=new Map();
  const clean=text=>String(text||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
  let settings={enabled:true,size:10.5,cleanEditor:true},moduleControl=null,cleanupControl=null;
  try{const saved=JSON.parse(localStorage.getItem(KEY)||'null');if(saved&&typeof saved.enabled==='boolean'&&[9,9.5,10,10.5,11,12].includes(saved.size))settings={enabled:saved.enabled,size:saved.size,cleanEditor:saved.cleanEditor!==false};}catch(_){}
  window.addEventListener('fyzion-plus-module-settings-imported',()=>{
    try{const value=JSON.parse(localStorage.getItem(KEY)||'null');if(value&&typeof value.enabled==='boolean'&&[9,9.5,10,10.5,11,12].includes(value.size)&&typeof value.cleanEditor==='boolean'){settings=value;save();schedule();}}catch(_){}
  });
  const textOf=button=>{const copy=button.cloneNode(true);copy.querySelectorAll('i,svg,.q-icon').forEach(node=>node.remove());return clean(copy.textContent);};
  function save(){try{localStorage.setItem(KEY,JSON.stringify(settings));}catch(_){}if(moduleControl)moduleControl.checked=settings.enabled;if(cleanupControl)cleanupControl.checked=settings.cleanEditor;for(const r of records.values()){r.enabled.checked=settings.enabled;r.size.value=String(settings.size);r.cleaner.checked=settings.cleanEditor;}}
  function reportLines(root){
    const lines=[];let parts=[];
    const finish=br=>{if(parts.length)lines.push({parts,text:parts.map(part=>part.node.data.slice(part.start,part.end)).join(''),br});parts=[];};
    const block=new Set(['P','DIV','LI','H1','H2','H3','H4','H5','H6','TR','BLOCKQUOTE','SECTION','HEADER']);
    function visit(node){
      if(node.nodeType===3){let start=0;const value=node.data;for(let i=0;i<=value.length;i++)if(i===value.length||value[i]==='\n'){if(i>start)parts.push({node,start,end:i});if(i<value.length)finish(null);start=i+1;}return;}
      if(node.nodeType!==1)return;if(node.tagName==='BR'){finish(node);return;}
      if(block.has(node.tagName))finish(null);
      for(const child of node.childNodes)visit(child);
      if(block.has(node.tagName))finish(null);
    }
    for(const node of root.childNodes)visit(node);finish(null);return lines;
  }
  function pruneEmpty(root){for(const node of [...root.querySelectorAll('p,div,span,strong,b,em,i,li')].reverse())if(!clean(node.textContent)&&!node.querySelector('img,svg,canvas,table,hr'))node.remove();}
  function removeVisitSchedule(copy){
    const heading=text=>/^(terminy(?: navstev| terapii| osetreni)?|prehled (?:terminu|navstev)|data navstev|navstevy)[:.]?$/.test(clean(text));
    const onlyDates=text=>{
      let value=clean(text);if(!/(?:\d{1,2}\.\s*\d{1,2}\.|\d{4}-\d{2}-\d{2})/.test(value))return false;
      value=value.replace(/\d{4}-\d{2}-\d{2}|\d{1,2}\.\s*\d{1,2}\.(?:\s*\d{4})?|\d{1,2}:\d{2}/g,'').replace(/\b(?:pondeli|utery|streda|ctvrtek|patek|sobota|nedele|po|ut|st|ct|pa|so|ne|v|hod|hodin)\b/g,'');
      return /^[\s,;|•·()\[\]\-–—]*$/.test(value);
    };
    const previousHeading=node=>{let p=node.previousElementSibling;while(p&&!clean(p.textContent)&&!p.querySelector('img,table')){const old=p;p=p.previousElementSibling;old.remove();}return p&&heading(p.textContent)?p:null;};
    const columns=new Set(['datum','cas','datum a cas','termin','datum navstevy','termin navstevy','datum osetreni','sluzba','vykon','terapeut','fyzioterapeut','delka','delka navstevy','od','do']);
    for(const table of [...copy.querySelectorAll('table')]){
      const row=table.rows[0],labels=row?[...row.cells].map(cell=>clean(cell.textContent).replace(/:$/,'')):[];
      if(labels.length&&labels.some(label=>['datum','datum a cas','termin','datum navstevy','termin navstevy','datum osetreni'].includes(label))&&labels.every(label=>columns.has(label))){previousHeading(table)?.remove();table.remove();}
    }
    for(const list of [...copy.querySelectorAll('ul,ol')])if(previousHeading(list)&&[...list.children].length&&[...list.children].every(item=>onlyDates(item.textContent))){previousHeading(list)?.remove();list.remove();}
    for(const node of [...copy.querySelectorAll('p,div,h1,h2,h3,h4')]){
      if(node.querySelector('p,div,h1,h2,h3,h4,table,ul,ol'))continue;
      const match=/^(terminy(?: navstev| terapii| osetreni)?|prehled terminu|data navstev)\s*:\s*(.+)$/.exec(clean(node.textContent));
      if(match&&onlyDates(match[2]))node.remove();
    }
    const months='ledna|unora|brezna|dubna|kvetna|cervna|cervence|srpna|zari|rijna|listopadu|prosince';
    const date='(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2}\\.\\s*(?:'+months+')\\s+\\d{4}|\\d{1,2}\\.\\s*\\d{1,2}\\.(?:\\s*\\d{4})?)';
    const visitLine=new RegExp('^'+date+'(?:\\s*[-–—•:]?\\s*(?:provedene )?vykony\\s*:.*)?$');
    const actionsLine=text=>{
      const prefix=/^[\[(]?\s*(?:provedene )?vykony\s*:\s*/.exec(text);
      if(!prefix)return false;const rest=text.slice(prefix[0].length);
      return !rest||/\b\d{5}\b/.test(rest)||/^\(poz\./.test(rest);
    };
    const billingContinuation=text=>{
      if(/^\(poz\.[^)]*\)\s*$/.test(text))return true;
      if(!/\b\d{5}\b/.test(text))return false;
      return /^[\s,;|•·\[\]()\-–—]*$/.test(text.replace(/\([^)]*\)/g,'').replace(/\b\d+\s*x\s*/g,'').replace(/\b\d{5}\b/g,''));
    };
    // Generated reports also use a flat list: Czech date + billed actions.
    // Remove the full administrative row while preserving dated clinical prose.
    for(const row of [...copy.querySelectorAll('tr')]){const text=clean([...row.cells].map(cell=>cell.textContent).join(' '));if(visitLine.test(text)||actionsLine(text))row.remove();}
    let inActions=false;const remove=[];
    for(const line of reportLines(copy)){
      const text=clean(line.text);
      if(actionsLine(text)){inActions=true;remove.push(line);}
      else if(visitLine.test(text)){inActions=false;remove.push(line);}
      else if(inActions&&billingContinuation(text))remove.push(line);
      else if(text)inActions=false;
    }
    for(const line of remove.reverse()){
      const first=line.parts[0],last=line.parts[line.parts.length-1],range=document.createRange();range.setStart(first.node,first.start);range.setEnd(last.node,last.end);range.deleteContents();line.br?.remove();
    }
    pruneEmpty(copy);
    const headers=new Set();
    for(const header of copy.querySelectorAll('.print-header,.head,header')){
      const text=clean(header.textContent);if(!text)continue;
      if(headers.has(text))header.remove();else headers.add(text);
    }
  }
  function removeSalutation(copy){
    const lines=reportLines(copy).filter(line=>clean(line.text));
    const index=lines.findLastIndex(line=>/^s\s*po[zy]dravem(?:\s|[,.:!]|$)/.test(clean(line.text)));
    if(index<0)return;
    // A real closing is a short tail. Never erase a long clinical passage after an incidental greeting.
    const tail=lines.slice(index+1);
    const line=lines[index],first=line.parts[0],last=line.parts[line.parts.length-1],range=document.createRange();
    range.setStart(first.node,first.start);
    if(tail.length<=4&&tail.every(row=>clean(row.text).length<=120&&!/[.!?]\s+\p{Lu}/u.test(row.text)))range.setEnd(copy,copy.childNodes.length);
    else range.setEnd(last.node,last.end);
    range.deleteContents();line.br?.remove();pruneEmpty(copy);
  }
  function cleanEditor(record,force=false){
    if(!settings.cleanEditor)return;
    const editor=record.container.querySelector('.q-editor__content');
    if(!editor||editor.getAttribute('contenteditable')==='false'||!clean(editor.textContent))return;
    if(!force&&(record.userEdited||editor===document.activeElement||editor.contains(document.activeElement)))return;
    const before=editor.innerHTML;if(before===record.cleaned)return;
    const copy=editor.cloneNode(true);removeVisitSchedule(copy);removeSalutation(copy);
    const after=copy.innerHTML;if(before===after)return;
    record.original=before;record.cleaned=after;record.userEdited=false;record.undo.disabled=false;
    editor.innerHTML=after;editor.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertReplacementText'}));
    record.note.textContent='Ze zprávy odstraněny rozpoznané termíny, výpisy výkonů a celý závěr od „S pozdravem“. Změny zatím nejsou uložené.';
  }
  function printContent(editor){
    if(editor.querySelector('svg,math,canvas,iframe,object,embed'))throw Error('Použijte původní tisk pro vloženou grafiku.');
    const copy=editor.cloneNode(true);
    if(settings.cleanEditor){removeVisitSchedule(copy);removeSalutation(copy);}
    copy.querySelectorAll('script,style,link,meta,iframe,object,embed,form,input,button,textarea,select,svg,math').forEach(node=>node.remove());
    const tags=new Set('DIV P SPAN FONT STRONG B EM I U S SUB SUP BR HR H1 H2 H3 H4 H5 H6 TABLE THEAD TBODY TFOOT TR TD TH UL OL LI BLOCKQUOTE IMG A'.split(' '));
    for(const node of [...copy.querySelectorAll('*')]){
      if(!tags.has(node.tagName)){node.replaceWith(...node.childNodes);continue;}
      const style=node.style,kept=[];
      for(const prop of ['text-align','font-weight','font-style','text-decoration','color','border','border-width','border-style','border-color']){
        const value=style.getPropertyValue(prop);if(value&&!/url|expression|var\(|@/i.test(value))kept.push(prop+':'+value);
      }
      const image=node.tagName==='IMG'?node.getAttribute('src'):null;
      const cols=node.getAttribute('colspan'),rows=node.getAttribute('rowspan');
      for(const attr of [...node.attributes])node.removeAttribute(attr.name);
      if(kept.length)node.setAttribute('style',kept.join(';'));
      if(node.tagName==='TD'||node.tagName==='TH')for(const [key,value]of [['colspan',cols],['rowspan',rows]])if(/^[1-9]\d?$/.test(value||''))node.setAttribute(key,value);
      if(image){const url=new URL(image,location.href);if(url.protocol==='blob:'||url.protocol==='https:'&&['https://app.fyzion.cz','https://api.fyzion.cz'].includes(url.origin)||/^data:image\/(png|jpeg|gif|webp);base64,/i.test(image))node.setAttribute('src',url.href);else throw Error('Použijte původní tisk pro externí obrázek.');}
    }
    return copy.innerHTML;
  }
  function documentHtml(content,size){
    return `<!doctype html><html lang="cs"><head><meta charset="utf-8"><title>Závěrečná zpráva – tisk A4</title><style>
      @page{size:A4 portrait;margin:12mm}*{box-sizing:border-box}body{margin:0;color:#111;background:white;font-family:Arial,sans-serif}
      #report{width:186mm;margin:0 auto;font-size:var(--report-font,${size}pt);line-height:1.15;overflow-wrap:anywhere}
      #report *{font-size:inherit!important;line-height:inherit!important;max-width:100%;height:auto;overflow:visible}
      #report p{margin:0 0 1.5mm}#report div{margin-top:0;margin-bottom:0}#report h1,#report h2,#report h3{font-size:1.12em!important;margin:2mm 0 1mm;break-after:avoid}
      #report ul,#report ol{margin:1mm 0;padding-left:5mm}#report li{margin:0}#report table{width:100%;border-collapse:collapse}#report td,#report th{padding:1mm;vertical-align:top}
      #report tr{break-inside:avoid}#report blockquote{margin:1mm 0 1mm 4mm}#report img{max-width:100%;max-height:55mm;object-fit:contain}
      #report thead,#report tfoot{display:table-row-group!important}
      #print-tools{position:sticky;top:0;padding:10px;background:#f1f5f9;font:13px/1.4 Arial,sans-serif;display:flex;flex-wrap:wrap;align-items:center;gap:8px}
      #print-tools button{padding:6px 10px}#measure{position:absolute;width:1mm;height:1mm;visibility:hidden}
      @media screen{#report{padding:6mm 0}body{background:#fafafa}#report{background:white}}
      @media print{#print-tools,#measure{display:none!important}#report{padding:0}html,body{width:auto;height:auto;overflow:visible}}
    </style></head><body><div id="print-tools"><button id="print">Vytisknout / uložit PDF</button><button id="close">Zavřít</button><span id="print-status" role="status">Připravuji úsporný tisk…</span></div><i id="measure"></i><main id="report">${content}</main><script>
      (async()=>{
        const report=document.getElementById('report'),status=document.getElementById('print-status');
        document.getElementById('print').onclick=()=>window.print();document.getElementById('close').onclick=()=>window.close();
        if(document.fonts)await document.fonts.ready;
        await Promise.all([...report.querySelectorAll('img')].map(img=>img.complete?null:new Promise(resolve=>{img.onload=img.onerror=resolve;setTimeout(resolve,3000);} )));
        const mm=document.getElementById('measure').getBoundingClientRect().height,available=271*mm;
        let size=${size};
        const measure=()=>{report.style.setProperty('--report-font',size+'pt');return report.getBoundingClientRect().height-12*mm;};
        let height=measure();while(height>available&&size>9){size=Math.max(9,size-.5);height=measure();}
        // Screen-only padding is excluded from the measurement. No content is
        // clipped and multi-page flow is retained at the minimum readable size.
        const fits=height<=available;
        report.dataset.fit=fits?'one-page':'multiple-pages';report.dataset.font=String(size);
        status.textContent='Písmo '+size+' b. '+(fits?'Rozvržení pro jeden list A4.':'Zpráva je delší než jeden list A4; vytiskne se celá na více stranách.');
        document.documentElement.dataset.ready='true';
        if(fits)setTimeout(()=>window.print(),150);
      })();
    </script></body></html>`;
  }
  document.addEventListener('click',event=>{
    const button=event.target.closest?.('button');if(!button)return;
    for(const record of records.values())if(record.container.contains(button)&&['vytisknout','ulozit','odeslat pacientovi'].includes(textOf(button)))cleanEditor(record,true);
    const record=records.get(button);
    if(!record||!record.marker.isConnected||!settings.enabled||button.disabled)return;
    event.preventDefault();event.stopImmediatePropagation();
    try{
      const editor=record.container.querySelector('.q-editor__content');if(!editor)throw Error('Text zprávy není načtený.');
      const url=URL.createObjectURL(new Blob([documentHtml(printContent(editor),settings.size)],{type:'text/html;charset=utf-8'}));
      const popup=window.open(url,'_blank');setTimeout(()=>URL.revokeObjectURL(url),60000);
      record.note.textContent=popup?'':'Prohlížeč zablokoval tiskové okno. Povolte vyskakovací okna pro Fyzion.';
    }catch(_){record.note.textContent='Úsporný tisk se nepodařilo připravit. Vypněte jej a použijte původní tisk Fyzionu.';}
  },true);
  document.addEventListener('input',event=>{if(!event.isTrusted)return;for(const record of records.values())if(record.container.querySelector('.q-editor__content')?.contains(event.target))record.userEdited=true;},true);
  function sync(){
    if(!moduleControl?.isConnected){
      const root=[...document.documentElement.children].map(node=>node.shadowRoot).find(root=>root?.querySelector('#plus-bookingModule'));
      const modules=root?.querySelector('#plus-bookingModule')?.closest('details')?.querySelector('.plus-switches');
      if(modules){const label=document.createElement('label');moduleControl=document.createElement('input');moduleControl.type='checkbox';moduleControl.id='plus-reportPrint';moduleControl.checked=settings.enabled;
        moduleControl.onchange=()=>{settings.enabled=moduleControl.checked;save();};label.append(moduleControl,' Úsporný tisk závěrečné zprávy (A4)');modules.insertBefore(label,modules.querySelector('fieldset'));
        const cleanupLabel=document.createElement('label');cleanupControl=document.createElement('input');cleanupControl.type='checkbox';cleanupControl.id='plus-reportCleanup';cleanupControl.checked=settings.cleanEditor;cleanupControl.onchange=()=>{settings.cleanEditor=cleanupControl.checked;save();if(settings.cleanEditor)for(const record of records.values())cleanEditor(record,true);};cleanupLabel.append(cleanupControl,' Závěrečná zpráva bez termínů a pozdravu');modules.insertBefore(cleanupLabel,modules.querySelector('fieldset'));}
    }
    for(const [button,r]of records)if(!button.isConnected||!r.container.isConnected||!r.marker.isConnected){r.controls.remove();records.delete(button);}
    // This support text belongs specifically to VisitsReportPrintEditSection,
    // not to receipts, appointment lists or individual visit printouts.
    for(const marker of document.querySelectorAll('.cortex-hidden')){
      if(!clean(marker.textContent).includes('jinou sablonu pro tuto zpravu'))continue;
      let container=marker.parentElement;
      for(let depth=0;container&&depth<8;depth++,container=container.parentElement){
        if(container.querySelectorAll('.q-editor__content').length!==1)continue;
        const buttons=[...container.querySelectorAll('button')].filter(b=>textOf(b)==='vytisknout');
        if(buttons.length!==1)continue;
        const button=buttons[0];if(records.has(button))break;
        const controls=document.createElement('div');controls.dataset.fyzionReportPrint='true';controls.style.cssText='display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;font:12px/1.4 Arial,sans-serif;margin:7px 0;color:#52616b';
        const label=document.createElement('label'),enabled=document.createElement('input');enabled.type='checkbox';enabled.checked=settings.enabled;label.append(enabled,' Úsporný tisk závěrečné zprávy na A4');
        const size=document.createElement('select');size.setAttribute('aria-label','Velikost písma tiskové zprávy');
        for(const n of [9,9.5,10,10.5,11,12]){const option=document.createElement('option');option.value=String(n);option.textContent=n+' b.';size.append(option);}size.value=String(settings.size);
        const note=document.createElement('span');note.setAttribute('role','status');
        const cleanupLabel=document.createElement('label'),cleaner=document.createElement('input');cleaner.type='checkbox';cleaner.checked=settings.cleanEditor;cleanupLabel.append(cleaner,' Odstranit termíny návštěv a „S pozdravem“');
        const undo=document.createElement('button');undo.type='button';undo.textContent='Vrátit odstraněné části';undo.disabled=true;
        enabled.onchange=()=>{settings.enabled=enabled.checked;save();};size.onchange=()=>{settings.size=Number(size.value);save();};
        controls.append(label,size,cleanupLabel,undo,note);let row=button;while(row.parentElement!==container)row=row.parentElement;container.insertBefore(controls,row);
        const record={container,controls,enabled,size,note,marker,cleaner,undo};
        cleaner.onchange=()=>{settings.cleanEditor=cleaner.checked;save();if(settings.cleanEditor)cleanEditor(record,true);};
        undo.onclick=()=>{const editor=container.querySelector('.q-editor__content');if(!editor||!record.original)return;
          if(editor.innerHTML!==record.cleaned){note.textContent='Text byl mezitím ručně upraven. Automatické vrácení by jej přepsalo; původní části zůstávají uchované do zavření zprávy.';return;}
          settings.cleanEditor=false;save();editor.innerHTML=record.original;editor.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'historyUndo'}));undo.disabled=true;note.textContent='Původní části obnoveny; automatické čištění vypnuto.';};
        records.set(button,record);break;
      }
    }
    for(const record of records.values())cleanEditor(record);
  }
  let queued=false;
  const schedule=()=>{if(queued)return;queued=true;setTimeout(()=>{queued=false;sync();},80);};
  function start(){new MutationObserver(schedule).observe(document.body,{childList:true,subtree:true});sync();}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();

(() => {
  'use strict';
  if(typeof window==='undefined'||window.__fyzionFtOverviewInstalled)return;
  window.__fyzionFtOverviewInstalled=true;
  const clean=text=>String(text||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
  const patient=()=>/^\/patients\/(?:detail\/)?([0-9]+|[0-9a-f-]{36})(?:\/|$)/i.exec(location.pathname)?.[1]||null;
  const cache=new Map(),rows=new Map(),hints=new Map(),KEY='fyzion-plus-ft-overview-v1';
  let prefs={count:true,deadline:true},queued=false,lastPatient=patient(),countControl=null,deadlineControl=null;
  try{const value=JSON.parse(localStorage.getItem(KEY)||'null');if(value&&typeof value.count==='boolean'&&typeof value.deadline==='boolean')prefs=value;}catch(_){}
  function save(){try{localStorage.setItem(KEY,JSON.stringify(prefs));}catch(_){}schedule();}
  window.addEventListener('fyzion-plus-module-settings-imported',()=>{
    try{const value=JSON.parse(localStorage.getItem(KEY)||'null');if(value&&typeof value.count==='boolean'&&typeof value.deadline==='boolean'){prefs=value;if(countControl)countControl.checked=prefs.count;if(deadlineControl)deadlineControl.checked=prefs.deadline;schedule();}}catch(_){}
  });
  function parseDate(raw){
    let date=String(raw||'').trim();const match=/^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})$/.exec(date);
    if(match)date=match[3]+'-'+match[2].padStart(2,'0')+'-'+match[1].padStart(2,'0');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||date.startsWith('0000'))return null;
    const ms=Date.parse(date+'T12:00:00Z');return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===date?{date,ms}:null;
  }
  function today(){return new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague',year:'numeric',month:'2-digit',day:'2-digit'}).format(Date.now());}
  const labelDate=date=>{const [y,m,d]=date.split('-');return Number(d)+'. '+Number(m)+'. '+y;};
  function parseActionCount(value){
    const text=String(value??'').trim();
    if(!/^\d+$/.test(text))return null;
    const count=Number(text);return Number.isSafeInteger(count)?count:null;
  }
  function countVisits(actions){
    if(!Array.isArray(actions))return null;const ids=new Set();
    for(const row of actions){if(!row||typeof row!=='object')return null;const id=row.visit_id;
      if(id==null||id===''){if(row.visit_date)return null;continue;}
      if(!['string','number'].includes(typeof id)||!String(id).trim()||String(id).length>200)return null;ids.add(String(id));
    }return ids.size;
  }
  function endpoint(raw,method){try{const url=new URL(raw,location.href);if(url.origin!=='https://api.fyzion.cz')return null;
    const match=/^\/v1\/ft-tickets\/([0-9]+|[0-9a-f-]{36})(?:\/([0-9]+|[0-9a-f-]{36}))?\/$/i.exec(url.pathname);
    if(method!=='GET'){if(/^\/v1\/(?:ft-tickets|ft-action-visits|visits)\//.test(url.pathname)||/logout/.test(url.pathname)){cache.clear();schedule();}return null;}
    return match?{patientId:match[1],ticketId:match[2]||null}:null;
  }catch(_){return null;}}
  function absorb(info,status,body){
    const current=patient();if(info.patientId!==current)return;
    if(current!==lastPatient){cache.clear();lastPatient=current;}
    if(status!==200){cache.delete(info.patientId);schedule();return;}
    const list=info.ticketId?[body]:Array.isArray(body)?body:body&&Array.isArray(body.results)&&body.next===null&&(body.count===undefined||Number(body.count)===body.results.length)?body.results:null;if(!Array.isArray(list)){cache.delete(info.patientId);schedule();return;}
    let tickets=info.ticketId?(cache.get(info.patientId)||[]):[];
    for(const item of list){if(!item||!item.id)continue;const raw=String(item.issue_date||'');
      const localDate=raw.includes('T')&&Number.isFinite(Date.parse(raw))?new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(raw)):raw;
      const issued=parseDate(localDate);
      const entry={id:String(item.id),date:issued?.date||null,diagnosis:clean(item.diagnosis?.code_with_dot||item.diagnosis?.code).replace(/\./g,''),icp:String(item.insurance_workspace?.icp||''),actions:parseActionCount(item.actions_count_total),count:countVisits(item.ft_actions),loaded:Date.now()};
      tickets=tickets.filter(ticket=>ticket.id!==entry.id);tickets.push(entry);
    }
    cache.set(info.patientId,tickets);if(cache.size>5)cache.delete(cache.keys().next().value);schedule();
  }
  const originalFetch=window.fetch;
  window.fetch=function(input,init){const info=endpoint(typeof input==='string'||input instanceof URL?String(input):input.url,String(init?.method||input?.method||'GET').toUpperCase());
    const result=originalFetch.apply(this,arguments);if(info)result.then(response=>response.clone().json().then(body=>absorb(info,response.status,body),()=>absorb(info,response.status,null)),()=>{});return result;
  };
  const open=XMLHttpRequest.prototype.open,send=XMLHttpRequest.prototype.send,requests=new WeakMap();
  XMLHttpRequest.prototype.open=function(method,url){requests.set(this,endpoint(String(url),String(method).toUpperCase()));return open.apply(this,arguments);};
  XMLHttpRequest.prototype.send=function(){const info=requests.get(this);if(info)this.addEventListener('loadend',()=>{let body=null;try{body=this.responseType==='json'?this.response:JSON.parse(this.responseText);}catch(_){}absorb(info,this.status,body);},{once:true});return send.apply(this,arguments);};
  function setText(node,text){if(node.textContent!==text)node.textContent=text;}
  function syncCounts(){
    for(const [details,row]of rows)if(!details.isConnected||!prefs.count){row.remove();rows.delete(details);}
    if(!prefs.count)return;
    for(const details of document.querySelectorAll('.ft-ticket-details')){
      let row=rows.get(details);const source=[...details.querySelectorAll('tr')].find(row=>clean(row.cells[0]?.textContent).replace(/:$/,'')==='pocet vykonu');
      if(!source){if(row){row.remove();rows.delete(details);}continue;}
      if(!row){row=document.createElement('tr');row.dataset.fyzionFtVisitCount='true';const label=document.createElement('td'),value=document.createElement('td'),strong=document.createElement('strong');label.textContent='Počet návštěv:';value.append(strong);row.append(label,value);source.after(row);rows.set(details,row);}
      const card=details.closest('.q-expansion-item'),title=card?.querySelector('.ft-title')?.textContent||'',dateMatch=/(\d{1,2}\.\s*\d{1,2}\.\s*\d{4}|\d{4}-\d{2}-\d{2})/.exec(title),issued=dateMatch?parseDate(dateMatch[1]):null;
      const icpRow=[...details.querySelectorAll('tr')].find(row=>clean(row.cells[0]?.textContent).replace(/:$/,'')==='icp'),icp=icpRow?.cells[1]?.textContent.trim();
      const normalizedTitle=clean(title).replace(/\./g,''),actions=parseActionCount(source.cells[1]?.textContent);
      const candidates=(cache.get(patient())||[]).filter(ticket=>ticket.date===issued?.date&&ticket.icp===icp&&ticket.diagnosis&&normalizedTitle.split(/[^a-z0-9]+/).includes(ticket.diagnosis)&&actions!==null&&ticket.actions===actions);
      const value=row.querySelector('strong');
      if(candidates.length===1&&candidates[0].count!==null){setText(value,String(candidates[0].count));row.title='Jedinečné návštěvy s alespoň jedním zapsaným výkonem tohoto FT poukazu. Více výkonů při jedné návštěvě se počítá jednou. Stav podle posledního načtení poukazu.';}
      else{setText(value,'Nelze ověřit');row.title=candidates.length>1?'Poukaz nelze jednoznačně přiřadit.':'Pro ověření počtu obnovte údaje poukazů ve Fyzionu. Návštěvy bez přiřazených výkonů se nezapočítávají.';}
    }
  }
  function syncDeadlines(){
    for(const [field,hint]of hints)if(!field.isConnected||!prefs.deadline){hint.remove();hints.delete(field);}
    if(!prefs.deadline)return;
    for(const form of document.querySelectorAll('form.q-form')){
      const fields=[...form.querySelectorAll('label.q-field')];
      if(!fields.some(field=>clean(field.querySelector('.q-field__before p')?.textContent).replace(/\*/g,'').trim()==='icp zadatele')||!fields.some(field=>clean(field.querySelector('.q-field__before p')?.textContent).replace(/\*/g,'').trim()==='datum expirace'))continue;
      const issue=fields.filter(field=>clean(field.querySelector('.q-field__before p')?.textContent).replace(/\*/g,'').trim()==='datum vystaveni');if(issue.length!==1)continue;
      const field=issue[0],input=field.querySelector('input.q-field__native');if(!input)continue;
      let hint=hints.get(field);if(!hint){hint=document.createElement('p');hint.dataset.fyzionFtDeadline='true';hint.setAttribute('role','status');hint.style.cssText='box-sizing:border-box;width:100%;margin:4px 0 10px;padding:5px 8px;border-left:2px solid #dce4e8;color:#526571;font:12px/1.45 Arial,sans-serif';let anchor=field;while(anchor.parentElement!==form&&anchor.parentElement?.classList.contains('row'))anchor=anchor.parentElement;anchor.after(hint);hints.set(field,hint);}
      const date=parseDate(input.value),now=parseDate(today());let warning=false,text;
      if(!input.value.trim())text='Po zadání data vystavení zobrazím 40denní lhůtu pro první návštěvu.';
      else if(!date){warning=true;text='Datum vystavení není platné. Lhůtu nelze vypočítat.';}
      else{const days=Math.round((now.ms-date.ms)/86400000),last=labelDate(new Date(date.ms+40*86400000).toISOString().slice(0,10));warning=days<0||days>40;
        text=days<0?'Datum vystavení je v budoucnosti. Zkontrolujte jej.':days>40?'Od vystavení '+days+' dní. Lhůta 40 dní pro první návštěvu skončila '+last+' (překročena o '+(days-40)+' dní).':days===40?'Dnes je poslední den 40denní lhůty pro první návštěvu ('+last+').':'Od vystavení '+days+' dní z 40. První návštěva nejpozději '+last+'; zbývá '+(40-days)+' dní.';
      }
      setText(hint,text);hint.dataset.warning=String(warning);hint.style.color=warning?'#a33d2c':'#526571';hint.style.borderColor=warning?'#d69789':'#dce4e8';
    }
  }
  function modules(){
    if(countControl?.isConnected&&deadlineControl?.isConnected)return;
    const root=[...document.documentElement.children].map(node=>node.shadowRoot).find(root=>root?.querySelector('#plus-bookingModule'));
    const group=root?.querySelector('#plus-bookingModule')?.closest('details')?.querySelector('.plus-switches');if(!group)return;
    for(const [key,id,text]of [['count','plus-ftVisitCount','Počet návštěv u FT poukazu'],['deadline','plus-ftAcceptanceDeadline','Lhůta 40 dní při přijetí FT poukazu']]){
      const label=document.createElement('label'),input=document.createElement('input');input.type='checkbox';input.id=id;input.checked=prefs[key];input.onchange=()=>{prefs[key]=input.checked;save();};label.append(input,' '+text);group.insertBefore(label,group.querySelector('fieldset'));if(key==='count')countControl=input;else deadlineControl=input;
    }
  }
  function sync(){queued=false;const current=patient();if(current!==lastPatient){cache.clear();lastPatient=current;}modules();syncCounts();syncDeadlines();}
  function schedule(){if(queued)return;queued=true;setTimeout(sync,80);}
  function start(){new MutationObserver(schedule).observe(document.body,{childList:true,subtree:true});document.addEventListener('input',schedule,true);document.addEventListener('change',schedule,true);setInterval(schedule,1000);sync();}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();


// Group the existing controls; their values and event handlers stay attached.
(() => {
  'use strict';
  if(typeof document==='undefined'||window.__fyzionStableModuleCategories)return;
  window.__fyzionStableModuleCategories=true;
  const definitions=[
    ['plus-search-modules','Hledání termínů',['plus-includeOvertime','plus-seriesModule']],
    ['plus-booking-modules','Příprava návštěvy',['plus-bookingModule','plus-showPreparationMessages']],
    ['plus-ft-modules','FT poukazy',['plus-voucherCounter','plus-ftVisitCount','plus-ftAcceptanceDeadline']],
    ['plus-report-modules','Závěrečné zprávy',['plus-reportPrint','plus-reportCleanup']],
    ['plus-calendar-modules','Kalendář a terapeuti',['plus-calendarWeekLabel','plus-therapistsModule','plus-therapistAutoHide']]
  ];
  function sync(){
    const root=[...document.documentElement.children].map(node=>node.shadowRoot).find(root=>root?.getElementById('plus-bookingModule'));
    const parent=root?.getElementById('plus-bookingModule')?.closest('details')?.querySelector('.plus-switches');
    if(!parent)return;
    if(!root.getElementById('plus-category-style')){
      const style=document.createElement('style');style.id='plus-category-style';
      style.textContent='.plus-module-group{min-width:0;margin:10px 0;padding:8px 12px;border:1px solid #d9e1e8;border-radius:8px}.plus-module-group legend{padding:0 5px;font-weight:600}';root.append(style);
    }
    definitions.forEach(([id,title,ids],index)=>{
      let group=root.getElementById(id);
      if(!group){group=document.createElement('fieldset');group.id=id;group.className='plus-module-group';const legend=document.createElement('legend');legend.textContent=title;group.append(legend);parent.append(group);}
      let at=1;
      for(const controlId of ids){const label=root.getElementById(controlId)?.closest('label');if(label&&group.children[at]!==label)group.insertBefore(label,group.children[at]||null);if(label)at++;}
      if(parent.children[index]!==group)parent.insertBefore(group,parent.children[index]||null);
    });
  }
  function start(){sync();setInterval(sync,1000);}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();

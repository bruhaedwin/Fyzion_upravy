// ==UserScript==
// @name         Fyzion+
// @namespace    local.fyzion.helpers
// @version      1.8.26
// @homepageURL  https://github.com/bruhaedwin/Fyzion_upravy
// @description  Fyzion+ – společné menu vzhledu a volných termínů, nastavení a přenos mezi počítači.
// @match        https://app.fyzion.cz/*
// @run-at       document-start
// @grant        none
// @sandbox      raw
// ==/UserScript==

(() => {
  'use strict';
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
  function availabilityOnly(values) {
    return values.map(e => ({ start: e.start, end: e.end, resourceId: e.resourceId,
      resourceIds: e.resourceIds, display: e.display, recurrence_settings: e.recurrence_settings,
      isLunch:isLunchEvent(e),isTs:isTsEvent(e),isBorovany:isBorovanyEvent(e),extendedProps: { user_id: e.extendedProps?.user_id, event_type: e.extendedProps?.event_type } }));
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
  function isTsEvent(event){
    return event.isTs===true||/(^|[^a-z0-9])pracuje\s+v\s+ts(?=$|[^a-z0-9])/.test(normalize(event.title));
  }
  function isBorovanyEvent(event){
    return event.isBorovany===true||/(^|[^a-z0-9])pracuje\s+v\s+borovanech(?=$|[^a-z0-9])/.test(normalize(event.title));
  }
  function isUnavailableEvent(event,blocking={blockTs:true,blockBorovany:false}){
    return isLunchEvent(event)||(blocking.blockTs&&isTsEvent(event))||(blocking.blockBorovany&&isBorovanyEvent(event));
  }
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
    const busy = [];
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
  const PLUS_VERSION = '1.8.26';
  const PLUS_KEY = 'fyzion-plus-preferences-v1';
  const PLUS_DEFAULTS = Object.freeze({rangeExpanded:true,nearestVisit:true,voucherCounter:true,therapistAutoHide:true,calendarWeekLabel:true,includeOvertime:true,blockTs:true,blockBorovany:false,firstWithin40:false,seriesModule:false,seriesCount:5,seriesSingle:true,therapistsModule:true,bookingModule:true,hideNativeVisitButton:false,showPreparationMessages:true,contrast:true,hidePopup:true,timeLabels:true,hideVisitStatus:true,insuranceCodes:true,hatch:true,cashHighlight:true,
    offColor:'#bfc3ca',hatchColor:'#b9ddf5',cashColor:'#ffe0a3',duration:30,days:90,position:null});
  function validatePreferences(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('Neplatné nastavení.');
    // Starší exporty mohou obsahovat rozestup; nově výpočet neomezuje.
    const {seriesSpacing:legacySpacing,nativeTherapistPicker:legacyNativePicker,...current}=input;
    if (Object.keys(current).some(k => !Object.hasOwn(PLUS_DEFAULTS,k))) throw Error('Soubor obsahuje neznámé nastavení.');
    const out = {...PLUS_DEFAULTS,...current};
    for (const k of ['rangeExpanded','nearestVisit','voucherCounter','therapistAutoHide','calendarWeekLabel','includeOvertime','blockTs','blockBorovany','firstWithin40','seriesModule','seriesSingle','therapistsModule','bookingModule','hideNativeVisitButton','showPreparationMessages','contrast','hidePopup','timeLabels','hideVisitStatus','insuranceCodes','hatch','cashHighlight']) if (typeof out[k] !== 'boolean') throw Error('Neplatný přepínač nastavení.');
    if(!Number.isInteger(out.seriesCount)||out.seriesCount<1||out.seriesCount>30)throw Error('Počet termínů musí být 1–30.');
    for (const k of ['offColor','hatchColor','cashColor']) if (!/^#[0-9a-f]{6}$/i.test(out[k])) throw Error('Neplatná barva.');
    if (![15,30,45,60].includes(out.duration) || !Number.isInteger(out.days) || out.days<1 || out.days>180) throw Error('Neplatná délka nebo rozsah hledání.');
    if (out.position !== null && (typeof out.position !== 'object' || Array.isArray(out.position) ||
      Object.keys(out.position).sort().join(',') !== 'x,y' || ![out.position.x,out.position.y].every(v=>Number.isFinite(v)&&v>=0&&v<=100000))) throw Error('Neplatná poloha panelu.');
    return out;
  }
  function validateBundle(body) {
    if (!body || body.app !== 'Fyzion+' || body.schema !== 1) throw Error('Vyberte export nastavení Fyzion+.');
    if (!Array.isArray(body.hiddenTherapistIds) || body.hiddenTherapistIds.length>1000 ||
      body.hiddenTherapistIds.some(id=>typeof id!=='string'||!id||id.length>200)) throw Error('Neplatný seznam terapeutů.');
    return {settings:validatePreferences(body.settings), hiddenTherapistIds:[...new Set(body.hiddenTherapistIds)]};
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
      const now=Date.now();let t=table(),p=t&&pager(t),best=null,order=null,prior=null,dir=null;
      if(!t)return;running=true;progress('Hledám nejbližší návštěvu…');
      try{
        if(p?.total>1)await expandPage(id);if(!valid(id))return;
        // Start on the current page; walk toward the time boundary, not page one.
        const seen=new Set();
        for(let count=0;count<1000&&valid(id);count++){
          t=table();if(!t)throw Error('Tabulka zmizela');p=pager(t);const page=p?.page||1;
          if(seen.has(page))break;seen.add(page);
          progress(`Hledám termín · strana ${page}/${p?.total||1}`);
          const range=bounds(t),r=nearestVisitRow(rows(t),now),time=r&&visitRowTime(rowText(r),now);
          if(r&&time!==null&&(!best||time<best.time))best={time,page};
          if(!order&&range)order=range.desc&&!range.asc?'desc':range.asc&&!range.desc?'asc':null;
          if(!p||p.total<=1)break;
          if(!range||!order){ // Unknown ordering: examine remaining pages conservatively.
            dir=page<p.total&&!seen.has(page+1)?'next':page>1&&!seen.has(page-1)?'prev':null;
          }else{
            const older=order==='desc'?'next':'prev',newer=older==='next'?'prev':'next';
            if(range.min<now&&range.max>=now&&best)break;
            if(range.max<now){if(best)break;dir=newer;}
            else if(range.min>=now){if(prior&&prior.max<now&&best)break;dir=older;}
            else dir=newer; // Mixed page with only cancelled future rows.
          }
          prior=range;
          if(!dir||(dir==='next'&&page>=p.total)||(dir==='prev'&&page<=1))break;
          if(seen.has(page+(dir==='next'?1:-1)))break;
          if(!await move(dir,id))throw Error('Stránkování');
        }
        if(!valid(id))return;
        if(!best){progress('Žádná nadcházející návštěva',true);return;}
        while((p=table()&&pager(table()))&&p.page!==best.page){progress(`Otevírám termín · ${p.page}/${p.total}`);if(!await move(p.page>best.page?'prev':'next',id))throw Error('Stránkování');}
        if(!valid(id))return;t=table();const r=t&&nearestVisitRow(rows(t),now);if(!r||visitRowTime(rowText(r),now)!==best.time)throw Error('Výsledek se změnil');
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
    if(path.startsWith('/calendar/')&&settings.cashHighlight){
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
    const weekday=new Date(date+'T12:00:00Z').getUTCDay();
    const working=merge([...(includeOvertime?extraOfficePeriods(resource,events,from,to,blocking):[]),...workRules(resource).filter(rule=>rule.daysOfWeek.includes(weekday))
      .map(rule=>[Math.max(from,localMs(date,rule.startTime)),Math.min(to,localMs(date,rule.endTime))])
      .filter(([start,end])=>start<end)]).map(([start,end])=>({start,end}));
    return { date, from, to, free, busy, working };
  }
  if (typeof window === 'undefined') {
    if (typeof module !== 'undefined') module.exports = { visitRowTime, nearestVisitRow, insuranceCode, syncInsuranceCodes, hasCashTag, syncCashEvents, voucherVisitStatus, calendarWeekLabel, todayEventStatus, patientCardKey, previewModel, seriesSeparated, workingResourceStatus, seriesStatus, seriesAdditions, validatePatientPreferences, patientAllows, alternativeAllowed, groupSlotsByDay, planSeries, workingResources, validatePreferences, validateBundle, makeAppearance, PLUS_DEFAULTS, findSlots, findAllSlots, localMs, arrayOf, parts, rangeChunks, loadRange, pickerPeriod, choosePickerDate };
    return;
  }
  if (window.__fyzionFreeSlotsInstalled) return;
  window.__fyzionFreeSlotsInstalled = true;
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
        const events = values.map(e => ({ start: e.start, end: e.end, resourceId: e.resourceId,
          resourceIds: e.resourceIds, display: e.display, recurrence_settings: e.recurrence_settings,
          isLunch:isLunchEvent(e),isTs:isTsEvent(e),isBorovany:isBorovanyEvent(e),extendedProps: { user_id: e.extendedProps?.user_id, event_type: e.extendedProps?.event_type } }));
        state.batch = { from, to, ids, events, loaded: Date.now() };
      }
    } catch (e) {
      state.error = e.message;
      if (info.type === 'events') state.batch = null;
    }
    state.revision++; render();
  }
  const originalFetch = window.fetch;
  function transportOf(request) {
    const headers = new Headers(request.headers);
    for (const name of ['if-none-match', 'if-modified-since', 'range', 'content-length', 'content-type']) headers.delete(name);
    return { headers, credentials: request.credentials || 'same-origin' };
  }
  window.fetch = function(input, init) {
    const info = classify(typeof input === 'string' || input instanceof URL ? String(input) : input.url,
      init?.method || input?.method || 'GET');
    if (!info) {
      let authRequest;
      try {const request=new Request(input,init);if(new URL(request.url).origin==='https://api.fyzion.cz'&&request.method==='GET')authRequest=transportOf(request);}catch(_){}
      const result=originalFetch.apply(this,arguments);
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
    let info = classify(String(url), method);
    if(!info){try{const u=new URL(String(url),location.href);if(u.origin==='https://api.fyzion.cz'&&String(method).toUpperCase()==='GET')info={type:'auth'};}catch(_){}}
    if (info) info.transport = { headers: new Headers(), credentials: 'same-origin' };
    xhrInfo.set(this, info);
    return originalOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.setRequestHeader = function(name, value) {
    const info = xhrInfo.get(this);
    if (info) info.transport.headers.append(name, value);
    return originalSetHeader.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function() {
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
  async function setTherapistSelection(resources, desiredIds, check, progress) {
    const names=new Map(),wanted=new Set(desiredIds);
    for(const r of resources){
      const name=normalize(r.title).replace(/\s+/g,' ');
      if(!r.id||!name||names.has(name))throw Error('Seznam obsahuje nejednoznačná jména terapeutů. Výběr proveďte ručně.');
      names.set(name,r.id);
    }
    const visible=e=>e.getClientRects().length>0;
    const fields=[...document.querySelectorAll('label.q-select--multiple')].filter(e=>visible(e)&&
      /^(terapeuti|therapists)\b/.test(normalize(e.querySelector('.q-field__native .ellipsis')?.textContent)));
    if(fields.length!==1)throw Error('Otevřete Kalendář. Filtr terapeutů se nepodařilo jednoznačně najít.');
    const field=fields[0],combo=field.querySelector('input[role="combobox"]');
    if(!combo)throw Error('Chybí ovládání filtru terapeutů.');
    let list;
    try{
      if(combo.getAttribute('aria-expanded')!=='true')field.querySelector('.q-field__control').click();
      list=await waitFor(()=>{const l=document.getElementById(combo.getAttribute('aria-controls'));return l&&visible(l)&&l.querySelector('[role="option"]')?l:null;},'Nabídka terapeutů se neotevřela.');
      let scroller=null;
      for(let e=list;e&&e!==document.body;e=e.parentElement){
        if(e.scrollHeight>e.clientHeight+2&&/(auto|scroll|overlay)/.test(getComputedStyle(e).overflowY)){scroller=e;break;}
      }
      const readOptions=()=>[...list.querySelectorAll('[role="option"]')].map(element=>{
        const name=normalize(element.querySelector('.q-item__label')?.textContent).replace(/\s+/g,' '),id=names.get(name),selected=element.getAttribute('aria-selected');
        if(!id)throw Error('Nabídka obsahuje neznámou položku. Výběr proveďte ručně.');
        if(!['true','false'].includes(selected))throw Error('Nelze určit stav výběru terapeuta.');
        return{element,id,selected:selected==='true',disabled:element.getAttribute('aria-disabled')==='true'};
      });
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
        if(option.disabled&&option.selected!==wanted.has(option.id))throw Error('Některého terapeuta nelze přepnout.');
      });
      if([...wanted].some(id=>!available.has(id)))throw Error('Požadovaný terapeut chybí v aktuálním filtru. Zkontrolujte pracoviště.');
      let changed=0;
      await scan(async option=>{
        if(option.selected===wanted.has(option.id))return;
        check();
        const currentOption=readOptions().find(o=>o.id===option.id);
        if(!currentOption)throw Error('Položka terapeuta zmizela. Zkontrolujte částečný výběr ve filtru.');
        currentOption.element.click();changed++;progress(changed);
        await waitFor(()=>{
          const current=readOptions().find(o=>o.id===option.id);
          return current&&current.selected===wanted.has(option.id);
        },'Přepnutí terapeuta nebylo potvrzeno. Seznam může být změněn částečně.');
      });
      const actual=new Set();await scan(async option=>{if(option.selected)actual.add(option.id);});
      if(actual.size!==wanted.size||[...wanted].some(id=>!actual.has(id)))throw Error('Výběr neodpovídá zadání. Zkontrolujte filtr terapeutů.');
      return actual.size;
    }finally{await closeTherapistMenu(combo);}
  }
  async function ensureTherapistVisible(date, resourceId, title) {
    const visible = element => element.getClientRects().length > 0;
    const hasColumn = () => [...document.querySelectorAll('td.fc-timegrid-col[data-date][data-resource-id]')]
      .some(e => e.dataset.date === date && e.dataset.resourceId === resourceId);
    if (hasColumn()) return;
    const expected = normalize(title).replace(/\s+/g, ' ');
    if (!expected || (state.resources || []).filter(r => normalize(r.title).replace(/\s+/g, ' ') === expected).length !== 1)
      throw Error('Jméno terapeuta není v seznamu jednoznačné. Vyberte jeho sloupec ručně.');
    const fields = [...document.querySelectorAll('label.q-select--multiple')].filter(e => visible(e) &&
      /^(terapeuti|therapists)\b/.test(normalize(e.querySelector('.q-field__native .ellipsis')?.textContent)));
    if (fields.length !== 1) throw Error('Filtr terapeutů se nepodařilo jednoznačně najít.');
    const field = fields[0], combo = field.querySelector('input[role="combobox"]');
    if (!combo) throw Error('Chybí ovládání filtru terapeutů.');
    if (combo.getAttribute('aria-expanded') !== 'true') field.querySelector('.q-field__control').click();
    const list = await waitFor(() => {
      const controlled = document.getElementById(combo.getAttribute('aria-controls'));
      return controlled && visible(controlled) && controlled.querySelector('[role="option"]') ? controlled : null;
    }, 'Nabídka terapeutů se neotevřela.');
    const options = [...list.querySelectorAll('[role="option"]')].filter(e =>
      normalize(e.querySelector('.q-item__label')?.textContent).replace(/\s+/g, ' ') === expected);
    if (options.length !== 1) throw Error('Terapeuta nelze v nabídce jednoznačně určit podle jména. Vyberte ho ručně.');
    const option = options[0], selected = option.getAttribute('aria-selected');
    if (option.getAttribute('aria-disabled') === 'true') throw Error('Terapeuta nyní nelze zapnout.');
    if (selected === 'false') {
      option.click();
      await waitFor(() => hasColumn() || [...list.querySelectorAll('[role="option"]')].some(e =>
        normalize(e.querySelector('.q-item__label')?.textContent).replace(/\s+/g, ' ') === expected && e.getAttribute('aria-selected') === 'true'),
        'Zapnutí terapeuta se nepodařilo potvrdit.');
    } else if (selected !== 'true') throw Error('Neznámý stav výběru terapeuta.');
    if (combo.getAttribute('aria-expanded') === 'true') {
      combo.focus();
      combo.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true }));
      combo.dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true }));
      await new Promise(resolve => setTimeout(resolve, 150));
      if (combo.getAttribute('aria-expanded') === 'true') {
        // Kliknutí na samotné tělo stránky zavře nabídku bez kliknutí na buňku kalendáře.
        document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, composed: true, button: 0 }));
        document.body.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, composed: true, button: 0 }));
        document.body.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, button: 0 }));
      }
      await waitFor(() => combo.getAttribute('aria-expanded') !== 'true', 'Nabídku terapeutů se nepodařilo zavřít.');
    }
    await waitFor(hasColumn, 'Terapeut byl vybrán, ale jeho sloupec se neobjevil. Zkontrolujte zobrazení kalendáře.', 10000);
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
    let form,cancelled=false,serviceAttempted=false,serviceSelected=false;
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
    if(requestedService&&!serviceAttempted){
      serviceAttempted=true;progress('Vybírám službu '+requestedService+'…');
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
    const dateValue=/^\d{4}-\d{2}-\d{2}$/.test(old)?date:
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
      if(inputs[0].value!==dateValue){visitInput(inputs[0],dateValue);changed=true;}
      if(inputs[1].value!==time.slice(0,5)){visitInput(inputs[1],time.slice(0,5));changed=true;}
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
      <details open><summary>Moduly</summary><div class="plus-switches"><label><input id="plus-nearestVisit" type="checkbox">Automaticky zvýraznit nejbližší návštěvu klienta</label><label><input id="plus-voucherCounter" type="checkbox">Počítadlo dní od vystavení FT poukazu v nové návštěvě</label><label><input id="plus-therapistAutoHide" type="checkbox">Skrývat tlačítko Zobrazit terapeuty do najetí myší</label><label><input id="plus-calendarWeekLabel" type="checkbox">Lichý / sudý týden u data v kalendáři</label><label><input id="plus-bookingModule" type="checkbox">Objednání z karty klienta</label><label><input id="plus-showPreparationMessages" type="checkbox">Zobrazovat hlášky přípravy návštěvy</label><label><input id="plus-therapistsModule" type="checkbox">Zobrazit terapeuty</label><label><input id="plus-seriesModule" type="checkbox">Naplánovat sérii termínů</label><label><input id="plus-includeOvertime" type="checkbox">Zahrnout nepravidelnou pracovní dobu (přesčas)</label><label><input id="plus-blockBorovany" type="checkbox">Zablokovat Pracuje v Borovanech</label><label><input id="plus-blockTs" type="checkbox">Zablokovat Pracuje v TS</label></div><p class="muted">Série přidá do Volných termínů počet návštěv a volbu jednoho terapeuta. Vypnutí zobrazení terapeutů nezmění aktuální výběr sloupců.</p></details>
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
        #therapists-dock[data-auto-hide="true"]:not(:hover):not(:focus-within):not(:has(#therapists-toggle[aria-expanded="true"])){opacity:0;transition-delay:.35s}
      }
      @media(prefers-reduced-motion:reduce){#therapists-dock{transition:none!important}}
      #therapists-toggle{width:auto;max-width:100%;min-height:28px;padding:5px 9px;font-size:12px;line-height:18px;border-radius:5px;box-shadow:none}
      #therapists-panel{max-height:min(55vh,calc(100vh - 100px));margin:0;padding:10px;border-radius:8px;font-size:12px}
      #therapists-panel button{padding:7px 8px;margin-top:5px;border-radius:5px}
      #therapists-panel>strong,#therapists-panel>p,#therapists-panel>details{display:none!important}
      #therapists-panel button:first-of-type{margin-top:0}
      #therapists-panel p{margin:7px 0}
      #therapists-panel li{padding:6px 0}
    `;
    const dock=document.createElement('div');dock.id='therapists-dock';dock.dataset.autoHide='true';dock.hidden=true;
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
    function positionTherapistDock(){
      if(!therapistModuleEnabled){
        dock.hidden=true;dockRoot.getElementById('therapists-panel').hidden=true;
        dockRoot.getElementById('therapists-toggle').setAttribute('aria-expanded','false');return;
      }
      const fields=[...document.querySelectorAll('label.q-select--multiple')].filter(e=>e.getClientRects().length&&
        /^(terapeuti|therapists)\b/.test(normalize(e.querySelector('.q-field__native .ellipsis')?.textContent)));
      if(fields.length!==1){dock.hidden=true;return;}
      const box=fields[0].getBoundingClientRect();
      if(box.bottom<0||box.bottom>innerHeight-40||box.right<=0||box.left>=innerWidth){dock.hidden=true;return;}
      dock.hidden=false;
      const width=Math.min(Math.max(180,box.width),innerWidth-16);
      const left=Math.max(8,Math.min(box.left,innerWidth-width-8));
      dock.style.left=left+'px';dock.style.top=(box.bottom+6)+'px';dock.style.width=width+'px';
      const menu=dockRoot.getElementById('therapists-panel');
      menu.style.width=Math.min(300,innerWidth-left-8)+'px';
      menu.style.maxHeight=Math.max(80,innerHeight-box.bottom-62)+'px';
    }
    window.addEventListener('resize',positionTherapistDock);
    window.addEventListener('scroll',positionTherapistDock,true);
    const dockObserver=new ResizeObserver(positionTherapistDock);
    dockObserver.observe(document.documentElement);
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
        for(const event of model.busy)block(event.start,event.end,event.isLunch?'Oběd':'Obsazeno',event.isLunch?'#ffe0b2':'#dce9f1','4px','48%');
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
      const stored=JSON.parse(localStorage.getItem(PLUS_KEY)||'{}');
      if(!Object.hasOwn(stored,'rangeExpanded')&&stored.days===40)stored.days=90;
      preferences=validatePreferences(stored);
    }
    catch(_){plusMessage='Nastavení Fyzion+ nelze přečíst; používám výchozí hodnoty.';}
    // Jednorázový návrat na původní místo při aktualizaci; další ruční přesuny zůstávají možné.
    try{
      if(localStorage.getItem('fyzion-plus-position-reset-1.8.3')!=='1'){
        preferences.position=null;
        localStorage.setItem(PLUS_KEY,JSON.stringify(preferences));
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
      for(const key of ['nearestVisit','voucherCounter','therapistAutoHide','calendarWeekLabel','includeOvertime','blockTs','blockBorovany','seriesModule','therapistsModule','bookingModule','hideNativeVisitButton','showPreparationMessages','contrast','hidePopup','timeLabels','hideVisitStatus','insuranceCodes','hatch','cashHighlight']) el('plus-'+key).checked=preferences[key];
      for(const key of ['offColor','hatchColor','cashColor','duration','days']) el(key==='days'?'days':'plus-'+key).value=String(preferences[key]);
      el('first-within40').checked=preferences.firstWithin40;
      el('series-count').value=String(preferences.seriesCount);el('series-single').checked=preferences.seriesSingle;
      therapistModuleEnabled=preferences.therapistsModule;positionTherapistDock();
    }
    function persistPreferences(){
      try{localStorage.setItem(PLUS_KEY,JSON.stringify(preferences));plusMessage='Nastavení Fyzion+ uloženo.';}
      catch(_){plusMessage='Nastavení nelze uložit. Změny platí pouze do obnovení stránky.';}
      el('plus-message').textContent=plusMessage;
      therapistModuleEnabled=preferences.therapistsModule;positionTherapistDock();
      applyAppearance();
    }
    syncPreferenceControls();
    el('duration').value=String(preferences.duration);el('days').value=String(preferences.days);
    applyAppearance();
    for(const key of ['nearestVisit','voucherCounter','therapistAutoHide','calendarWeekLabel','includeOvertime','blockTs','blockBorovany','seriesModule','therapistsModule','bookingModule','hideNativeVisitButton','showPreparationMessages','contrast','hidePopup','timeLabels','hideVisitStatus','insuranceCodes','hatch','cashHighlight','offColor','hatchColor','cashColor','duration','days']){
      el(key==='days'?'days':'plus-'+key).onchange=()=>{
        try{
          let value=el(key==='days'?'days':'plus-'+key).value;
          if(typeof PLUS_DEFAULTS[key]==='boolean')value=el('plus-'+key).checked;
          if(key==='duration'||key==='days')value=Number(value);
          preferences=validatePreferences({...preferences,[key]:value});
          if(key==='seriesModule'||key==='includeOvertime'||key==='blockTs'||key==='blockBorovany'){clear();resultLoaded=null;render();}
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
      const body={app:'Fyzion+',schema:1,version:PLUS_VERSION,settings:preferences,hiddenTherapistIds:[...permanentlyHidden]};
      const url=URL.createObjectURL(new Blob([JSON.stringify(body,null,2)],{type:'application/json'}));
      const link=document.createElement('a');link.href=url;link.download='fyzion-plus-nastaveni.json';
      root.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
      el('plus-message').textContent='Export obsahuje nastavení a ID skrytých terapeutů, nikoliv údaje pacientů.';
    };
    async function importPreferences(body){
      if(searching||navigating)throw Error('Nejprve dokončete hledání nebo přechod na termín.');
      const bundle=validateBundle(body);
      const beforeConfig=localStorage.getItem(PLUS_KEY),beforeHidden=localStorage.getItem(SETTINGS_KEY);
      try{
        localStorage.setItem(PLUS_KEY,JSON.stringify(bundle.settings));
        localStorage.setItem(SETTINGS_KEY,JSON.stringify(bundle.hiddenTherapistIds));
      }catch(e){
        try{if(beforeConfig===null)localStorage.removeItem(PLUS_KEY);else localStorage.setItem(PLUS_KEY,beforeConfig);
          if(beforeHidden===null)localStorage.removeItem(SETTINGS_KEY);else localStorage.setItem(SETTINGS_KEY,beforeHidden);}catch(_){}
        throw Error('Import se nepodařilo uložit. Zkontrolujte dostupnost úložiště prohlížeče.');
      }
      preferences=bundle.settings;permanentlyHidden.clear();excluded.clear();saveTherapistSelection();
      for(const id of bundle.hiddenTherapistIds)permanentlyHidden.add(id);
      settingsKey=null;selectionKey=null;clear();resultLoaded=null;
      syncPreferenceControls();el('duration').value=String(preferences.duration);el('days').value=String(preferences.days);
      restorePosition();applyAppearance();render();
      el('plus-message').textContent='Nastavení bylo importováno. Předchozí nastavení bylo nahrazeno.';
    }
    el('plus-import').onclick=()=>el('plus-file').click();
    el('plus-file').onchange=async()=>{
      try{
        const file=el('plus-file').files[0];if(!file)return;
        if(file.size>65536)throw Error('Soubor nastavení je příliš velký (maximum 64 kB).');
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

    render = () => {
      syncCalendarWeekLabel();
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
      for(const k of ['nearestVisit','voucherCounter','therapistAutoHide','calendarWeekLabel','includeOvertime','blockTs','blockBorovany','seriesModule','therapistsModule','bookingModule','hideNativeVisitButton','showPreparationMessages','contrast','hidePopup','timeLabels','hideVisitStatus','insuranceCodes','hatch','cashHighlight','offColor','hatchColor','cashColor','duration','days'])el(k==='days'?'days':'plus-'+k).disabled=searching||navigating;
      el('first-within40').disabled=searching||navigating;
      el('restore-search').disabled=searching||navigating;
      el('voucher-issued').disabled=searching||navigating;
      el('search-range-note').textContent=`Rozsah hledání: ${preferences.days} kalendářních dní. Změníte přes + → Výchozí hledání.`;
      el('work-scope-note').textContent=(preferences.includeOvertime?'Týdenní rozvrh včetně nepravidelné pracovní doby (přesčasů).':'Pouze pravidelný týdenní rozvrh; přesčasy jsou vypnuté.')+' Praha. Začátky po 15 minutách. Nic se automaticky nerezervuje.';
      host.classList.toggle('booking-disabled',!preferences.bookingModule);
      host.classList.toggle('no-booking-context',!patientCardKey(location.pathname));
      el('toggle').hidden=!/^\/calendar(?:\/|$)/.test(location.pathname);
      el('tile-row').hidden=el('toggle').hidden;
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
      if(!state.transport){el('therapists-message').textContent='Nejprve otevřete kalendář a počkejte na přihlášené načtení dat.';return;}
      navigating=true;render();
      const snapshot=state.changes,abort=new AbortController(),timeout=setTimeout(()=>abort.abort(),TIMEOUTS.search);
      const check=()=>{if(abort.signal.aborted||snapshot!==state.changes)throw Error('Operace byla přerušena. Zkontrolujte aktuální výběr terapeutů.');};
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
          el('therapists-message').textContent='Přepínám kalendář na dnešek…';
          await navigateCalendarDate(todayDate,check);
          if(parts(Date.now()).date!==todayDate)throw Error('Během výběru se změnil den. Zopakujte výběr.');
        }
        const count=await setTherapistSelection(resources,desired,check,n=>{el('therapists-message').textContent=`Upravuji výběr terapeutů: ${n} změn…`;});
        el('therapists-message').textContent=mode==='now'?`Právě pracují: vybráno ${count} terapeutů podle skutečného dnešního času.`:
          mode==='today'?`Dnes pracují: vybráno ${count} terapeutů s dnešními událostmi. Kalendář přesunut na dnešek.`:
          mode==='all'?`Vybráni všichni povolení terapeuti (${count}).`:'Všichni terapeuti jsou skrytí.';
      }catch(e){el('therapists-message').textContent=`Výběr se nepodařilo dokončit: ${e.message}`;}
      finally{clearTimeout(timeout);navigating=false;render();}
    }
    for(const mode of ['now','today','all','none'])el('therapists-'+mode).onclick=()=>{
      el('therapists-panel').hidden=true;
      el('therapists-toggle').setAttribute('aria-expanded','false');
      el('therapists-toggle').focus();
      return changeTherapists(mode);
    };
    el('cancel').onclick = () => {controller?.abort();preparationController?.abort();};
    // FYZION_NEAREST_FREE_TILE_V1: independent quick search, no changes to main search settings.
    (() => {
      const row = el('tile-row');
      if (!row || !row.parentElement || root.getElementById('quick-nearest-free')) return;
      const tile = document.createElement('section'); tile.id='quick-nearest-free'; tile.hidden=true;
      tile.style.cssText='width:260px;max-width:calc(100vw - 24px);background:#fff;color:#34454c;border:1px solid #e8c5d1;border-radius:10px;padding:10px;box-shadow:0 3px 12px #0002;display:grid;gap:6px;';
      const title=document.createElement('strong'); title.textContent='Nejbližší volný termín';
      title.style.cssText='font-size:13px;font-weight:600;';
      const select=document.createElement('select'); select.setAttribute('aria-label','Terapeut pro nejbližší volný termín');
      select.style.cssText='width:100%;margin:0;padding:6px;border:1px solid #ddd;border-radius:6px;background:white;color:#34454c;';
      const button=document.createElement('button'); button.type='button'; button.textContent='Najít nejbližší termín';
      button.style.cssText='width:100%;margin:0;padding:8px 6px;border:0;border-radius:7px;background:#a52352;color:white;font-size:13px;white-space:normal;';
      const note=document.createElement('small'); note.setAttribute('role','status'); note.setAttribute('aria-live','polite');
      note.style.cssText='color:#606a70;font-size:11px;line-height:1.35;'; note.textContent='Souvislých 30 min · od aktuálního času';
      const cancel=document.createElement('button');cancel.type='button';cancel.textContent='Zrušit hledání';cancel.hidden=true;
      cancel.style.cssText='padding:5px;border:1px solid #ddd;border-radius:6px;background:white;color:#34454c;';
      tile.append(title,select,button,note,cancel);
      if(getComputedStyle(row.parentElement).flexDirection==='column-reverse')row.before(tile);else row.after(tile);
      const key='fyzion-plus-quick-nearest-therapist-v1';
      let chosen='', signature='', found=null, foundAt=0, foundChanges=null, foundOvertime=null, running=false, abort=null;
      try{chosen=localStorage.getItem(key)||'';}catch(_){}
      const dayFmt=new Intl.DateTimeFormat('cs-CZ',{timeZone:'Europe/Prague',weekday:'short',day:'numeric',month:'numeric',year:'numeric'});
      const timeFmt=new Intl.DateTimeFormat('cs-CZ',{timeZone:'Europe/Prague',hour:'2-digit',minute:'2-digit'});
      const format=s=>dayFmt.format(s.start)+' · '+timeFmt.format(s.start)+'–'+timeFmt.format(s.end);
      function invalidate(message){found=null;button.textContent='Najít nejbližší termín';if(message)note.textContent=message;}
      function sync(){
        const visible=!row.hidden&&!el('toggle').hidden&&/^\/calendar(?:\/|$)/.test(location.pathname);
        tile.hidden=!visible; if(!visible){if(running)abort?.abort();return;}
        const list=(state.resources||[]).filter(r=>r.id&&!permanentlyHidden.has(r.id));
        const next=JSON.stringify(list.map(r=>[r.id,r.title]));
        if(next!==signature&&!running){
          signature=next;const options=[new Option('Vyberte terapeuta…',''),...list.map(r=>new Option(r.title||'Terapeut',r.id))];
          select.replaceChildren(...options);select.value=list.some(r=>r.id===chosen)?chosen:'';
          if(found&&found.resourceId!==select.value)invalidate('Vyberte terapeuta.');
        }
        if(found&&!running&&(found.start<=Date.now()||Date.now()-foundAt>=120000||foundChanges!==state.changes||foundOvertime!==preferences.includeOvertime))invalidate('Dostupnost se mohla změnit. Vyhledejte znovu.');
        const ready=!!state.transport&&!!state.resources&&!state.pending.size;
        select.disabled=running||searching||navigating||!list.length;
        button.disabled=running||searching||navigating||!ready||!select.value;
        button.style.opacity=button.disabled?'0.65':'1';
      }
      async function run(openIfSame){
        if(running||searching||navigating||!select.value||!state.transport||state.pending.size)return;
        const previous=openIfSame?found:null,id=select.value,changes=state.changes,includeOvertime=preferences.includeOvertime;
        running=true;navigating=true;found=null;abort=new AbortController();const signal=abort.signal;
        const timer=setTimeout(()=>abort?.abort(),Math.max(30000,Number(TIMEOUTS.search)||30000));
        const check=()=>{if(signal.aborted||changes!==state.changes||!/^\/calendar(?:\/|$)/.test(location.pathname)||permanentlyHidden.has(id))throw Error('Hledání přerušeno. Zkuste znovu.');};
        button.textContent='Ověřuji dostupnost…';note.textContent='Načítám aktuální rozvrh…';cancel.hidden=false;
        try{
          render();sync();
          const auth={headers:new Headers(state.transport.headers),credentials:state.transport.credentials};
          const resources=arrayOf(await readApi('https://api.fyzion.cz/v1/calendar-users/resources/',auth,signal));check();
          const matches=resources.filter(r=>r.id===id);
          if(matches.length!==1)throw Error('Terapeuta nelze jednoznačně ověřit.');
          const date=parts(Date.now()).date,chunks=rangeChunks(date,180);let candidate=null;
          for(let index=0;index<chunks.length;index++){
            check();const chunk=chunks[index];
            note.textContent='Kontroluji '+dayFmt.format(chunk.from)+' až '+dayFmt.format(chunk.to-1)+'…';
            const url=new URL('https://api.fyzion.cz/v1/calendar-users/events/');
            url.searchParams.set('start',new Date(chunk.from).toISOString());url.searchParams.set('end',new Date(chunk.to).toISOString());url.searchParams.append('user_ids',id);
            const events=availabilityOnly(arrayOf(await readApi(url,auth,signal)));check();
            const result=findAllSlots({resources:matches,events,from:chunk.from,to:chunk.to,duration:30,now:Date.now(),limit:1,patientPreferences:null,includeOvertime,blocking:preferences});
            if(result.slots.length){candidate=result.slots[0];break;}
          }
          check();
          if(!candidate){invalidate('Žádný ověřený 30minutový termín v následujících 180 dnech.');return;}
          if(candidate.start<=Date.now())throw Error('Termín právě začal. Vyhledejte znovu.');
          found=candidate;foundAt=Date.now();foundChanges=changes;foundOvertime=includeOvertime;
          button.textContent=format(candidate);
          if(previous&&previous.start===candidate.start&&previous.resourceId===candidate.resourceId){
            cancel.hidden=true;note.textContent='Otevírám termín v kalendáři…';
            note.textContent=await navigateToSlot(candidate,id);
          }else note.textContent=previous?'Nejbližší termín se změnil. Kliknutím otevřete nový.':'30 min · kliknutím ověřit a otevřít v kalendáři';
        }catch(e){invalidate(signal.aborted?'Hledání zrušeno nebo vypršel čas.':'Nelze ověřit: '+e.message);}
        finally{clearTimeout(timer);abort=null;running=false;navigating=false;cancel.hidden=true;render();sync();}
      }
      select.onchange=()=>{chosen=select.value;try{localStorage.setItem(key,chosen);}catch(_){}invalidate('Souvislých 30 min · od aktuálního času');sync();if(chosen)void run(false);};
      button.onclick=()=>void run(!!found);cancel.onclick=()=>abort?.abort();
      sync();setInterval(sync,500);
    })();

    // FYZION_EMBEDDED_UPDATER_V1
    // FYZION_EMBEDDED_UPDATER_V2
    // FYZION_EMBEDDED_UPDATER_V21
    // FYZION_EMBEDDED_UPDATER_V22
    (()=>{
    const fzUpdaterSnapshot = [
      "Ly8gPT1Vc2VyU2NyaXB0PT0KLy8gQG5hbWUgICAgICAgICBGeXppb24rCi8vIEBuYW1lc3BhY2UgICAgbG9jYWwuZnl6aW9uLmhlbHBlcnMKLy8gQHZlcnNpb24gICAgICAxLjguMjYKLy8gQGhvbWVwYWdlVVJMICBodHRwczovL2dpdGh1Yi5jb20vYnJ1aGFlZHdpbi9GeXppb25fdXByYXZ5Ci8vIEBkZXNjcmlwdGlvbiAgRnl6aW9uKyDigJMgc3BvbGXEjW7DqSBtZW51IHZ6aGxlZHUgYSB2b2xuw71jaCB0ZXJtw61uxa8sIG5hc3RhdmVuw60gYSBwxZllbm9zIG1lemkgcG/EjcOtdGHEjWkuCi8vIEBtYXRjaCAgICAgICAgaHR0cHM6Ly9hcHAuZnl6aW9uLmN6LyoKLy8gQHJ1bi1hdCAgICAgICBkb2N1bWVudC1zdGFydAovLyBAZ3JhbnQgICAgICAgIG5vbmUKLy8gQHNhbmRib3ggICAgICByYXcKLy8gPT0vVXNlclNjcmlwdD09CgooKCkgPT4gewogICd1c2Ugc3RyaWN0JzsKICBjb25zdCBaT05FID0gJ0V1cm9wZS9QcmFndWUnOwogIGNvbnN0IE1JTiA9IDYwMDAwOwogIGNvbnN0IE1BWF9BR0UgPSAxMjAwMDA7CiAgY29uc3QgVElNRU9VVFM9T2JqZWN0LmZyZWV6ZSh7c2VhcmNoOjE4MDAwMCxwcmV2aWV3OjYwMDAwLHByZXBhcmF0aW9uOjEyMDAwMCxjb250cm9sOjEwMDAwLGZvcm06MzAwMDAsc2V0dGxlOjI0MDAwfSk7CiAgY29uc3QgcGFydHNDYWNoZT1uZXcgTWFwKCksbG9jYWxUaW1lQ2FjaGU9bmV3IE1hcCgpOwogIGNvbnN0IGZtdCA9IG5ldyBJbnRsLkRhdGVUaW1lRm9ybWF0KCdlbi1DQScsIHsKICAgIHRpbWVab25lOiBaT05FLCB5ZWFy",
      "OiAnbnVtZXJpYycsIG1vbnRoOiAnMi1kaWdpdCcsIGRheTogJzItZGlnaXQnLAogICAgaG91cjogJzItZGlnaXQnLCBtaW51dGU6ICcyLWRpZ2l0Jywgc2Vjb25kOiAnMi1kaWdpdCcsIGhvdXJDeWNsZTogJ2gyMycKICB9KTsKICBmdW5jdGlvbiBwYXJ0cyhtcykgewogICAgaWYocGFydHNDYWNoZS5oYXMobXMpKXJldHVybiBwYXJ0c0NhY2hlLmdldChtcyk7CiAgICBjb25zdCBwID0gT2JqZWN0LmZyb21FbnRyaWVzKGZtdC5mb3JtYXRUb1BhcnRzKG5ldyBEYXRlKG1zKSkubWFwKHggPT4gW3gudHlwZSwgeC52YWx1ZV0pKTsKICAgIGNvbnN0IHJlc3VsdD1PYmplY3QuZnJlZXplKHsgZGF0ZTogYCR7cC55ZWFyfS0ke3AubW9udGh9LSR7cC5kYXl9YCwgdGltZTogYCR7cC5ob3VyfToke3AubWludXRlfToke3Auc2Vjb25kfWAgfSk7CiAgICBpZihwYXJ0c0NhY2hlLnNpemU+PTI0MDAwKXBhcnRzQ2FjaGUuY2xlYXIoKTsKICAgIHBhcnRzQ2FjaGUuc2V0KG1zLHJlc3VsdCk7cmV0dXJuIHJlc3VsdDsKICB9CiAgZnVuY3Rpb24gY2FsZW5kYXJXZWVrTGFiZWwoZGF0ZXMpewogICAgY29uc3Qgd2Vla3M9bmV3IE1hcCgpOwogICAgZm9yKGNvbnN0IGRhdGUgb2YgWy4uLm5ldyBTZXQoZGF0ZXMpXS5zb3J0KCkpewogICAgICBpZighL15cZHs0fS1cZHsyfS1cZHsyfSQvLnRlc3QoZGF0ZSkpY29udGludWU7CiAgICAgIGNvbnN0IGRheT1uZXcgRGF0ZShkYXRlKydUMTI6MDA6MDBaJyk7CiAgICAgIGlmKCFOdW1iZXIuaXNGaW5pdGUoZGF5LmdldFRpbWUo",
      "KSl8fGRheS50b0lTT1N0cmluZygpLnNsaWNlKDAsMTApIT09ZGF0ZSljb250aW51ZTsKICAgICAgZGF5LnNldFVUQ0RhdGUoZGF5LmdldFVUQ0RhdGUoKSs0LShkYXkuZ2V0VVRDRGF5KCl8fDcpKTsKICAgICAgY29uc3QgeWVhcj1kYXkuZ2V0VVRDRnVsbFllYXIoKTsKICAgICAgY29uc3Qgd2Vlaz1NYXRoLmNlaWwoKChkYXktRGF0ZS5VVEMoeWVhciwwLDEsMTIpKS84NjQwMDAwMCsxKS83KTsKICAgICAgd2Vla3Muc2V0KHllYXIrJy0nK3dlZWssd2Vlayk7CiAgICB9CiAgICBjb25zdCB2YWx1ZXM9Wy4uLndlZWtzLnZhbHVlcygpXTsKICAgIGlmKCF2YWx1ZXMubGVuZ3RoKXJldHVybicnOwogICAgaWYodmFsdWVzLmxlbmd0aD4yKXJldHVybidMaWNow6kgaSBzdWTDqSB0w71kbnknOwogICAgcmV0dXJuIHZhbHVlcy5tYXAod2Vlaz0+YCR7d2VlayUyPydMaWNow70nOidTdWTDvSd9IHTDvWRlbiAoJHt3ZWVrfS4pYCkuam9pbignIC8gJyk7CiAgfQogIGZ1bmN0aW9uIGxvY2FsTXMoZGF0ZSwgdGltZSkgewogICAgY29uc3Qga2V5PWRhdGUrJ1QnK3RpbWU7CiAgICBpZihsb2NhbFRpbWVDYWNoZS5oYXMoa2V5KSlyZXR1cm4gbG9jYWxUaW1lQ2FjaGUuZ2V0KGtleSk7CiAgICBjb25zdCB0YXJnZXQgPSBEYXRlLnBhcnNlKGAke2RhdGV9VCR7dGltZX1aYCk7CiAgICBpZiAoIU51bWJlci5pc0Zpbml0ZSh0YXJnZXQpKSB0aHJvdyBFcnJvcignTmVwbGF0bsOpIGRhdHVtIG5lYm8gxI1hcy4nKTsKICAgIGNvbnN0IG9mZnNldHMgPSBuZXcgU2V0KCk7",
      "CiAgICBmb3IgKGNvbnN0IGRlbHRhIG9mIFstMzYsIDAsIDM2XSkgewogICAgICBjb25zdCBzYW1wbGUgPSB0YXJnZXQgKyBkZWx0YSAqIDM2MDAwMDA7CiAgICAgIGNvbnN0IHAgPSBwYXJ0cyhzYW1wbGUpOwogICAgICBvZmZzZXRzLmFkZChEYXRlLnBhcnNlKGAke3AuZGF0ZX1UJHtwLnRpbWV9WmApIC0gc2FtcGxlKTsKICAgIH0KICAgIGNvbnN0IG1hdGNoZXMgPSBbLi4ub2Zmc2V0c10ubWFwKG8gPT4gdGFyZ2V0IC0gbykuZmlsdGVyKG1zID0+IHsKICAgICAgY29uc3QgcCA9IHBhcnRzKG1zKTsgcmV0dXJuIHAuZGF0ZSA9PT0gZGF0ZSAmJiBwLnRpbWUgPT09IHRpbWU7CiAgICB9KTsKICAgIGlmIChtYXRjaGVzLmxlbmd0aCAhPT0gMSkgdGhyb3cgRXJyb3IoJ05lamVkbm96bmHEjW7DvSBuZWJvIG5lZXhpc3R1asOtY8OtIMSNYXMgcMWZaSB6bcSbbsSbIGxldG7DrWhvIMSNYXN1LicpOwogICAgaWYobG9jYWxUaW1lQ2FjaGUuc2l6ZT49NTAwMClsb2NhbFRpbWVDYWNoZS5jbGVhcigpOwogICAgbG9jYWxUaW1lQ2FjaGUuc2V0KGtleSxtYXRjaGVzWzBdKTsKICAgIHJldHVybiBtYXRjaGVzWzBdOwogIH0KICBmdW5jdGlvbiBuZXh0RGF5KGRhdGUpIHsgcmV0dXJuIG5ldyBEYXRlKERhdGUucGFyc2UoYCR7ZGF0ZX1UMTI6MDA6MDBaYCkgKyA4NjQwMDAwMCkudG9JU09TdHJpbmcoKS5zbGljZSgwLCAxMCk7IH0KICBmdW5jdGlvbiBhZGREYXlzKGRhdGUsIGNvdW50KSB7IHJldHVybiBuZXcgRGF0ZShEYXRlLnBhcnNlKGAke2RhdGV9VDEyOjAw",
      "OjAwWmApICsgY291bnQgKiA4NjQwMDAwMCkudG9JU09TdHJpbmcoKS5zbGljZSgwLCAxMCk7IH0KICBmdW5jdGlvbiB2b3VjaGVyRmlyc3RCZWZvcmUoZW5hYmxlZCwgZGF0ZSkgewogICAgaWYgKCFlbmFibGVkKSByZXR1cm4gSW5maW5pdHk7CiAgICBjb25zdCBwYXJzZWQgPSB0eXBlb2YgZGF0ZSA9PT0gJ3N0cmluZycgJiYgL15cZHs0fS1cZHsyfS1cZHsyfSQvLnRlc3QoZGF0ZSkgPyBEYXRlLnBhcnNlKGAke2RhdGV9VDEyOjAwOjAwWmApIDogTmFOOwogICAgaWYgKCFOdW1iZXIuaXNGaW5pdGUocGFyc2VkKSB8fCBkYXRlLnN0YXJ0c1dpdGgoJzAwMDAnKSB8fCBuZXcgRGF0ZShwYXJzZWQpLnRvSVNPU3RyaW5nKCkuc2xpY2UoMCwgMTApICE9PSBkYXRlKQogICAgICB0aHJvdyBFcnJvcignVnliZXJ0ZSBwbGF0bsOpIGRhdHVtIHYgcG9saSBWeXN0YXZlbsOtIEZUIHBvdWthenUuJyk7CiAgICAvLyBFeGNsdXNpdmUgbWlkbmlnaHQgYWZ0ZXIgdGhlIGluY2x1c2l2ZSA0MHRoIGNhbGVuZGFyIGRheSAoUHJhZ3VlIHRpbWUpLgogICAgY29uc3QgZGVhZGxpbmUgPSBhZGREYXlzKGRhdGUsIDQxKTsKICAgIGlmICghL15cZHs0fS1cZHsyfS1cZHsyfSQvLnRlc3QoZGVhZGxpbmUpKSB0aHJvdyBFcnJvcignRGF0dW0gdnlzdGF2ZW7DrSBGVCBwb3VrYXp1IGplIG1pbW8gcG9kcG9yb3ZhbsO9IHJvenNhaC4nKTsKICAgIHJldHVybiBsb2NhbE1zKGRlYWRsaW5lLCAnMDA6MDA6MDAnKTsKICB9CiAgZnVuY3Rpb24gdm91Y2hlclZpc2l0U3RhdHVzKGlz",
      "c3VlZCx2aXNpdFZhbHVlKXsKICAgIGNvbnN0IHBhcnNlPXZhbHVlPT57CiAgICAgIGNvbnN0IHJhdz1TdHJpbmcodmFsdWV8fCcnKS50cmltKCk7CiAgICAgIGNvbnN0IG1hdGNoPS9eKFxkezEsMn0pXC5ccyooXGR7MSwyfSlcLlxzKihcZHs0fSkkLy5leGVjKHJhdyk7CiAgICAgIGNvbnN0IGRhdGU9bWF0Y2g/YCR7bWF0Y2hbM119LSR7bWF0Y2hbMl0ucGFkU3RhcnQoMiwnMCcpfS0ke21hdGNoWzFdLnBhZFN0YXJ0KDIsJzAnKX1gOnJhdzsKICAgICAgY29uc3QgbXM9L15cZHs0fS1cZHsyfS1cZHsyfSQvLnRlc3QoZGF0ZSk/RGF0ZS5wYXJzZShkYXRlKydUMTI6MDA6MDBaJyk6TmFOOwogICAgICByZXR1cm4gTnVtYmVyLmlzRmluaXRlKG1zKSYmIWRhdGUuc3RhcnRzV2l0aCgnMDAwMCcpJiZuZXcgRGF0ZShtcykudG9JU09TdHJpbmcoKS5zbGljZSgwLDEwKT09PWRhdGU/e2RhdGUsbXN9Om51bGw7CiAgICB9OwogICAgaWYoIWlzc3VlZClyZXR1cm57a2luZDonbWlzc2luZycsdGV4dDonVnlwbMWIdGUgZGF0dW0gdnlzdGF2ZW7DrSBGVCBwb3VrYXp1IHBybyBrb250cm9sdSA0MGRlbm7DrSBsaMWvdHkuJ307CiAgICBjb25zdCBzdGFydD1wYXJzZShpc3N1ZWQpLHZpc2l0PXBhcnNlKHZpc2l0VmFsdWUpOwogICAgaWYoIXN0YXJ0KXJldHVybntraW5kOidpbnZhbGlkJyx0ZXh0OidEYXR1bSB2eXN0YXZlbsOtIEZUIHBvdWthenUgbmVuw60gcGxhdG7DqS4nfTsKICAgIGlmKCF2aXNpdClyZXR1cm57a2luZDonaW52YWxpZCcsdGV4dDonWmFkZWp0",
      "ZSBwbGF0bsOpIGRhdHVtIG7DoXbFoXTEm3Z5IHBybyB2w71wb8SNZXQgbGjFr3R5Lid9OwogICAgY29uc3QgZGF5cz1NYXRoLnJvdW5kKCh2aXNpdC5tcy1zdGFydC5tcykvODY0MDAwMDApOwogICAgaWYoZGF5czwwKXJldHVybntraW5kOidiZWZvcmUnLGRheXMsdGV4dDpgTsOhdsWhdMSbdmEgamUgJHstZGF5c30gZG7DrSBwxZllZCB2eXN0YXZlbsOtbSBGVCBwb3VrYXp1LiBaa29udHJvbHVqdGUgZGF0YS5gfTsKICAgIGlmKGRheXM+NDApcmV0dXJue2tpbmQ6J2xhdGUnLGRheXMscmVtYWluaW5nOjQwLWRheXMsdGV4dDpgT2QgdnlzdGF2ZW7DrSBGVCBwb3VrYXp1OiAke2RheXN9IGRuw60uIExoxa90YSA0MCBkbsOtIHBybyBwcnZuw60gbsOhdsWhdMSbdnUgamUgcMWZZWtyb8SNZW5hIG8gJHtkYXlzLTQwfSBkbsOtLmB9OwogICAgcmV0dXJue2tpbmQ6J29rJyxkYXlzLHJlbWFpbmluZzo0MC1kYXlzLHRleHQ6YE9kIHZ5c3RhdmVuw60gRlQgcG91a2F6dTogJHtkYXlzfSBkbsOtIHogNDAuICR7ZGF5cz09PTQwPydQb3NsZWRuw60gZGVuIGxoxa90eSBwcnZuw60gbsOhdsWhdMSbdnkuJzpgRG8ga29uY2UgbGjFr3R5IHpiw712w6EgJHs0MC1kYXlzfSBkbsOtLmB9YH07CiAgfQogIGZ1bmN0aW9uIHJhbmdlQ2h1bmtzKGRhdGUsIGRheXMpIHsKICAgIGlmICghL15cZHs0fS1cZHsyfS1cZHsyfSQvLnRlc3QoZGF0ZSkgfHwgIU51bWJlci5pc0ludGVnZXIoZGF5cykgfHwgZGF5cyA8IDEgfHwgZGF5cyA+IDE4MCkKICAgICAgdGhyb3cgRXJyb3Io",
      "J1Z5YmVydGUgZGF0dW0gYSByb3pzYWggMeKAkzE4MCBkbsOtLicpOwogICAgY29uc3QgY2h1bmtzID0gW107CiAgICBmb3IgKGxldCBpID0gMDsgaSA8IGRheXM7IGkgKz0gNykgY2h1bmtzLnB1c2goeyBmcm9tOiBsb2NhbE1zKGFkZERheXMoZGF0ZSwgaSksICcwMDowMDowMCcpLAogICAgICB0bzogbG9jYWxNcyhhZGREYXlzKGRhdGUsIE1hdGgubWluKGRheXMsIGkgKyA3KSksICcwMDowMDowMCcpIH0pOwogICAgcmV0dXJuIGNodW5rczsKICB9CiAgZnVuY3Rpb24gYXZhaWxhYmlsaXR5T25seSh2YWx1ZXMpIHsKICAgIHJldHVybiB2YWx1ZXMubWFwKGUgPT4gKHsgc3RhcnQ6IGUuc3RhcnQsIGVuZDogZS5lbmQsIHJlc291cmNlSWQ6IGUucmVzb3VyY2VJZCwKICAgICAgcmVzb3VyY2VJZHM6IGUucmVzb3VyY2VJZHMsIGRpc3BsYXk6IGUuZGlzcGxheSwgcmVjdXJyZW5jZV9zZXR0aW5nczogZS5yZWN1cnJlbmNlX3NldHRpbmdzLAogICAgICBpc0x1bmNoOmlzTHVuY2hFdmVudChlKSxpc1RzOmlzVHNFdmVudChlKSxpc0Jvcm92YW55OmlzQm9yb3ZhbnlFdmVudChlKSxleHRlbmRlZFByb3BzOiB7IHVzZXJfaWQ6IGUuZXh0ZW5kZWRQcm9wcz8udXNlcl9pZCwgZXZlbnRfdHlwZTogZS5leHRlbmRlZFByb3BzPy5ldmVudF90eXBlIH0gfSkpOwogIH0KICBhc3luYyBmdW5jdGlvbiBsb2FkUmFuZ2UoeyBkYXRlLCBkYXlzLCByZXNvdXJjZUlkLCBnZXRFdmVudHMsIGNoZWNrID0gKCkgPT4ge30sIHByb2dyZXNzID0gKCkgPT4ge30gfSkgewogICAg",
      "Y29uc3QgY2h1bmtzPXJhbmdlQ2h1bmtzKGRhdGUsZGF5cyksYmF0Y2hlcz1uZXcgQXJyYXkoY2h1bmtzLmxlbmd0aCk7CiAgICBjb25zdCBsb2FkZWQ9RGF0ZS5ub3coKTtsZXQgbmV4dD0wLGRvbmU9MCxmYWlsdXJlPW51bGw7CiAgICBwcm9ncmVzcygwLGNodW5rcy5sZW5ndGgpOwogICAgY29uc3Qgd29ya2VyPWFzeW5jKCk9PnsKICAgICAgd2hpbGUoIWZhaWx1cmUpewogICAgICAgIGNvbnN0IGluZGV4PW5leHQrKztpZihpbmRleD49Y2h1bmtzLmxlbmd0aClyZXR1cm47CiAgICAgICAgdHJ5ewogICAgICAgICAgY2hlY2soKTtjb25zdCBib2R5PWF3YWl0IGdldEV2ZW50cyhjaHVua3NbaW5kZXhdLHJlc291cmNlSWQpO2NoZWNrKCk7CiAgICAgICAgICBpZihmYWlsdXJlKXJldHVybjsKICAgICAgICAgIGJhdGNoZXNbaW5kZXhdPWF2YWlsYWJpbGl0eU9ubHkoYXJyYXlPZihib2R5KSk7cHJvZ3Jlc3MoKytkb25lLGNodW5rcy5sZW5ndGgpOwogICAgICAgIH1jYXRjaChlcnJvcil7ZmFpbHVyZT1lcnJvcjtyZXR1cm47fQogICAgICB9CiAgICB9OwogICAgYXdhaXQgUHJvbWlzZS5hbGwoQXJyYXkuZnJvbSh7bGVuZ3RoOk1hdGgubWluKDMsY2h1bmtzLmxlbmd0aCl9LHdvcmtlcikpOwogICAgaWYoZmFpbHVyZSl0aHJvdyBmYWlsdXJlOwogICAgY2hlY2soKTtjb25zdCBldmVudHM9YmF0Y2hlcy5mbGF0KCk7CiAgICBpZihEYXRlLm5vdygpLWxvYWRlZD49TUFYX0FHRSl0aHJvdyBFcnJvcignTmHEjXRlbsOhIGRhdGEganNvdSBwxZnDrWxpxaEg",
      "c3RhcsOhLiBab3Bha3VqdGUgaGxlZMOhbsOtLicpOwogICAgcHJvZ3Jlc3MoY2h1bmtzLmxlbmd0aCwgY2h1bmtzLmxlbmd0aCk7CiAgICByZXR1cm4geyBldmVudHMsIGZyb206IGNodW5rc1swXS5mcm9tLCB0bzogY2h1bmtzW2NodW5rcy5sZW5ndGggLSAxXS50bywgbG9hZGVkIH07CiAgfQogIGZ1bmN0aW9uIGFycmF5T2YoYm9keSkgewogICAgaWYgKEFycmF5LmlzQXJyYXkoYm9keSkpIHJldHVybiBib2R5OwogICAgaWYgKGJvZHkgJiYgQXJyYXkuaXNBcnJheShib2R5LnJlc3VsdHMpICYmIGJvZHkubmV4dCA9PT0gbnVsbCAmJgogICAgICAgIChib2R5LmNvdW50ID09PSB1bmRlZmluZWQgfHwgYm9keS5jb3VudCA9PT0gYm9keS5yZXN1bHRzLmxlbmd0aCkpIHJldHVybiBib2R5LnJlc3VsdHM7CiAgICB0aHJvdyBFcnJvcignTmV6bsOhbcO9IG5lYm8gc3Ryw6Fua292YW7DvSBmb3Jtw6F0IG9kcG92xJtkaS4gVGVybcOtbnkgbmVsemUgb3bEm8WZaXQuJyk7CiAgfQogIGZ1bmN0aW9uIGluc3RhbnQodmFsdWUpIHsKICAgIGNvbnN0IG1hdGNoPXR5cGVvZiB2YWx1ZT09PSdzdHJpbmcnJiYvXihcZHs0fS1cZHsyfS1cZHsyfSlUKD86WzAxXVxkfDJbMC0zXSk6WzAtNV1cZCg/OjpbMC01XVxkKD86XC5cZCspPyk/KD86WnxbKy1dKD86WzAxXVxkfDJbMC0zXSk6WzAtNV1cZCkkLy5leGVjKHZhbHVlKTsKICAgIGlmKCFtYXRjaCl0aHJvdyBFcnJvcignVWTDoWxvc3QgbmVtw6EgamVkbm96bmHEjW7DvSDEjWFzLicpOwogICAgY29uc3QgZGF5PURh",
      "dGUucGFyc2UobWF0Y2hbMV0rJ1QxMjowMDowMFonKTsKICAgIGlmKCFOdW1iZXIuaXNGaW5pdGUoZGF5KXx8bmV3IERhdGUoZGF5KS50b0lTT1N0cmluZygpLnNsaWNlKDAsMTApIT09bWF0Y2hbMV0pdGhyb3cgRXJyb3IoJ1Vkw6Fsb3N0IG9ic2FodWplIG5lcGxhdG7DqSBkYXR1bS4nKTsKICAgIGNvbnN0IG4gPSBEYXRlLnBhcnNlKHZhbHVlKTsKICAgIGlmICghTnVtYmVyLmlzRmluaXRlKG4pKSB0aHJvdyBFcnJvcignVWTDoWxvc3Qgb2JzYWh1amUgbmVwbGF0bsO9IMSNYXMuJyk7CiAgICByZXR1cm4gbjsKICB9CiAgZnVuY3Rpb24gbWVyZ2UoaXRlbXMpIHsKICAgIGNvbnN0IG91dCA9IFtdOwogICAgZm9yIChjb25zdCBbYSwgYl0gb2YgaXRlbXMuc29ydCgoeCwgeSkgPT4geFswXSAtIHlbMF0pKSB7CiAgICAgIGNvbnN0IGxhc3QgPSBvdXRbb3V0Lmxlbmd0aCAtIDFdOwogICAgICBpZiAobGFzdCAmJiBhIDw9IGxhc3RbMV0pIGxhc3RbMV0gPSBNYXRoLm1heChsYXN0WzFdLCBiKTsKICAgICAgZWxzZSBvdXQucHVzaChbYSwgYl0pOwogICAgfQogICAgcmV0dXJuIG91dDsKICB9CiAgY29uc3Qgbm9ybWFsaXplID0gdGV4dCA9PiBTdHJpbmcodGV4dCB8fCAnJykubm9ybWFsaXplKCdORkQnKS5yZXBsYWNlKC9bXHUwMzAwLVx1MDM2Zl0vZywgJycpLnRvTG93ZXJDYXNlKCkucmVwbGFjZSgvWyInXS9nLCAnJykudHJpbSgpOwogIGZ1bmN0aW9uIGlzVHNFdmVudChldmVudCl7CiAgICByZXR1cm4gZXZlbnQuaXNUcz09PXRydWV8fC8oXnxbXmEt",
      "ejAtOV0pcHJhY3VqZVxzK3Zccyt0cyg/PSR8W15hLXowLTldKS8udGVzdChub3JtYWxpemUoZXZlbnQudGl0bGUpKTsKICB9CiAgZnVuY3Rpb24gaXNCb3JvdmFueUV2ZW50KGV2ZW50KXsKICAgIHJldHVybiBldmVudC5pc0Jvcm92YW55PT09dHJ1ZXx8LyhefFteYS16MC05XSlwcmFjdWplXHMrdlxzK2Jvcm92YW5lY2goPz0kfFteYS16MC05XSkvLnRlc3Qobm9ybWFsaXplKGV2ZW50LnRpdGxlKSk7CiAgfQogIGZ1bmN0aW9uIGlzVW5hdmFpbGFibGVFdmVudChldmVudCxibG9ja2luZz17YmxvY2tUczp0cnVlLGJsb2NrQm9yb3Zhbnk6ZmFsc2V9KXsKICAgIHJldHVybiBpc0x1bmNoRXZlbnQoZXZlbnQpfHwoYmxvY2tpbmcuYmxvY2tUcyYmaXNUc0V2ZW50KGV2ZW50KSl8fChibG9ja2luZy5ibG9ja0Jvcm92YW55JiZpc0Jvcm92YW55RXZlbnQoZXZlbnQpKTsKICB9CiAgZnVuY3Rpb24gaXNMdW5jaEV2ZW50KGV2ZW50KXsKICAgIHJldHVybiBldmVudC5pc0x1bmNoPT09dHJ1ZXx8LyhefFteYS16MC05XSlvYmVkKD89JHxbXmEtejAtOV0pLy50ZXN0KG5vcm1hbGl6ZShldmVudC50aXRsZSkpOwogIH0KICBjb25zdCBtb250aE5hbWVzID0gWydsZWRlbicsICd1bm9yJywgJ2JyZXplbicsICdkdWJlbicsICdrdmV0ZW4nLCAnY2VydmVuJywgJ2NlcnZlbmVjJywgJ3NycGVuJywgJ3phcmknLCAncmlqZW4nLCAnbGlzdG9wYWQnLCAncHJvc2luZWMnXTsKICBjb25zdCBlbmdsaXNoTW9udGhzID0gWydqYW51YXJ5JywgJ2ZlYnJ1YXJ5JywgJ21hcmNo",
      "JywgJ2FwcmlsJywgJ21heScsICdqdW5lJywgJ2p1bHknLCAnYXVndXN0JywgJ3NlcHRlbWJlcicsICdvY3RvYmVyJywgJ25vdmVtYmVyJywgJ2RlY2VtYmVyJ107CiAgZnVuY3Rpb24gcGlja2VyUGVyaW9kKHBpY2tlcikgewogICAgY29uc3QgbmF2ID0gcGlja2VyLnF1ZXJ5U2VsZWN0b3IoJy5xLWRhdGVfX25hdmlnYXRpb24nKTsKICAgIGlmICghbmF2KSB0aHJvdyBFcnJvcignVsO9YsSbciBkYXRhIG5lbcOhIG92bMOhZMOhbsOtIG3Em3PDrWNlLicpOwogICAgY29uc3QgdGV4dHMgPSBbLi4ubmF2LnF1ZXJ5U2VsZWN0b3JBbGwoJ2J1dHRvbicpXS5tYXAoYiA9PiBub3JtYWxpemUoYi50ZXh0Q29udGVudCkpOwogICAgY29uc3QgbW9udGggPSB0ZXh0cy5tYXAodCA9PiBNYXRoLm1heChtb250aE5hbWVzLmluZGV4T2YodCksIGVuZ2xpc2hNb250aHMuaW5kZXhPZih0KSkpLmZpbmQobSA9PiBtID49IDApOwogICAgY29uc3QgeWVhcnMgPSB0ZXh0cy5maWx0ZXIodCA9PiAvXlxkezR9JC8udGVzdCh0KSk7CiAgICBpZiAobW9udGggPT09IHVuZGVmaW5lZCB8fCB5ZWFycy5sZW5ndGggIT09IDEpIHRocm93IEVycm9yKCdOZXJvenBvem5hbsO9IG3Em3PDrWMgbmVibyByb2sgdmUgdsO9YsSbcnUgZGF0YS4nKTsKICAgIHJldHVybiBOdW1iZXIoeWVhcnNbMF0pICogMTIgKyBtb250aDsKICB9CiAgYXN5bmMgZnVuY3Rpb24gd2FpdEZvcihyZWFkLCBtZXNzYWdlLCB0aW1lb3V0ID0gVElNRU9VVFMuY29udHJvbCkgewogICAgY29uc3QgdW50aWwgPSBE",
      "YXRlLm5vdygpICsgdGltZW91dDsKICAgIHdoaWxlIChEYXRlLm5vdygpIDwgdW50aWwpIHsKICAgICAgY29uc3QgdmFsdWUgPSByZWFkKCk7CiAgICAgIGlmICh2YWx1ZSkgcmV0dXJuIHZhbHVlOwogICAgICBhd2FpdCBuZXcgUHJvbWlzZShyZXNvbHZlID0+IHNldFRpbWVvdXQocmVzb2x2ZSwgMTAwKSk7CiAgICB9CiAgICB0aHJvdyBFcnJvcihtZXNzYWdlKTsKICB9CiAgYXN5bmMgZnVuY3Rpb24gY2hvb3NlUGlja2VyRGF0ZShwaWNrZXIsIGRhdGUpIHsKICAgIGNvbnN0IFt5ZWFyLCBtb250aCwgZGF5XSA9IGRhdGUuc3BsaXQoJy0nKS5tYXAoTnVtYmVyKSwgdGFyZ2V0ID0geWVhciAqIDEyICsgbW9udGggLSAxOwogICAgZm9yIChsZXQgc3RlcCA9IDA7IHN0ZXAgPCAxMjA7IHN0ZXArKykgewogICAgICBjb25zdCBjdXJyZW50ID0gcGlja2VyUGVyaW9kKHBpY2tlcik7CiAgICAgIGlmIChjdXJyZW50ID09PSB0YXJnZXQpIHsKICAgICAgICBjb25zdCBidXR0b25zID0gWy4uLnBpY2tlci5xdWVyeVNlbGVjdG9yQWxsKCcucS1kYXRlX19jYWxlbmRhci1pdGVtLS1pbiBidXR0b24nKV0uZmlsdGVyKGIgPT4gYi50ZXh0Q29udGVudC50cmltKCkgPT09IFN0cmluZyhkYXkpKTsKICAgICAgICBpZiAoYnV0dG9ucy5sZW5ndGggIT09IDEgfHwgYnV0dG9uc1swXS5kaXNhYmxlZCB8fCBidXR0b25zWzBdLmdldEF0dHJpYnV0ZSgnYXJpYS1kaXNhYmxlZCcpID09PSAndHJ1ZScpCiAgICAgICAgICB0aHJvdyBFcnJvcignUG/FvmFkb3ZhbsO9IGRlbiBu",
      "ZWx6ZSB2ZSB2w71ixJtydSBkYXRhIHp2b2xpdC4nKTsKICAgICAgICBidXR0b25zWzBdLmNsaWNrKCk7CiAgICAgICAgcmV0dXJuOwogICAgICB9CiAgICAgIGNvbnN0IG5leHQgPSBjdXJyZW50IDwgdGFyZ2V0OwogICAgICBjb25zdCBsYWJlbHMgPSBuZXh0ID8gWydwcmlzdGkgbWVzaWMnLCAnbmV4dCBtb250aCddIDogWydwcmVkY2hvemkgbWVzaWMnLCAncHJldmlvdXMgbW9udGgnXTsKICAgICAgY29uc3QgYXJyb3dzID0gWy4uLnBpY2tlci5xdWVyeVNlbGVjdG9yQWxsKCcucS1kYXRlX19uYXZpZ2F0aW9uIGJ1dHRvbicpXS5maWx0ZXIoYiA9PiBsYWJlbHMuaW5jbHVkZXMobm9ybWFsaXplKGIuZ2V0QXR0cmlidXRlKCdhcmlhLWxhYmVsJykpKSk7CiAgICAgIGlmIChhcnJvd3MubGVuZ3RoICE9PSAxIHx8IGFycm93c1swXS5kaXNhYmxlZCkgdGhyb3cgRXJyb3IoJ05lbHplIHDFmWVwbm91dCBtxJtzw61jIHZlIHbDvWLEm3J1IGRhdGEuJyk7CiAgICAgIGFycm93c1swXS5jbGljaygpOwogICAgICBhd2FpdCB3YWl0Rm9yKCgpID0+IHBpY2tlclBlcmlvZChwaWNrZXIpICE9PSBjdXJyZW50LCAnVsO9YsSbciBkYXRhIG5lcmVhZ3VqZSBuYSBwxZllcG51dMOtIG3Em3PDrWNlLicpOwogICAgICAvLyBOZWNoYXQgZG9ixJtobm91dCBhbmltYWNpLCBhYnkgxI3DrXNsYSBkbsWvIHBhdMWZaWxhIG5vdsOpbXUgbcSbc8OtY2kuCiAgICAgIGF3YWl0IG5ldyBQcm9taXNlKHJlc29sdmUgPT4gc2V0VGltZW91dChyZXNvbHZlLCAyNTApKTsKICAgIH0K",
      "ICAgIHRocm93IEVycm9yKCdUZXJtw61uIGplIHDFmcOtbGnFoSBkYWxla28gb2Qgb3RldsWZZW7DqWhvIGthbGVuZMOhxZllLicpOwogIH0KICBmdW5jdGlvbiB3b3JrUnVsZXMocmVzb3VyY2UpIHsKICAgIGNvbnN0IG5hbWU9U3RyaW5nKHJlc291cmNlLnRpdGxlfHxyZXNvdXJjZS5pZHx8J1RlcmFwZXV0Jyk7CiAgICBpZighQXJyYXkuaXNBcnJheShyZXNvdXJjZS5idXNpbmVzc0hvdXJzKSl0aHJvdyBFcnJvcihgJHtuYW1lfTogY2h5YsOtIHByYWNvdm7DrSByb3p2cmguYCk7CiAgICBjb25zdCBydWxlcz1bXTsKICAgIGZvcihjb25zdCBydWxlIG9mIHJlc291cmNlLmJ1c2luZXNzSG91cnMpewogICAgICBpZighcnVsZXx8IUFycmF5LmlzQXJyYXkocnVsZS5kYXlzT2ZXZWVrKSl0aHJvdyBFcnJvcihgJHtuYW1lfTogbmVvxI1la8OhdmFuw70gc2V6bmFtIHByYWNvdm7DrWNoIGRuxa8gKCR7SlNPTi5zdHJpbmdpZnkocnVsZT8uZGF5c09mV2Vlayk/PydjaHliw60nfSkuYCk7CiAgICAgIGlmKCFydWxlLmRheXNPZldlZWsubGVuZ3RoKWNvbnRpbnVlOwogICAgICBjb25zdCBkYXlzPXJ1bGUuZGF5c09mV2Vlay5tYXAoZD0+dHlwZW9mIGQ9PT0nc3RyaW5nJyYmL15bMC02XSQvLnRlc3QoZCk/TnVtYmVyKGQpOmQpOwogICAgICBpZihkYXlzLnNvbWUoZD0+IU51bWJlci5pc0ludGVnZXIoZCl8fGQ8MHx8ZD42KSl0aHJvdyBFcnJvcihgJHtuYW1lfTogbmVwbGF0bsOpIGRueSBwcmFjb3Zuw61obyByb3p2cmh1ICgke0pTT04uc3RyaW5naWZ5KHJ1",
      "bGUuZGF5c09mV2Vlaykuc2xpY2UoMCwxMDApfSkuYCk7CiAgICAgIHJ1bGVzLnB1c2goey4uLnJ1bGUsZGF5c09mV2VlazpkYXlzfSk7CiAgICB9CiAgICByZXR1cm4gcnVsZXM7CiAgfQogIGZ1bmN0aW9uIHZhbGlkYXRlUGF0aWVudFByZWZlcmVuY2VzKHByZWZzKXsKICAgIGlmKCFwcmVmc3x8IUFycmF5LmlzQXJyYXkocHJlZnMuZGF5cyl8fCFwcmVmcy5kYXlzLmxlbmd0aHx8cHJlZnMuZGF5cy5zb21lKGQ9PiFOdW1iZXIuaXNJbnRlZ2VyKGQpfHxkPDB8fGQ+NikpdGhyb3cgRXJyb3IoJ1YgbW/Fvm5vc3RlY2ggcGFjaWVudGEgdnliZXJ0ZSBhbGVzcG/FiCBqZWRlbiBwbGF0bsO9IGRlbi4nKTsKICAgIGZvcihjb25zdCB2YWx1ZSBvZiBbcHJlZnMuZnJvbSxwcmVmcy50b10paWYodHlwZW9mIHZhbHVlIT09J3N0cmluZyd8fHZhbHVlIT09JycmJiEvXihbMDFdXGR8MlswLTNdKTpbMC01XVxkJC8udGVzdCh2YWx1ZSkpdGhyb3cgRXJyb3IoJ05lcGxhdG7DvSDEjWFzIHYgbW/Fvm5vc3RlY2ggcGFjaWVudGEuJyk7CiAgICBpZihwcmVmcy5mcm9tJiZwcmVmcy50byYmcHJlZnMuZnJvbT49cHJlZnMudG8pdGhyb3cgRXJyb3IoJ8SMYXMgT2QgbXVzw60gYsO9dCBkxZnDrXZlIG5lxb4gRG8uJyk7CiAgICByZXR1cm57ZGF5czpbLi4ubmV3IFNldChwcmVmcy5kYXlzKV0sZnJvbTpwcmVmcy5mcm9tLHRvOnByZWZzLnRvfTsKICB9CiAgZnVuY3Rpb24gZXh0cmFPZmZpY2VQZXJpb2RzKHJlc291cmNlLCBldmVudHMsIGZyb20sIHRvLCBibG9ja2luZykg",
      "ewogICAgY29uc3QgcGVyaW9kcz1bXTsKICAgIGZvcihjb25zdCBlIG9mIGV2ZW50cyl7CiAgICAgIGlmKGUuZXh0ZW5kZWRQcm9wcz8uZXZlbnRfdHlwZSE9PSdFeHRyYU9mZmljZUhvdXJzJ3x8aXNVbmF2YWlsYWJsZUV2ZW50KGUsYmxvY2tpbmcpKWNvbnRpbnVlOwogICAgICBjb25zdCBpZHM9QXJyYXkuaXNBcnJheShlLnJlc291cmNlSWRzKT9lLnJlc291cmNlSWRzOltlLnJlc291cmNlSWR8fGUuZXh0ZW5kZWRQcm9wcz8udXNlcl9pZF07CiAgICAgIGlmKCFpZHMubGVuZ3RofHxpZHMuc29tZShpZD0+dHlwZW9mIGlkIT09J3N0cmluZyd8fCFpZCkpdGhyb3cgRXJyb3IoJ05lcHJhdmlkZWxub3UgcHJhY292bsOtIGRvYnUgbmVsemUgcMWZacWZYWRpdCB0ZXJhcGV1dG92aS4nKTsKICAgICAgaWYoIWlkcy5pbmNsdWRlcyhyZXNvdXJjZS5pZCkpY29udGludWU7CiAgICAgIGNvbnN0IHN0YXJ0PWluc3RhbnQoZS5zdGFydCksZW5kPWluc3RhbnQoZS5lbmQpOwogICAgICBpZihzdGFydD49ZW5kKXRocm93IEVycm9yKCdOZXByYXZpZGVsbsOhIHByYWNvdm7DrSBkb2JhIG3DoSBuZXBsYXRub3UgZMOpbGt1LicpOwogICAgICBjb25zdCBhPU1hdGgubWF4KGZyb20sc3RhcnQpLGI9TWF0aC5taW4odG8sZW5kKTsKICAgICAgaWYoYTxiKXBlcmlvZHMucHVzaChbYSxiXSk7CiAgICB9CiAgICByZXR1cm4gcGVyaW9kczsKICB9CiAgZnVuY3Rpb24gcGF0aWVudEFsbG93cyhzbG90LHByZWZzKXsKICAgIGlmKCFwcmVmcylyZXR1cm4gdHJ1ZTsKICAgIGNv",
      "bnN0IHN0YXJ0PXBhcnRzKHNsb3Quc3RhcnQpLGVuZD1wYXJ0cyhzbG90LmVuZCksZGF5PW5ldyBEYXRlKHN0YXJ0LmRhdGUrJ1QxMjowMDowMFonKS5nZXRVVENEYXkoKTsKICAgIGlmKCFwcmVmcy5kYXlzLmluY2x1ZGVzKGRheSl8fHBhcnRzKHNsb3QuZW5kLTEpLmRhdGUhPT1zdGFydC5kYXRlKXJldHVybiBmYWxzZTsKICAgIGNvbnN0IHNlY29uZHM9dGltZT0+e2NvbnN0IFtoLG0scz0wXT10aW1lLnNwbGl0KCc6JykubWFwKE51bWJlcik7cmV0dXJuIGgqMzYwMCttKjYwK3M7fTsKICAgIGNvbnN0IGVuZFNlY29uZHM9ZW5kLmRhdGU9PT1zdGFydC5kYXRlP3NlY29uZHMoZW5kLnRpbWUpOjg2NDAwOwogICAgcmV0dXJuIHNlY29uZHMoc3RhcnQudGltZSk+PShwcmVmcy5mcm9tP3NlY29uZHMocHJlZnMuZnJvbSk6MCkmJmVuZFNlY29uZHM8PShwcmVmcy50bz9zZWNvbmRzKHByZWZzLnRvKTo4NjQwMCk7CiAgfQogIGZ1bmN0aW9uIGZpbmRTbG90cyh7IHJlc291cmNlLCBldmVudHMsIGZyb20sIHRvLCBkdXJhdGlvbiwgbm93ID0gRGF0ZS5ub3coKSwgbGltaXQgPSAxNTAsIHBhdGllbnRQcmVmZXJlbmNlcz1udWxsLCBpbmNsdWRlT3ZlcnRpbWU9dHJ1ZSwgYmxvY2tpbmcgfSkgewogICAgaWYocGF0aWVudFByZWZlcmVuY2VzKXBhdGllbnRQcmVmZXJlbmNlcz12YWxpZGF0ZVBhdGllbnRQcmVmZXJlbmNlcyhwYXRpZW50UHJlZmVyZW5jZXMpOwogICAgaWYgKCFOdW1iZXIuaXNJbnRlZ2VyKGR1cmF0aW9uKSB8fCBkdXJhdGlvbiA8IDEgfHwgZHVy",
      "YXRpb24gPiA0ODApIHRocm93IEVycm9yKCdEw6lsa2EgbXVzw60gYsO9dCAx4oCTNDgwIG1pbnV0LicpOwogICAgaWYgKCEoZnJvbSA8IHRvKSB8fCB0byAtIGZyb20gPiAxODAgKiA4NjQwMDAwMCArIDM2MDAwMDApIHRocm93IEVycm9yKCdQb2Rwb3JvdmFuw6kgb2Jkb2LDrSBqZSBuZWp2w73FoWUgMTgwIGRuxa8uJyk7CiAgICBpZiAoIUFycmF5LmlzQXJyYXkocmVzb3VyY2UuYnVzaW5lc3NIb3VycykpIHRocm93IEVycm9yKCdDaHliw60gcHJhY292bsOtIHJvenZyaCB0ZXJhcGV1dGEuJyk7CiAgICBjb25zdCBydWxlcyA9IHdvcmtSdWxlcyhyZXNvdXJjZSk7CiAgICBmb3IgKGNvbnN0IHIgb2YgcnVsZXMpIHsKICAgICAgaWYgKCFyIHx8IE9iamVjdC5rZXlzKHIpLnNvbWUoayA9PiAhWydkYXlzT2ZXZWVrJywgJ3N0YXJ0VGltZScsICdlbmRUaW1lJywgJ3Jlc291cmNlSWQnXS5pbmNsdWRlcyhrKSkpCiAgICAgICAgdGhyb3cgRXJyb3IoJ1ByYWNvdm7DrSByb3p2cmggb2JzYWh1amUgbmVvdsSbxZllbsOhIG9tZXplbsOtLicpOwogICAgICBpZiAoIUFycmF5LmlzQXJyYXkoci5kYXlzT2ZXZWVrKSB8fCAhci5kYXlzT2ZXZWVrLmxlbmd0aCB8fCByLmRheXNPZldlZWsuc29tZShkID0+ICFOdW1iZXIuaXNJbnRlZ2VyKGQpIHx8IGQgPCAwIHx8IGQgPiA2KSkKICAgICAgICB0aHJvdyBFcnJvcignTmVwbGF0bsOpIGRueSBwcmFjb3Zuw61obyByb3p2cmh1LicpOwogICAgICBpZiAoIVtyLnN0YXJ0VGltZSwgci5lbmRUaW1lXS5ldmVyeSh0ID0+",
      "IHR5cGVvZiB0ID09PSAnc3RyaW5nJyAmJiAvXihbMDFdXGR8MlswLTNdKTpbMC01XVxkOlswLTVdXGQkLy50ZXN0KHQpKSkKICAgICAgICB0aHJvdyBFcnJvcignTmVwb2Rwb3JvdmFuw70gxI1hcyBwcmFjb3Zuw61obyByb3p2cmh1LicpOwogICAgICBpZiAoci5yZXNvdXJjZUlkICYmIHIucmVzb3VyY2VJZCAhPT0gcmVzb3VyY2UuaWQpIHRocm93IEVycm9yKCdSb3p2cmggbmVvZHBvdsOtZMOhIHRlcmFwZXV0b3ZpLicpOwogICAgICBpZiAoci5zdGFydFRpbWUgPj0gci5lbmRUaW1lKSB0aHJvdyBFcnJvcignTm/EjW7DrSBuZWJvIG51bG92w6Egc23Em25hIHphdMOtbSBuZW7DrSBwb2Rwb3JvdsOhbmEuJyk7CiAgICB9CiAgICBjb25zdCB3b3JrID0gaW5jbHVkZU92ZXJ0aW1lP2V4dHJhT2ZmaWNlUGVyaW9kcyhyZXNvdXJjZSxldmVudHMsZnJvbSx0byxibG9ja2luZyk6W107CiAgICBjb25zdCBidXN5ID0gW107CiAgICBmb3IgKGNvbnN0IGUgb2YgZXZlbnRzKSB7CiAgICAgIGNvbnN0IGlkcyA9IEFycmF5LmlzQXJyYXkoZS5yZXNvdXJjZUlkcykgPyBlLnJlc291cmNlSWRzIDogW2UucmVzb3VyY2VJZCB8fCBlLmV4dGVuZGVkUHJvcHM/LnVzZXJfaWRdOwogICAgICBpZiAoIWlkcy5sZW5ndGggfHwgaWRzLnNvbWUoaWQgPT4gdHlwZW9mIGlkICE9PSAnc3RyaW5nJyB8fCAhaWQpKSB0aHJvdyBFcnJvcignTsSba3RlcsOpIHVkw6Fsb3N0aSBuZWx6ZSBwxZlpxZlhZGl0IHRlcmFwZXV0b3ZpLicpOwogICAgICBpZiAoIWlkcy5pbmNsdWRlcyhy",
      "ZXNvdXJjZS5pZCkpIGNvbnRpbnVlOwogICAgICBpZiAoZS5leHRlbmRlZFByb3BzPy5ldmVudF90eXBlID09PSAnRXh0cmFPZmZpY2VIb3VycycmJiFpc1VuYXZhaWxhYmxlRXZlbnQoZSxibG9ja2luZykpIGNvbnRpbnVlOwogICAgICBpZiAoZS5kaXNwbGF5ID09PSAnaW52ZXJzZS1iYWNrZ3JvdW5kJyB8fCBlLnJlY3VycmVuY2Vfc2V0dGluZ3MgJiYgKCFlLnN0YXJ0IHx8ICFlLmVuZCkpCiAgICAgICAgdGhyb3cgRXJyb3IoJ1Vkw6Fsb3N0IG9ic2FodWplIG5lcG9kcG9yb3ZhbsOpIHByYXZpZGxvIGRvc3R1cG5vc3RpLicpOwogICAgICBjb25zdCBhID0gaW5zdGFudChlLnN0YXJ0KSwgYiA9IGluc3RhbnQoZS5lbmQpOwogICAgICBpZiAoYSA+PSBiKSB0aHJvdyBFcnJvcignVWTDoWxvc3QgbcOhIG5lcGxhdG5vdSBkw6lsa3UuJyk7CiAgICAgIGJ1c3kucHVzaChbYSwgYl0pOyAvLyBLYcW+ZMO9IHrDoXpuYW0gYmxva3VqZSDEjWFzLCBiZXogb2hsZWR1IG5hIHR5cCwgYmFydnUgxI1pIGthcGFjaXR1LgogICAgfQogICAgY29uc3QgYmxvY2tlZCA9IG1lcmdlKGJ1c3kpOwogICAgZm9yIChsZXQgZGF0ZSA9IHBhcnRzKGZyb20pLmRhdGU7IGxvY2FsTXMoZGF0ZSwgJzAwOjAwOjAwJykgPCB0bzsgZGF0ZSA9IG5leHREYXkoZGF0ZSkpIHsKICAgICAgY29uc3QgZG93ID0gbmV3IERhdGUoYCR7ZGF0ZX1UMTI6MDA6MDBaYCkuZ2V0VVRDRGF5KCk7CiAgICAgIGZvciAoY29uc3QgciBvZiBydWxlcy5maWx0ZXIociA9PiByLmRheXNPZldlZWsuaW5j",
      "bHVkZXMoZG93KSkpIHsKICAgICAgICBjb25zdCBhID0gTWF0aC5tYXgoZnJvbSwgbG9jYWxNcyhkYXRlLCByLnN0YXJ0VGltZSkpOwogICAgICAgIGNvbnN0IGIgPSBNYXRoLm1pbih0bywgbG9jYWxNcyhkYXRlLCByLmVuZFRpbWUpKTsKICAgICAgICBpZiAoYSA8IGIpIHdvcmsucHVzaChbYSwgYl0pOwogICAgICB9CiAgICB9CiAgICBjb25zdCBvdXRwdXQgPSBbXTsKICAgIGxldCBtb3JlID0gZmFsc2UsYmxvY2tlZEluZGV4PTA7CiAgICBmb3IgKGNvbnN0IFthLCBiXSBvZiBtZXJnZSh3b3JrKSkgewogICAgICBmb3IgKGxldCBzdGFydCA9IE1hdGguY2VpbChNYXRoLm1heChhLCBub3cpIC8gKDE1ICogTUlOKSkgKiAxNSAqIE1JTjsgc3RhcnQgKyBkdXJhdGlvbiAqIE1JTiA8PSBiOyBzdGFydCArPSAxNSAqIE1JTikgewogICAgICAgIGNvbnN0IGVuZCA9IHN0YXJ0ICsgZHVyYXRpb24gKiBNSU47CiAgICAgICAgd2hpbGUoYmxvY2tlZEluZGV4PGJsb2NrZWQubGVuZ3RoJiZibG9ja2VkW2Jsb2NrZWRJbmRleF1bMV08PXN0YXJ0KWJsb2NrZWRJbmRleCsrOwogICAgICAgIGNvbnN0IGNvbGxpc2lvbj1ibG9ja2VkSW5kZXg8YmxvY2tlZC5sZW5ndGgmJmJsb2NrZWRbYmxvY2tlZEluZGV4XVswXTxlbmQ7CiAgICAgICAgaWYgKCFjb2xsaXNpb24mJnBhdGllbnRBbGxvd3Moe3N0YXJ0LGVuZH0scGF0aWVudFByZWZlcmVuY2VzKSkgewogICAgICAgICAgaWYgKG91dHB1dC5sZW5ndGggPT09IGxpbWl0KSB7IG1vcmUgPSB0cnVlOyBicmVhazsgfQog",
      "ICAgICAgICAgb3V0cHV0LnB1c2goeyBzdGFydCwgZW5kIH0pOwogICAgICAgIH0KICAgICAgfQogICAgICBpZiAobW9yZSkgYnJlYWs7CiAgICB9CiAgICByZXR1cm4geyBzbG90czogb3V0cHV0LCBtb3JlIH07CiAgfQogIGZ1bmN0aW9uIGZpbmRBbGxTbG90cyh7IHJlc291cmNlcywgZXZlbnRzLCBmcm9tLCB0bywgZHVyYXRpb24sIG5vdyA9IERhdGUubm93KCksIGxpbWl0ID0gMTAwMDAsIHBhdGllbnRQcmVmZXJlbmNlcz1udWxsLCBpbmNsdWRlT3ZlcnRpbWU9dHJ1ZSwgYmxvY2tpbmcgfSkgewogICAgY29uc3Qgc2xvdHMgPSBbXSwgaWRzID0gbmV3IFNldCgpOwogICAgY29uc3QgYnlSZXNvdXJjZT1uZXcgTWFwKHJlc291cmNlcy5tYXAocj0+W3I/LmlkLFtdXSkpOwogICAgaWYocmVzb3VyY2VzLmxlbmd0aClmb3IoY29uc3QgZXZlbnQgb2YgZXZlbnRzKXsKICAgICAgY29uc3QgZXZlbnRJZHM9QXJyYXkuaXNBcnJheShldmVudC5yZXNvdXJjZUlkcyk/ZXZlbnQucmVzb3VyY2VJZHM6W2V2ZW50LnJlc291cmNlSWR8fGV2ZW50LmV4dGVuZGVkUHJvcHM/LnVzZXJfaWRdOwogICAgICBpZighZXZlbnRJZHMubGVuZ3RofHxldmVudElkcy5zb21lKGlkPT50eXBlb2YgaWQhPT0nc3RyaW5nJ3x8IWlkKSl0aHJvdyBFcnJvcignTsSba3RlcsOpIHVkw6Fsb3N0aSBuZWx6ZSBwxZlpxZlhZGl0IHRlcmFwZXV0b3ZpLicpOwogICAgICBmb3IoY29uc3QgaWQgb2YgbmV3IFNldChldmVudElkcykpYnlSZXNvdXJjZS5nZXQoaWQpPy5wdXNoKGV2ZW50KTsK",
      "ICAgIH0KICAgIGxldCBtb3JlID0gZmFsc2U7CiAgICBmb3IgKGNvbnN0IHJlc291cmNlIG9mIHJlc291cmNlcykgewogICAgICBpZiAoIXJlc291cmNlIHx8IHR5cGVvZiByZXNvdXJjZS5pZCAhPT0gJ3N0cmluZycgfHwgIXJlc291cmNlLmlkIHx8IGlkcy5oYXMocmVzb3VyY2UuaWQpKSB0aHJvdyBFcnJvcignTmVwbGF0bsO9IHNlem5hbSB0ZXJhcGV1dMWvLicpOwogICAgICBpZHMuYWRkKHJlc291cmNlLmlkKTsKICAgICAgbGV0IHJlc3VsdDsKICAgICAgdHJ5IHsgcmVzdWx0ID0gZmluZFNsb3RzKHsgcmVzb3VyY2UsIGV2ZW50czpieVJlc291cmNlLmdldChyZXNvdXJjZS5pZCksIGZyb20sIHRvLCBkdXJhdGlvbiwgbm93LCBsaW1pdCwgcGF0aWVudFByZWZlcmVuY2VzLCBpbmNsdWRlT3ZlcnRpbWUsIGJsb2NraW5nIH0pOyB9CiAgICAgIGNhdGNoIChlKSB7IHRocm93IEVycm9yKGAke3Jlc291cmNlLnRpdGxlIHx8ICdUZXJhcGV1dCd9OiAke2UubWVzc2FnZX1gKTsgfQogICAgICBtb3JlIHx8PSByZXN1bHQubW9yZTsKICAgICAgc2xvdHMucHVzaCguLi5yZXN1bHQuc2xvdHMubWFwKHNsb3QgPT4gKHsgLi4uc2xvdCwgcmVzb3VyY2VJZDogcmVzb3VyY2UuaWQsIHRpdGxlOiBTdHJpbmcocmVzb3VyY2UudGl0bGUgfHwgJ1RlcmFwZXV0JykgfSkpKTsKICAgIH0KICAgIHNsb3RzLnNvcnQoKGEsIGIpID0+IGEuc3RhcnQgLSBiLnN0YXJ0IHx8IGEudGl0bGUubG9jYWxlQ29tcGFyZShiLnRpdGxlLCAnY3MnKSB8fCBhLnJlc291cmNlSWQubG9j",
      "YWxlQ29tcGFyZShiLnJlc291cmNlSWQpKTsKICAgIHJldHVybiB7IHNsb3RzOiBzbG90cy5zbGljZSgwLCBsaW1pdCksIG1vcmU6IG1vcmUgfHwgc2xvdHMubGVuZ3RoID4gbGltaXQgfTsKICB9CiAgY29uc3QgUExVU19USU1FX0NTUyA9ICIvKiBGeXppb246IGNhc3kgcG9kIHVkYWxvc3RtaSBhIG5lcHJ1aGxlZG55bSB2b2xuZW0uXG4gICBaa3VzZWJuaSB2YXJpYW50YSBwcm8gb3N1IDAwOjAwLTI0OjAwIHBvIDE1IG1pbnV0YWNoLlxuICAgUHJpZGF0IGRvIGV4aXN0dWppY2lobyBzdHlsdSBvbWV6ZW5laG8gbmEgd2ViIEZ5emlvbnUuICovXG4uZmM6aGFzKC5mYy10aW1lZ3JpZC1zbG90cyB0cjpmaXJzdC1jaGlsZCBbZGF0YS10aW1lPVwiMDA6MDA6MDBcIl0pOmhhcyguZmMtdGltZWdyaWQtc2xvdHMgdHI6bGFzdC1jaGlsZCBbZGF0YS10aW1lPVwiMjM6NDU6MDBcIl0pOmhhcyguZmMtdGltZWdyaWQtc2xvdHMgdHI6bnRoLWNoaWxkKDk2KTpsYXN0LWNoaWxkKSAuZmMtdGltZWdyaWQtY29sOm5vdCguZmMtdGltZWdyaWQtYXhpcykgLmZjLXRpbWVncmlkLWNvbC1mcmFtZTo6YmVmb3JlIHtcbiAgY29udGVudDogXCJcIjtcbiAgcG9zaXRpb246IGFic29sdXRlO1xuICBpbnNldDogMDtcbiAgei1pbmRleDogMDtcbiAgcG9pbnRlci1ldmVudHM6IG5vbmU7XG4gIGJhY2tncm91bmQtaW1hZ2U6IHVybChcImRhdGE6aW1hZ2Uvc3ZnK3htbCwlM0NzdmclMjB4bWxucyUzRCUyMmh0dHAlM0ElMkYlMkZ3d3cudzMub3JnJTJGMjAwMCUyRnN2ZyUyMiUy",
      "MHdpZHRoJTNEJTIyMjQwJTIyJTIwaGVpZ2h0JTNEJTIyMjc2NSUyMiUyMHZpZXdCb3glM0QlMjIwJTIwMCUyMDI0MCUyMDI3NjUlMjIlMjBwcmVzZXJ2ZUFzcGVjdFJhdGlvJTNEJTIybm9uZSUyMiUzRSUzQ2clMjBmb250LWZhbWlseSUzRCUyMkFyaWFsJTJDc2Fucy1zZXJpZiUyMiUyMGZvbnQtc2l6ZSUzRCUyMjEwJTIyJTIwZmlsbCUzRCUyMiUyMzc3Nzc3NyUyMiUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIxMiUyMiUzRTAwJTNBMDAlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjQwLjgwMiUyMiUzRTAwJTNBMTUlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjY5LjYwNCUyMiUzRTAwJTNBMzAlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjk4LjQwNiUyMiUzRTAwJTNBNDUlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjEyNy4yMDglMjIlM0UwMSUzQTAwJTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIxNTYuMDElMjIlM0UwMSUzQTE1JTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIxODQuODEyJTIyJTNFMDElM0EzMCUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMjEzLjYxNSUyMiUzRTAxJTNBNDUlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjI0Mi40MTclMjIlM0UwMiUzQTAwJTND",
      "JTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIyNzEuMjE5JTIyJTNFMDIlM0ExNSUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMzAwLjAyMSUyMiUzRTAyJTNBMzAlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjMyOC44MjMlMjIlM0UwMiUzQTQ1JTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIzNTcuNjI1JTIyJTNFMDMlM0EwMCUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMzg2LjQyNyUyMiUzRTAzJTNBMTUlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjQxNS4yMjklMjIlM0UwMyUzQTMwJTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjI0NDQuMDMxJTIyJTNFMDMlM0E0NSUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyNDcyLjgzMyUyMiUzRTA0JTNBMDAlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjUwMS42MzUlMjIlM0UwNCUzQTE1JTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjI1MzAuNDM3JTIyJTNFMDQlM0EzMCUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyNTU5LjI0JTIyJTNFMDQlM0E0NSUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyNTg4LjA0MiUyMiUzRTA1JTNBMDAlM0Ml",
      "MkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjYxNi44NDQlMjIlM0UwNSUzQTE1JTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjI2NDUuNjQ2JTIyJTNFMDUlM0EzMCUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyNjc0LjQ0OCUyMiUzRTA1JTNBNDUlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjcwMy4yNSUyMiUzRTA2JTNBMDAlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjczMi4wNTIlMjIlM0UwNiUzQTE1JTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjI3NjAuODU0JTIyJTNFMDYlM0EzMCUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyNzg5LjY1NiUyMiUzRTA2JTNBNDUlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjgxOC40NTglMjIlM0UwNyUzQTAwJTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjI4NDcuMjYlMjIlM0UwNyUzQTE1JTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjI4NzYuMDYyJTIyJTNFMDclM0EzMCUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyOTA0Ljg2NSUyMiUzRTA3JTNBNDUlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjkzMy42NjclMjIlM0UwOCUzQTAwJTNDJTJG",
      "dGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjI5NjIuNDY5JTIyJTNFMDglM0ExNSUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyOTkxLjI3MSUyMiUzRTA4JTNBMzAlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjEwMjAuMDczJTIyJTNFMDglM0E0NSUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMTA0OC44NzUlMjIlM0UwOSUzQTAwJTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIxMDc3LjY3NyUyMiUzRTA5JTNBMTUlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjExMDYuNDc5JTIyJTNFMDklM0EzMCUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMTEzNS4yODElMjIlM0UwOSUzQTQ1JTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIxMTY0LjA4MyUyMiUzRTEwJTNBMDAlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjExOTIuODg1JTIyJTNFMTAlM0ExNSUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMTIyMS42ODclMjIlM0UxMCUzQTMwJTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIxMjUwLjQ5JTIyJTNFMTAlM0E0NSUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMTI3OS4yOTIlMjIlM0UxMSUz",
      "QTAwJTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIxMzA4LjA5NCUyMiUzRTExJTNBMTUlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjEzMzYuODk2JTIyJTNFMTElM0EzMCUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMTM2NS42OTglMjIlM0UxMSUzQTQ1JTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIxMzk0LjUlMjIlM0UxMiUzQTAwJTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIxNDIzLjMwMiUyMiUzRTEyJTNBMTUlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjE0NTIuMTA0JTIyJTNFMTIlM0EzMCUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMTQ4MC45MDYlMjIlM0UxMiUzQTQ1JTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIxNTA5LjcwOCUyMiUzRTEzJTNBMDAlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjE1MzguNTElMjIlM0UxMyUzQTE1JTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIxNTY3LjMxMiUyMiUzRTEzJTNBMzAlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjE1OTYuMTE1JTIyJTNFMTMlM0E0NSUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMTYyNC45MTcl",
      "MjIlM0UxNCUzQTAwJTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIxNjUzLjcxOSUyMiUzRTE0JTNBMTUlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjE2ODIuNTIxJTIyJTNFMTQlM0EzMCUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMTcxMS4zMjMlMjIlM0UxNCUzQTQ1JTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIxNzQwLjEyNSUyMiUzRTE1JTNBMDAlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjE3NjguOTI3JTIyJTNFMTUlM0ExNSUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMTc5Ny43MjklMjIlM0UxNSUzQTMwJTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIxODI2LjUzMSUyMiUzRTE1JTNBNDUlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjE4NTUuMzMzJTIyJTNFMTYlM0EwMCUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMTg4NC4xMzUlMjIlM0UxNiUzQTE1JTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIxOTEyLjkzNyUyMiUzRTE2JTNBMzAlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjE5NDEuNzQlMjIlM0UxNiUzQTQ1JTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0Ql",
      "MjIxOTcwLjU0MiUyMiUzRTE3JTNBMDAlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjE5OTkuMzQ0JTIyJTNFMTclM0ExNSUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMjAyOC4xNDYlMjIlM0UxNyUzQTMwJTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIyMDU2Ljk0OCUyMiUzRTE3JTNBNDUlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjIwODUuNzUlMjIlM0UxOCUzQTAwJTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIyMTE0LjU1MiUyMiUzRTE4JTNBMTUlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjIxNDMuMzU0JTIyJTNFMTglM0EzMCUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMjE3Mi4xNTYlMjIlM0UxOCUzQTQ1JTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIyMjAwLjk1OCUyMiUzRTE5JTNBMDAlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjIyMjkuNzYlMjIlM0UxOSUzQTE1JTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIyMjU4LjU2MiUyMiUzRTE5JTNBMzAlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjIyODcuMzY1JTIyJTNFMTklM0E0NSUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYl",
      "MjIlMjB5JTNEJTIyMjMxNi4xNjclMjIlM0UyMCUzQTAwJTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIyMzQ0Ljk2OSUyMiUzRTIwJTNBMTUlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjIzNzMuNzcxJTIyJTNFMjAlM0EzMCUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMjQwMi41NzMlMjIlM0UyMCUzQTQ1JTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIyNDMxLjM3NSUyMiUzRTIxJTNBMDAlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjI0NjAuMTc3JTIyJTNFMjElM0ExNSUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMjQ4OC45NzklMjIlM0UyMSUzQTMwJTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIyNTE3Ljc4MSUyMiUzRTIxJTNBNDUlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjI1NDYuNTgzJTIyJTNFMjIlM0EwMCUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMjU3NS4zODUlMjIlM0UyMiUzQTE1JTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIyNjA0LjE4NyUyMiUzRTIyJTNBMzAlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjI2MzIuOTklMjIlM0UyMiUzQTQ1JTNDJTJGdGV4dCUzRSUzQ3RleHQl",
      "MjB4JTNEJTIyNiUyMiUyMHklM0QlMjIyNjYxLjc5MiUyMiUzRTIzJTNBMDAlM0MlMkZ0ZXh0JTNFJTNDdGV4dCUyMHglM0QlMjI2JTIyJTIweSUzRCUyMjI2OTAuNTk0JTIyJTNFMjMlM0ExNSUzQyUyRnRleHQlM0UlM0N0ZXh0JTIweCUzRCUyMjYlMjIlMjB5JTNEJTIyMjcxOS4zOTYlMjIlM0UyMyUzQTMwJTNDJTJGdGV4dCUzRSUzQ3RleHQlMjB4JTNEJTIyNiUyMiUyMHklM0QlMjIyNzQ4LjE5OCUyMiUzRTIzJTNBNDUlM0MlMkZ0ZXh0JTNFJTNDJTJGZyUzRSUzQyUyRnN2ZyUzRVwiKTtcbiAgYmFja2dyb3VuZC1yZXBlYXQ6IG5vLXJlcGVhdDtcbiBiYWNrZ3JvdW5kLXNpemU6IDI0MHB4IDEwMCU7XG5iYWNrZ3JvdW5kLXBvc2l0aW9uOiBsZWZ0IHRvcDtcbn0iOwogIGNvbnN0IFBMVVNfVkVSU0lPTiA9ICcxLjguMjYnOwogIGNvbnN0IFBMVVNfS0VZID0gJ2Z5emlvbi1wbHVzLXByZWZlcmVuY2VzLXYxJzsKICBjb25zdCBQTFVTX0RFRkFVTFRTID0gT2JqZWN0LmZyZWV6ZSh7cmFuZ2VFeHBhbmRlZDp0cnVlLG5lYXJlc3RWaXNpdDp0cnVlLHZvdWNoZXJDb3VudGVyOnRydWUsdGhlcmFwaXN0QXV0b0hpZGU6dHJ1ZSxjYWxlbmRhcldlZWtMYWJlbDp0cnVlLGluY2x1ZGVPdmVydGltZTp0cnVlLGJsb2NrVHM6dHJ1ZSxibG9ja0Jvcm92YW55OmZhbHNlLGZpcnN0V2l0aGluNDA6ZmFsc2Usc2VyaWVzTW9kdWxlOmZhbHNlLHNlcmllc0NvdW50OjUsc2VyaWVzU2luZ2xlOnRydWUsdGhlcmFwaXN0c01vZHVsZTp0cnVlLGJvb2tpbmdNb2R1bGU6dHJ1",
      "ZSxoaWRlTmF0aXZlVmlzaXRCdXR0b246ZmFsc2Usc2hvd1ByZXBhcmF0aW9uTWVzc2FnZXM6dHJ1ZSxjb250cmFzdDp0cnVlLGhpZGVQb3B1cDp0cnVlLHRpbWVMYWJlbHM6dHJ1ZSxoaWRlVmlzaXRTdGF0dXM6dHJ1ZSxpbnN1cmFuY2VDb2Rlczp0cnVlLGhhdGNoOnRydWUsY2FzaEhpZ2hsaWdodDp0cnVlLAogICAgb2ZmQ29sb3I6JyNiZmMzY2EnLGhhdGNoQ29sb3I6JyNiOWRkZjUnLGNhc2hDb2xvcjonI2ZmZTBhMycsZHVyYXRpb246MzAsZGF5czo5MCxwb3NpdGlvbjpudWxsfSk7CiAgZnVuY3Rpb24gdmFsaWRhdGVQcmVmZXJlbmNlcyhpbnB1dCkgewogICAgaWYgKCFpbnB1dCB8fCB0eXBlb2YgaW5wdXQgIT09ICdvYmplY3QnIHx8IEFycmF5LmlzQXJyYXkoaW5wdXQpKSB0aHJvdyBFcnJvcignTmVwbGF0bsOpIG5hc3RhdmVuw60uJyk7CiAgICAvLyBTdGFyxaHDrSBleHBvcnR5IG1vaG91IG9ic2Fob3ZhdCByb3plc3R1cDsgbm92xJsgdsO9cG/EjWV0IG5lb21lenVqZS4KICAgIGNvbnN0IHtzZXJpZXNTcGFjaW5nOmxlZ2FjeVNwYWNpbmcsbmF0aXZlVGhlcmFwaXN0UGlja2VyOmxlZ2FjeU5hdGl2ZVBpY2tlciwuLi5jdXJyZW50fT1pbnB1dDsKICAgIGlmIChPYmplY3Qua2V5cyhjdXJyZW50KS5zb21lKGsgPT4gIU9iamVjdC5oYXNPd24oUExVU19ERUZBVUxUUyxrKSkpIHRocm93IEVycm9yKCdTb3Vib3Igb2JzYWh1amUgbmV6bsOhbcOpIG5hc3RhdmVuw60uJyk7CiAgICBjb25zdCBvdXQgPSB7Li4uUExVU19ERUZBVUxUUywuLi5jdXJy",
      "ZW50fTsKICAgIGZvciAoY29uc3QgayBvZiBbJ3JhbmdlRXhwYW5kZWQnLCduZWFyZXN0VmlzaXQnLCd2b3VjaGVyQ291bnRlcicsJ3RoZXJhcGlzdEF1dG9IaWRlJywnY2FsZW5kYXJXZWVrTGFiZWwnLCdpbmNsdWRlT3ZlcnRpbWUnLCdibG9ja1RzJywnYmxvY2tCb3JvdmFueScsJ2ZpcnN0V2l0aGluNDAnLCdzZXJpZXNNb2R1bGUnLCdzZXJpZXNTaW5nbGUnLCd0aGVyYXBpc3RzTW9kdWxlJywnYm9va2luZ01vZHVsZScsJ2hpZGVOYXRpdmVWaXNpdEJ1dHRvbicsJ3Nob3dQcmVwYXJhdGlvbk1lc3NhZ2VzJywnY29udHJhc3QnLCdoaWRlUG9wdXAnLCd0aW1lTGFiZWxzJywnaGlkZVZpc2l0U3RhdHVzJywnaW5zdXJhbmNlQ29kZXMnLCdoYXRjaCcsJ2Nhc2hIaWdobGlnaHQnXSkgaWYgKHR5cGVvZiBvdXRba10gIT09ICdib29sZWFuJykgdGhyb3cgRXJyb3IoJ05lcGxhdG7DvSBwxZllcMOtbmHEjSBuYXN0YXZlbsOtLicpOwogICAgaWYoIU51bWJlci5pc0ludGVnZXIob3V0LnNlcmllc0NvdW50KXx8b3V0LnNlcmllc0NvdW50PDF8fG91dC5zZXJpZXNDb3VudD4zMCl0aHJvdyBFcnJvcignUG/EjWV0IHRlcm3DrW7FryBtdXPDrSBiw710IDHigJMzMC4nKTsKICAgIGZvciAoY29uc3QgayBvZiBbJ29mZkNvbG9yJywnaGF0Y2hDb2xvcicsJ2Nhc2hDb2xvciddKSBpZiAoIS9eI1swLTlhLWZdezZ9JC9pLnRlc3Qob3V0W2tdKSkgdGhyb3cgRXJyb3IoJ05lcGxhdG7DoSBiYXJ2YS4nKTsKICAgIGlmICghWzE1LDMwLDQ1LDYwXS5pbmNsdWRlcyhvdXQu",
      "ZHVyYXRpb24pIHx8ICFOdW1iZXIuaXNJbnRlZ2VyKG91dC5kYXlzKSB8fCBvdXQuZGF5czwxIHx8IG91dC5kYXlzPjE4MCkgdGhyb3cgRXJyb3IoJ05lcGxhdG7DoSBkw6lsa2EgbmVibyByb3pzYWggaGxlZMOhbsOtLicpOwogICAgaWYgKG91dC5wb3NpdGlvbiAhPT0gbnVsbCAmJiAodHlwZW9mIG91dC5wb3NpdGlvbiAhPT0gJ29iamVjdCcgfHwgQXJyYXkuaXNBcnJheShvdXQucG9zaXRpb24pIHx8CiAgICAgIE9iamVjdC5rZXlzKG91dC5wb3NpdGlvbikuc29ydCgpLmpvaW4oJywnKSAhPT0gJ3gseScgfHwgIVtvdXQucG9zaXRpb24ueCxvdXQucG9zaXRpb24ueV0uZXZlcnkodj0+TnVtYmVyLmlzRmluaXRlKHYpJiZ2Pj0wJiZ2PD0xMDAwMDApKSkgdGhyb3cgRXJyb3IoJ05lcGxhdG7DoSBwb2xvaGEgcGFuZWx1LicpOwogICAgcmV0dXJuIG91dDsKICB9CiAgZnVuY3Rpb24gdmFsaWRhdGVCdW5kbGUoYm9keSkgewogICAgaWYgKCFib2R5IHx8IGJvZHkuYXBwICE9PSAnRnl6aW9uKycgfHwgYm9keS5zY2hlbWEgIT09IDEpIHRocm93IEVycm9yKCdWeWJlcnRlIGV4cG9ydCBuYXN0YXZlbsOtIEZ5emlvbisuJyk7CiAgICBpZiAoIUFycmF5LmlzQXJyYXkoYm9keS5oaWRkZW5UaGVyYXBpc3RJZHMpIHx8IGJvZHkuaGlkZGVuVGhlcmFwaXN0SWRzLmxlbmd0aD4xMDAwIHx8CiAgICAgIGJvZHkuaGlkZGVuVGhlcmFwaXN0SWRzLnNvbWUoaWQ9PnR5cGVvZiBpZCE9PSdzdHJpbmcnfHwhaWR8fGlkLmxlbmd0aD4yMDApKSB0aHJvdyBFcnJvcignTmVw",
      "bGF0bsO9IHNlem5hbSB0ZXJhcGV1dMWvLicpOwogICAgcmV0dXJuIHtzZXR0aW5nczp2YWxpZGF0ZVByZWZlcmVuY2VzKGJvZHkuc2V0dGluZ3MpLCBoaWRkZW5UaGVyYXBpc3RJZHM6Wy4uLm5ldyBTZXQoYm9keS5oaWRkZW5UaGVyYXBpc3RJZHMpXX07CiAgfQogIC8vIFJlYWQgYXNzaWduZWQgdGFncyBvbmx5OyBldmVudCB0aXRsZXMgYW5kIG5vdGVzIG11c3QgbmV2ZXIgdHJpZ2dlciBoaWdobGlnaHRpbmcuCiAgZnVuY3Rpb24gaGFzQ2FzaFRhZyhldmVudCkgewogICAgY29uc3QgY2FzaCA9IHRhZyA9PiB0eXBlb2YgdGFnPy5uYW1lID09PSAnc3RyaW5nJyAmJiB0YWcubmFtZS5ub3JtYWxpemUoJ05GQycpLnRyaW0oKS50b0xvY2FsZVVwcGVyQ2FzZSgnY3MtQ1onKSA9PT0gJ0tFxaAnOwogICAgaWYgKFsuLi5ldmVudC5xdWVyeVNlbGVjdG9yQWxsKCcudGFnLXBpbGxfX3RleHQnKV0uc29tZShub2RlID0+IGNhc2goe25hbWU6bm9kZS50ZXh0Q29udGVudH0pKSkgcmV0dXJuIHRydWU7CiAgICAvLyBUYWdzTGlzdCBtYXkgY29sbGFwc2UgdGFncyBiZWhpbmQgK04uIFJlYWQgaXRzIGV4aXN0aW5nIFZ1ZSBwcm9wcyB3aXRob3V0IGZldGNoaW5nIG9yIGNoYW5naW5nIHRoZW0uCiAgICBmb3IgKGNvbnN0IG5vZGUgb2YgZXZlbnQucXVlcnlTZWxlY3RvckFsbCgnLm9iamVjdC10YWdzLC50YWdzLWxpc3QnKSkgewogICAgICBsZXQgY29tcG9uZW50PW5vZGUuX192dWVQYXJlbnRDb21wb25lbnQ7CiAgICAgIGZvcihsZXQgZGVwdGg9MDtjb21wb25l",
      "bnQmJmRlcHRoPDQ7ZGVwdGgrKyxjb21wb25lbnQ9Y29tcG9uZW50LnBhcmVudCl7CiAgICAgICAgY29uc3QgcHJvcHM9Y29tcG9uZW50LnByb3BzOwogICAgICAgIGlmKEFycmF5LmlzQXJyYXkocHJvcHM/LnRhZ3MpJiZwcm9wcy50YWdzLnNvbWUoY2FzaCkpcmV0dXJuIHRydWU7CiAgICAgICAgaWYoQXJyYXkuaXNBcnJheShwcm9wcz8udGFnU291cmNlcykmJnByb3BzLnRhZ1NvdXJjZXMuc29tZShzb3VyY2U9PkFycmF5LmlzQXJyYXkoc291cmNlPy50YWdzKSYmc291cmNlLnRhZ3Muc29tZShjYXNoKSkpcmV0dXJuIHRydWU7CiAgICAgIH0KICAgIH0KICAgIHJldHVybiBmYWxzZTsKICB9CiAgZnVuY3Rpb24gaW5zdXJhbmNlQ29kZSh2YWx1ZSl7CiAgICBjb25zdCBzPVN0cmluZyh2YWx1ZXx8JycpLm5vcm1hbGl6ZSgnTkZEJykucmVwbGFjZSgvW1x1MDMwMC1cdTAzNmZdL2csJycpLnRvTG93ZXJDYXNlKCkucmVwbGFjZSgvW15hLXowLTldKy9nLCcgJykudHJpbSgpOwogICAgY29uc3QgcnVsZXM9W1snMTExJywvXGJ2enBcYnxcYnZzZW9iZWNuYSB6ZHJhdm90bmkgcG9qaXN0b3ZuYVxiL10sWycyMDEnLC9cYnZvenBcYnxcYnZvamVuc2thXGIvXSxbJzIwNScsL1xiY3B6cFxifFxiY2Vza2EgcHJ1bXlzbG92YVxiL10sWycyMDcnLC9cYm96cFxifFxib2Jvcm92YVxiL10sWycyMDknLC9cYnpwc1xifFxic2tvZGFcYi9dLFsnMjExJywvXGJ6cG12KD86Y3IpP1xifFxienAgbXYoPzogY3IpP1xifFxibWluaXN0ZXJzdHZhIHZuaXRyYVxiL10sWycy",
      "MTMnLC9cYnJicFxifFxicmV2aXJuaSBicmF0ciBza2FcYnxcYnJldmlybmkgYnJhdHIgc2thIHBva2xhZG5hXGJ8XGJyZXZpcm5pIGJyYXRyc2thXGIvXV07CiAgICBjb25zdCBtYXRjaGVzPXJ1bGVzLmZpbHRlcigoW2NvZGUscGF0dGVybl0pPT5wYXR0ZXJuLnRlc3Qocyl8fG5ldyBSZWdFeHAoJyg/Ol58ICknK2NvZGUrJyg/OiB8JCknKS50ZXN0KHMpKTsKICAgIHJldHVybiBtYXRjaGVzLmxlbmd0aD09PTE/bWF0Y2hlc1swXVswXTpudWxsOwogIH0KICBjb25zdCBpbnN1cmFuY2VFZGl0cz1uZXcgTWFwKCk7CiAgZnVuY3Rpb24gc3luY0luc3VyYW5jZUNvZGVzKHNldHRpbmdzLHNjb3BlPWRvY3VtZW50KXsKICAgIGNvbnN0IGNlbGxzPW5ldyBTZXQoKTsKICAgIGlmKHNldHRpbmdzLmluc3VyYW5jZUNvZGVzJiYvXlwvcGF0aWVudHNcLz8kLy50ZXN0KGxvY2F0aW9uLnBhdGhuYW1lKSl7CiAgICAgIGZvcihjb25zdCB0YWJsZSBvZiBzY29wZS5xdWVyeVNlbGVjdG9yQWxsKCd0YWJsZScpKXsKICAgICAgICBjb25zdCBoZWFkZXJzPVsuLi50YWJsZS5xdWVyeVNlbGVjdG9yQWxsKCd0aGVhZCB0cjpsYXN0LWNoaWxkIHRoJyldOwogICAgICAgIGNvbnN0IGhlYWRlcj1oZWFkZXJzLmZpbmQoaD0+L15wb2ppc3Rvdm4oPzphfHkpJC8udGVzdChoLnRleHRDb250ZW50Lm5vcm1hbGl6ZSgnTkZEJykucmVwbGFjZSgvW1x1MDMwMC1cdTAzNmZdL2csJycpLnRyaW0oKS50b0xvd2VyQ2FzZSgpKSk7CiAgICAgICAgaWYoIWhlYWRlciljb250aW51ZTsKICAg",
      "ICAgICBmb3IoY29uc3Qgcm93IG9mIHRhYmxlLnF1ZXJ5U2VsZWN0b3JBbGwoJ3Rib2R5IHRyJykpe2NvbnN0IGNlbGw9cm93LmNlbGxzW2hlYWRlci5jZWxsSW5kZXhdO2lmKGNlbGwmJmNlbGwuY29sU3Bhbj09PTEpY2VsbHMuYWRkKGNlbGwpO30KICAgICAgfQogICAgfQogICAgZm9yKGNvbnN0IFtjZWxsLGVkaXRdIG9mIGluc3VyYW5jZUVkaXRzKXsKICAgICAgaWYoY2VsbHMuaGFzKGNlbGwpJiZlZGl0Lm5vZGUuaXNDb25uZWN0ZWQmJmNlbGwuY29udGFpbnMoZWRpdC5ub2RlKSYmZWRpdC5ub2RlLmRhdGE9PT1lZGl0LmNvZGUmJmNlbGwudGV4dENvbnRlbnQudHJpbSgpPT09ZWRpdC5jb2RlKWNvbnRpbnVlOwogICAgICBpZihlZGl0Lm5vZGUuZGF0YT09PWVkaXQuY29kZSYmY2VsbC5jb250YWlucyhlZGl0Lm5vZGUpKWVkaXQubm9kZS5kYXRhPWVkaXQub3JpZ2luYWw7CiAgICAgIGlmKGNlbGwuZ2V0QXR0cmlidXRlKCd0aXRsZScpPT09ZWRpdC5sYWJlbCl7aWYoZWRpdC50aXRsZT09PW51bGwpY2VsbC5yZW1vdmVBdHRyaWJ1dGUoJ3RpdGxlJyk7ZWxzZSBjZWxsLnNldEF0dHJpYnV0ZSgndGl0bGUnLGVkaXQudGl0bGUpO30KICAgICAgaW5zdXJhbmNlRWRpdHMuZGVsZXRlKGNlbGwpOwogICAgfQogICAgZm9yKGNvbnN0IGNlbGwgb2YgY2VsbHMpewogICAgICBpZihpbnN1cmFuY2VFZGl0cy5oYXMoY2VsbCl8fGNlbGwucXVlcnlTZWxlY3RvcignaW5wdXQsc2VsZWN0LHRleHRhcmVhLGJ1dHRvbixhLFtjb250ZW50ZWRpdGFibGU9dHJ1ZV0n",
      "KSljb250aW51ZTsKICAgICAgY29uc3Qgd2Fsa2VyPWNlbGwub3duZXJEb2N1bWVudC5jcmVhdGVUcmVlV2Fsa2VyKGNlbGwsNCksbm9kZXM9W107bGV0IG5vZGU7CiAgICAgIHdoaWxlKChub2RlPXdhbGtlci5uZXh0Tm9kZSgpKSlpZihub2RlLmRhdGEudHJpbSgpKW5vZGVzLnB1c2gobm9kZSk7CiAgICAgIGlmKG5vZGVzLmxlbmd0aCE9PTEpY29udGludWU7CiAgICAgIG5vZGU9bm9kZXNbMF07Y29uc3Qgb3JpZ2luYWw9bm9kZS5kYXRhLGxhYmVsPW9yaWdpbmFsLnRyaW0oKSxjb2RlPWluc3VyYW5jZUNvZGUobGFiZWwpOwogICAgICBpZighY29kZXx8bGFiZWw9PT1jb2RlKWNvbnRpbnVlOwogICAgICBpbnN1cmFuY2VFZGl0cy5zZXQoY2VsbCx7bm9kZSxvcmlnaW5hbCxsYWJlbCxjb2RlLHRpdGxlOmNlbGwuZ2V0QXR0cmlidXRlKCd0aXRsZScpfSk7CiAgICAgIGNlbGwuc2V0QXR0cmlidXRlKCd0aXRsZScsbGFiZWwpO25vZGUuZGF0YT1jb2RlOwogICAgfQogIH0KICBmdW5jdGlvbiBzeW5jQ2FzaEV2ZW50cyhzZXR0aW5ncywgc2NvcGU9ZG9jdW1lbnQpIHsKICAgIGZvcihjb25zdCBldmVudCBvZiBzY29wZS5xdWVyeVNlbGVjdG9yQWxsKCcuZmMtZXZlbnQnKSl7CiAgICAgIGNvbnN0IG1hcmtlZD1zZXR0aW5ncy5jYXNoSGlnaGxpZ2h0JiZoYXNDYXNoVGFnKGV2ZW50KTsKICAgICAgaWYoZXZlbnQuY2xhc3NMaXN0LmNvbnRhaW5zKCdmeXppb24tcGx1cy1jYXNoLWV2ZW50JykhPT1tYXJrZWQpZXZlbnQuY2xhc3NMaXN0LnRvZ2dsZSgnZnl6",
      "aW9uLXBsdXMtY2FzaC1ldmVudCcsbWFya2VkKTsKICAgIH0KICB9CiAgLy8gQ2xpZW50IHZpc2l0czogb25seSBpbnNwZWN0IHZpc2libGUgdmlzaXQgdGFibGVzLCBuZXZlciBtb2RpZnkgc2VydmVyIGRhdGEuCiAgZnVuY3Rpb24gdmlzaXRSb3dUaW1lKHRleHQsIG5vdz1EYXRlLm5vdygpKSB7CiAgICBjb25zdCBtPVN0cmluZyh0ZXh0KS5tYXRjaCgvXGIoXGR7MSwyfSlcLlxzKihcZHsxLDJ9KVwuXHMqKFxkezR9KVxifFxiKFxkezR9KS0oXGR7Mn0pLShcZHsyfSlcYi8pOwogICAgaWYoIW0pcmV0dXJuIG51bGw7CiAgICBjb25zdCBkYXRlPW1bNF0/YCR7bVs0XX0tJHttWzVdfS0ke21bNl19YDpgJHttWzNdfS0ke21bMl0ucGFkU3RhcnQoMiwnMCcpfS0ke21bMV0ucGFkU3RhcnQoMiwnMCcpfWA7CiAgICBjb25zdCB0PVN0cmluZyh0ZXh0KS5zbGljZShtLmluZGV4K21bMF0ubGVuZ3RoKS5tYXRjaCgvXlxzKig/OlsswrfigJMtXVxzKik/KFxkezEsMn0pOihcZHsyfSlcYi8pOwogICAgaWYoIXQmJmRhdGU8cGFydHMobm93KS5kYXRlKXJldHVybiBudWxsOwogICAgdHJ5e2NvbnN0IG1zPWxvY2FsTXMoZGF0ZSx0P2Ake3RbMV0ucGFkU3RhcnQoMiwnMCcpfToke3RbMl19OjAwYDonMjM6NTk6NTknKTtyZXR1cm4gbXM+PW5vdz9tczpudWxsO31jYXRjaChfKXtyZXR1cm4gbnVsbDt9CiAgfQogIGZ1bmN0aW9uIG5lYXJlc3RWaXNpdFJvdyhyb3dzLG5vdz1EYXRlLm5vdygpKSB7CiAgICBsZXQgYmVzdD1udWxsOwogICAgZm9yKGNvbnN0IHJvdyBv",
      "ZiByb3dzKXsKICAgICAgY29uc3QgdGV4dD1yb3cudGV4dENvbnRlbnR8fCcnOwogICAgICBpZigvXGIoPzp6cnXFoWVuW8Ohw6nDvWFveV0/fHN0b3Jub3bDoW5bw6HDqcO9YW95XT98bmVkb3N0YXZpbFthYV0/fG5lcMWZacWhZWx8bmVwxZlpxaFsYSlcYi9pdS50ZXN0KHRleHQubm9ybWFsaXplKCdORkMnKSkgfHwgL3pydcWhZW58c3Rvcm5vdsOhbi9pLnRlc3QodGV4dCkpY29udGludWU7CiAgICAgIGNvbnN0IGNlbGxzPVsuLi5yb3cucXVlcnlTZWxlY3RvckFsbCgndGQsW3JvbGU9ImNlbGwiXScpXTsKICAgICAgY29uc3QgdGltZT12aXNpdFJvd1RpbWUoY2VsbHMubWFwKGM9PmMuaW5uZXJUZXh0fHxjLnRleHRDb250ZW50KS5qb2luKCcgJyksbm93KTsKICAgICAgaWYodGltZSE9PW51bGwmJighYmVzdHx8dGltZTxiZXN0LnRpbWUpKWJlc3Q9e3Jvdyx0aW1lfTsKICAgIH0KICAgIHJldHVybiBiZXN0Py5yb3d8fG51bGw7CiAgfQogIGZ1bmN0aW9uIGluc3RhbGxOZWFyZXN0VmlzaXQoZ2V0U2V0dGluZ3MpewogICAgY29uc3QgY2xzPSdmeXppb24tcGx1cy1uZWFyZXN0LXZpc2l0JztsZXQgY29udGV4dD0nJyxtYXJrZWQ9bnVsbCxxdWV1ZWQ9ZmFsc2Usam9iPTAsc3RhcnRlZD1mYWxzZSxpbnRlcm5hbD1mYWxzZSwgcnVubmluZz1mYWxzZSwgYmxvY2tlZD1mYWxzZSwgZm91bmRUaW1lPW51bGw7CiAgICBjb25zdCBzdHlsZT1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdzdHlsZScpO3N0eWxlLnRleHRDb250ZW50PWAuJHtjbHN9PnRkLC4ke2Ns",
      "c30+W3JvbGU9ImNlbGwiXXtiYWNrZ3JvdW5kOiNlMmY1ZTkhaW1wb3J0YW50O2NvbG9yOiMxNjNkMmIhaW1wb3J0YW50fS4ke2Nsc30+OmZpcnN0LWNoaWxke2JveC1zaGFkb3c6aW5zZXQgNHB4IDAgIzI0OTY1YX1gO2RvY3VtZW50LmhlYWQuYXBwZW5kKHN0eWxlKTsKICAgIGNvbnN0IHZpc2libGU9bj0+ISFuPy5nZXRDbGllbnRSZWN0cygpLmxlbmd0aCYmZ2V0Q29tcHV0ZWRTdHlsZShuKS52aXNpYmlsaXR5IT09J2hpZGRlbicmJiFuLmNsb3Nlc3QoJ1thcmlhLWhpZGRlbj0idHJ1ZSJdLCBbaGlkZGVuXScpOwogICAgY29uc3QgY2xlYW49dD0+U3RyaW5nKHR8fCcnKS50cmltKCkubm9ybWFsaXplKCdORkQnKS5yZXBsYWNlKC9bXHUwMzAwLVx1MDM2Zl0vZywnJykudG9Mb3dlckNhc2UoKTsKICAgIGZ1bmN0aW9uIGFjdGl2ZSgpewogICAgICBjb25zdCBwYXRpZW50PXBhdGllbnRDYXJkS2V5KGxvY2F0aW9uLnBhdGhuYW1lKTtpZighcGF0aWVudHx8L1wvbmV3XC8/JC8udGVzdChsb2NhdGlvbi5wYXRobmFtZSkpcmV0dXJuICcnOwogICAgICBjb25zdCB0YWI9Wy4uLmRvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGwoJ1tyb2xlPSJ0YWIiXSwucS10YWIsYScpXS5maW5kKG49PnZpc2libGUobikmJmNsZWFuKG4udGV4dENvbnRlbnQpPT09J25hdnN0ZXZ5JyYmbi5tYXRjaGVzKCdbYXJpYS1zZWxlY3RlZD0idHJ1ZSJdLC5xLXRhYi0tYWN0aXZlLC5yb3V0ZXItbGluay1hY3RpdmUsW2FyaWEtY3VycmVudD0icGFnZSJdJykpOwogICAgICByZXR1cm4g",
      "KHRhYnx8L1wvKD86dmlzaXRzfGFwcG9pbnRtZW50cylcLz8kL2kudGVzdChsb2NhdGlvbi5wYXRobmFtZSkpP3BhdGllbnQ6Jyc7CiAgICB9CiAgICBmdW5jdGlvbiB0YWJsZSgpe2NvbnN0IHRzPVsuLi5kb2N1bWVudC5xdWVyeVNlbGVjdG9yQWxsKCd0YWJsZSxbcm9sZT0idGFibGUiXSxbcm9sZT0iZ3JpZCJdJyldLmZpbHRlcih2aXNpYmxlKS5maWx0ZXIodD0+e2NvbnN0IGg9Y2xlYW4oWy4uLnQucXVlcnlTZWxlY3RvckFsbCgndGgsW3JvbGU9ImNvbHVtbmhlYWRlciJdJyldLm1hcChuPT5uLnRleHRDb250ZW50KS5qb2luKCcgJykpO3JldHVybiAvZGF0dW18dGVybWlufGNhc3x6YWNhdGVrLy50ZXN0KGgpJiYvdGVyYXBldXR8c2x1emJhfG5hdnN0ZXZ8c3RhdnxtaXN0bm9zdHx2eWtvbi8udGVzdChoKTt9KTtyZXR1cm4gdHMubGVuZ3RoPT09MT90c1swXTpudWxsO30KICAgIGZ1bmN0aW9uIHJvd3ModCl7cmV0dXJuIFsuLi50LnF1ZXJ5U2VsZWN0b3JBbGwoJ3Rib2R5IHRyLFtyb2xlPSJyb3ciXScpXS5maWx0ZXIocj0+dmlzaWJsZShyKSYmci5xdWVyeVNlbGVjdG9yKCd0ZCxbcm9sZT0iY2VsbCJdJykpO30KICAgIGZ1bmN0aW9uIHJvd1RleHQocil7cmV0dXJuIFsuLi5yLnF1ZXJ5U2VsZWN0b3JBbGwoJ3RkLFtyb2xlPSJjZWxsIl0nKV0ubWFwKGM9PmMuaW5uZXJUZXh0fHxjLnRleHRDb250ZW50KS5qb2luKCcgJyk7fQogICAgZnVuY3Rpb24gcGFnZXIodCl7CiAgICAgIGZvcihsZXQgcm9vdD10LnBhcmVudEVsZW1lbnQsZGVwdGg9MDty",
      "b290JiZkZXB0aDw4O3Jvb3Q9cm9vdC5wYXJlbnRFbGVtZW50LGRlcHRoKyspewogICAgICAgIGNvbnN0IG5vZGVzPVsuLi5yb290LnF1ZXJ5U2VsZWN0b3JBbGwoJ3NwYW4sZGl2LHAnKV0uZmlsdGVyKG49PnZpc2libGUobikmJi9eXHMqXGQrXHMqXC9ccypcZCtccyokLy50ZXN0KG4udGV4dENvbnRlbnQpKTsKICAgICAgICBmb3IoY29uc3QgbiBvZiBub2Rlcyl7Y29uc3QgbT1uLnRleHRDb250ZW50Lm1hdGNoKC8oXGQrKVxzKlwvXHMqKFxkKykvKTtmb3IobGV0IHA9bi5wYXJlbnRFbGVtZW50O3AmJnJvb3QuY29udGFpbnMocCk7cD1wLnBhcmVudEVsZW1lbnQpewogICAgICAgICAgY29uc3QgYnV0dG9ucz1bLi4ucC5xdWVyeVNlbGVjdG9yQWxsKCdidXR0b24sW3JvbGU9ImJ1dHRvbiJdJyldLmZpbHRlcih2aXNpYmxlKTtjb25zdCBiZWZvcmU9YnV0dG9ucy5maWx0ZXIoYj0+Yi5jb21wYXJlRG9jdW1lbnRQb3NpdGlvbihuKSY0KSxhZnRlcj1idXR0b25zLmZpbHRlcihiPT5uLmNvbXBhcmVEb2N1bWVudFBvc2l0aW9uKGIpJjQpOwogICAgICAgICAgaWYoYmVmb3JlLmxlbmd0aCYmYWZ0ZXIubGVuZ3RoKXJldHVybiB7cGFnZTorbVsxXSx0b3RhbDorbVsyXSxwcmV2OmJlZm9yZS5hdCgtMSksbmV4dDphZnRlclswXSxyb290OnAsc2NvcGU6cm9vdH07aWYocD09PXJvb3QpYnJlYWs7CiAgICAgICAgfX0KICAgICAgfXJldHVybiBudWxsOwogICAgfQogICAgZnVuY3Rpb24gY2xlYXIoKXtpZihtYXJrZWQpe21hcmtlZC5jbGFzc0xpc3QucmVtb3Zl",
      "KGNscyk7bWFya2VkLnJlbW92ZUF0dHJpYnV0ZSgnZGF0YS1meXppb24tbmVhcmVzdCcpO2lmKG1hcmtlZC50aXRsZT09PSdOZWpibGnFvsWhw60gbsOhdsWhdMSbdmEnKW1hcmtlZC5yZW1vdmVBdHRyaWJ1dGUoJ3RpdGxlJyk7fW1hcmtlZD1udWxsO30KICAgIGxldCBwYW5lbD1udWxsLCBoaWRlVGltZXI9bnVsbDsKICAgIGZ1bmN0aW9uIHByb2dyZXNzKG1lc3NhZ2UsZG9uZT1mYWxzZSl7CiAgICAgIGNsZWFyVGltZW91dChoaWRlVGltZXIpOwogICAgICBpZighcGFuZWwpe3BhbmVsPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2RpdicpO3BhbmVsLnN0eWxlLmNzc1RleHQ9J3Bvc2l0aW9uOmZpeGVkO3RvcDo3NnB4O3JpZ2h0OjIwcHg7ei1pbmRleDoyMTQ3NDgzNjQwO3dpZHRoOjI4MHB4O3BhZGRpbmc6MTJweCAxNHB4O2JhY2tncm91bmQ6I2ZmZjtjb2xvcjojMTk0NDM4O2JvcmRlcjoxcHggc29saWQgI2I4ZDljYjtib3JkZXItcmFkaXVzOjlweDtib3gtc2hhZG93OjAgNHB4IDE4cHggIzAwMDI7Zm9udDoxM3B4IHN5c3RlbS11aSc7cGFuZWwuaW5uZXJIVE1MPSc8ZGl2IHN0eWxlPSJkaXNwbGF5OmZsZXg7YWxpZ24taXRlbXM6Y2VudGVyO2dhcDo4cHgiPjxzcGFuIGRhdGEtbWVzc2FnZSBzdHlsZT0iZmxleDoxIj48L3NwYW4+PGJ1dHRvbiB0eXBlPSJidXR0b24iIHN0eWxlPSJib3JkZXI6MDtiYWNrZ3JvdW5kOnRyYW5zcGFyZW50O2NvbG9yOmluaGVyaXQ7Y3Vyc29yOnBvaW50ZXI7Zm9udC1zaXplOjE4cHgiIGFyaWEtbGFiZWw9Ilphc3Rh",
      "dml0IGhsZWTDoW7DrSI+w5c8L2J1dHRvbj48L2Rpdj48cHJvZ3Jlc3Mgc3R5bGU9IndpZHRoOjEwMCU7aGVpZ2h0OjhweDthY2NlbnQtY29sb3I6IzI0OTY1YTttYXJnaW4tdG9wOjhweCI+PC9wcm9ncmVzcz4nO3BhbmVsLnF1ZXJ5U2VsZWN0b3IoJ2J1dHRvbicpLm9uY2xpY2s9KCk9Pntqb2IrKztydW5uaW5nPWZhbHNlO2Jsb2NrZWQ9dHJ1ZTtoaWRlUHJvZ3Jlc3MoKTt9O2RvY3VtZW50LmJvZHkuYXBwZW5kKHBhbmVsKTt9CiAgICAgIHBhbmVsLnF1ZXJ5U2VsZWN0b3IoJ1tkYXRhLW1lc3NhZ2VdJykudGV4dENvbnRlbnQ9bWVzc2FnZTtjb25zdCBiYXI9cGFuZWwucXVlcnlTZWxlY3RvcigncHJvZ3Jlc3MnKTtpZihkb25lKXtiYXIubWF4PTE7YmFyLnZhbHVlPTE7aGlkZVRpbWVyPXNldFRpbWVvdXQoaGlkZVByb2dyZXNzLDIyMDApO31lbHNlIGJhci5yZW1vdmVBdHRyaWJ1dGUoJ3ZhbHVlJyk7CiAgICB9CiAgICBmdW5jdGlvbiBoaWRlUHJvZ3Jlc3MoKXtjbGVhclRpbWVvdXQoaGlkZVRpbWVyKTtwYW5lbD8ucmVtb3ZlKCk7cGFuZWw9bnVsbDt9CiAgICBjb25zdCBzbGVlcD1tcz0+bmV3IFByb21pc2Uocj0+c2V0VGltZW91dChyLG1zKSk7CiAgICBjb25zdCB2YWxpZD1pZD0+aWQ9PT1qb2ImJmdldFNldHRpbmdzKCkubmVhcmVzdFZpc2l0JiZhY3RpdmUoKT09PWNvbnRleHQ7CiAgICBjb25zdCBzaWduYXR1cmU9dD0+cm93cyh0KS5tYXAocm93VGV4dCkuam9pbignXG4nKTsKICAgIGFzeW5jIGZ1bmN0aW9uIG1vdmUoZGlyLGlkKXtjb25z",
      "dCB0PXRhYmxlKCkscD10JiZwYWdlcih0KTtpZighcHx8IXZhbGlkKGlkKSlyZXR1cm4gZmFsc2U7Y29uc3QgYj1wW2Rpcl0sdGFyZ2V0PXAucGFnZSsoZGlyPT09J25leHQnPzE6LTEpLG9sZD1zaWduYXR1cmUodCk7aWYoIWJ8fGIuZGlzYWJsZWR8fGIuZ2V0QXR0cmlidXRlKCdhcmlhLWRpc2FibGVkJyk9PT0ndHJ1ZScpcmV0dXJuIGZhbHNlOwogICAgICBpbnRlcm5hbD10cnVlO3RyeXtiLmNsaWNrKCk7fWZpbmFsbHl7aW50ZXJuYWw9ZmFsc2U7fQogICAgICBsZXQgbGFzdD0nJyxzdGFibGU9MDtmb3IobGV0IGk9MDtpPDEwMCYmdmFsaWQoaWQpO2krKyl7YXdhaXQgc2xlZXAoNTApO2NvbnN0IG50PXRhYmxlKCksbnA9bnQmJnBhZ2VyKG50KTtpZighbnR8fG5wPy5wYWdlIT09dGFyZ2V0fHxudC5jbG9zZXN0KCdbYXJpYS1idXN5PSJ0cnVlIl0nKSljb250aW51ZTtjb25zdCBzPXNpZ25hdHVyZShudCk7aWYoIXN8fHM9PT1vbGQpe3N0YWJsZT0wO2NvbnRpbnVlO31pZihzPT09bGFzdClzdGFibGUrKztlbHNle2xhc3Q9cztzdGFibGU9MDt9aWYoc3RhYmxlPj0xKXJldHVybiB0cnVlO31yZXR1cm4gZmFsc2U7CiAgICB9CiAgICAvLyBJbmNyZWFzZSBwYWdlIHNpemUgdGhyb3VnaCB0aGUgbmF0aXZlIGNvbnRyb2wsIGlmIHRoZSB0YWJsZSBleHBvc2VzIG9uZS4KICAgIGFzeW5jIGZ1bmN0aW9uIGV4cGFuZFBhZ2UoaWQpewogICAgICBjb25zdCB0PXRhYmxlKCkscD10JiZwYWdlcih0KTtpZighcHx8cC50b3RhbDw9MSlyZXR1cm4gZmFsc2U7CiAg",
      "ICAgIGNvbnN0IGNvbnRyb2xzPVsuLi5wLnNjb3BlLnF1ZXJ5U2VsZWN0b3JBbGwoJ3NlbGVjdCxbcm9sZT0iY29tYm9ib3giXSwucS1zZWxlY3QsLnYtc2VsZWN0LFthcmlhLWhhc3BvcHVwPSJsaXN0Ym94Il0nKV0uZmlsdGVyKG49PnZpc2libGUobikmJm4uY29tcGFyZURvY3VtZW50UG9zaXRpb24ocC5wcmV2KSY0KTsKICAgICAgY29uc3QgY29udHJvbD1jb250cm9scy5maW5kKG49Pm4ubWF0Y2hlcygnc2VsZWN0Jyk/IFsuLi5uLm9wdGlvbnNdLmZpbHRlcihvPT4vXlxkKyQvLnRlc3Qoby50ZXh0Q29udGVudC50cmltKCkpKS5sZW5ndGg+PTI6L15ccypcZCtccyooPzphcnJvd19kcm9wX2Rvd258ZXhwYW5kX21vcmUpP1xzKiQvLnRlc3Qobi5pbm5lclRleHR8fG4udGV4dENvbnRlbnQpKTsKICAgICAgaWYoIWNvbnRyb2wpcmV0dXJuIGZhbHNlOwogICAgICBjb25zdCBvbGQ9c2lnbmF0dXJlKHQpO2xldCBjaG9zZW49ZmFsc2U7CiAgICAgIGlmKGNvbnRyb2wubWF0Y2hlcygnc2VsZWN0Jykpe2NvbnN0IG9wdHM9Wy4uLmNvbnRyb2wub3B0aW9uc10uZmlsdGVyKG89Pi9eXGQrJC8udGVzdChvLnRleHRDb250ZW50LnRyaW0oKSkmJiFvLmRpc2FibGVkKTtvcHRzLnNvcnQoKGEsYik9PitiLnRleHRDb250ZW50LSthLnRleHRDb250ZW50KTtpZihvcHRzWzBdJiZjb250cm9sLnZhbHVlIT09b3B0c1swXS52YWx1ZSl7Y29udHJvbC52YWx1ZT1vcHRzWzBdLnZhbHVlO2NvbnRyb2wuZGlzcGF0Y2hFdmVudChuZXcgRXZlbnQoJ2NoYW5nZScse2J1YmJs",
      "ZXM6dHJ1ZX0pKTtjaG9zZW49dHJ1ZTt9fQogICAgICBlbHNlIHsKICAgICAgICBjb25zdCBzZWxlY3Rvcj0nW3JvbGU9Im9wdGlvbiJdLC5xLW1lbnUgLnEtaXRlbSwudi1vdmVybGF5IC52LWxpc3QtaXRlbSc7Y29uc3QgZXhpc3Rpbmc9bmV3IFNldChbLi4uZG9jdW1lbnQucXVlcnlTZWxlY3RvckFsbChzZWxlY3RvcildLmZpbHRlcih2aXNpYmxlKSk7CiAgICAgICAgY29udHJvbC5jbGljaygpO2xldCBvcHRzPVtdO2ZvcihsZXQgaT0wO2k8MTImJnZhbGlkKGlkKTtpKyspe2F3YWl0IHNsZWVwKDUwKTtvcHRzPVsuLi5kb2N1bWVudC5xdWVyeVNlbGVjdG9yQWxsKHNlbGVjdG9yKV0uZmlsdGVyKG49PnZpc2libGUobikmJiFleGlzdGluZy5oYXMobikmJi9eXGQrJC8udGVzdCgobi5pbm5lclRleHR8fG4udGV4dENvbnRlbnQpLnRyaW0oKSkmJiFuLm1hdGNoZXMoJ1thcmlhLWRpc2FibGVkPSJ0cnVlIl0sLmRpc2FibGVkJykpO2lmKG9wdHMubGVuZ3RoPj0yKWJyZWFrO30KICAgICAgICBpZighdmFsaWQoaWQpKXJldHVybiBmYWxzZTsKICAgICAgICBvcHRzLnNvcnQoKGEsYik9PitiLnRleHRDb250ZW50LnRyaW0oKS0rYS50ZXh0Q29udGVudC50cmltKCkpO2lmKG9wdHMubGVuZ3RoPj0yKXtvcHRzWzBdLmNsaWNrKCk7Y2hvc2VuPXRydWU7fWVsc2V7Y29udHJvbC5kaXNwYXRjaEV2ZW50KG5ldyBLZXlib2FyZEV2ZW50KCdrZXlkb3duJyx7a2V5OidFc2NhcGUnLGJ1YmJsZXM6dHJ1ZX0pKTtyZXR1cm4gZmFsc2U7fQogICAgICB9CiAgICAgIGlm",
      "KCFjaG9zZW4pcmV0dXJuIGZhbHNlOwogICAgICBsZXQgbGFzdD0nJyxzdGFibGU9MDtmb3IobGV0IGk9MDtpPDM1JiZ2YWxpZChpZCk7aSsrKXthd2FpdCBzbGVlcCg1MCk7Y29uc3QgbnQ9dGFibGUoKSxucD1udCYmcGFnZXIobnQpO2lmKCFudHx8bnQuY2xvc2VzdCgnW2FyaWEtYnVzeT0idHJ1ZSJdJykpY29udGludWU7Y29uc3Qgc2lnPXNpZ25hdHVyZShudCk7aWYoIXNpZ3x8c2lnPT09b2xkKWNvbnRpbnVlO2lmKHNpZz09PWxhc3Qpc3RhYmxlKys7ZWxzZXtsYXN0PXNpZztzdGFibGU9MDt9aWYoc3RhYmxlPj0xKXJldHVybiB0cnVlO31yZXR1cm4gZmFsc2U7CiAgICB9CiAgICBmdW5jdGlvbiBib3VuZHModCl7Y29uc3QgdGltZXM9cm93cyh0KS5tYXAocj0+dmlzaXRSb3dUaW1lKHJvd1RleHQociksMCkpO2lmKCF0aW1lcy5sZW5ndGh8fHRpbWVzLnNvbWUoeD0+eD09PW51bGwpKXJldHVybiBudWxsO3JldHVybiB7bWluOk1hdGgubWluKC4uLnRpbWVzKSxtYXg6TWF0aC5tYXgoLi4udGltZXMpLGRlc2M6dGltZXMuZXZlcnkoKHgsaSk9PiFpfHx4PD10aW1lc1tpLTFdKSxhc2M6dGltZXMuZXZlcnkoKHgsaSk9PiFpfHx4Pj10aW1lc1tpLTFdKX07fQogICAgZnVuY3Rpb24gbWFyayhyKXtjbGVhcigpO21hcmtlZD1yO3IuY2xhc3NMaXN0LmFkZChjbHMpO3Iuc2V0QXR0cmlidXRlKCdkYXRhLWZ5emlvbi1uZWFyZXN0JywndHJ1ZScpO2lmKCFyLnRpdGxlKXIudGl0bGU9J05lamJsacW+xaHDrSBuw6F2xaF0xJt2YSc7ci5zY3JvbGxJbnRvVmll",
      "dyh7YmxvY2s6J2NlbnRlcicsaW5saW5lOiduZWFyZXN0JyxiZWhhdmlvcjonYXV0byd9KTt9CiAgICBhc3luYyBmdW5jdGlvbiBzZWFyY2goaWQpewogICAgICBjb25zdCBub3c9RGF0ZS5ub3coKTtsZXQgdD10YWJsZSgpLHA9dCYmcGFnZXIodCksYmVzdD1udWxsLG9yZGVyPW51bGwscHJpb3I9bnVsbCxkaXI9bnVsbDsKICAgICAgaWYoIXQpcmV0dXJuO3J1bm5pbmc9dHJ1ZTtwcm9ncmVzcygnSGxlZMOhbSBuZWpibGnFvsWhw60gbsOhdsWhdMSbdnXigKYnKTsKICAgICAgdHJ5ewogICAgICAgIGlmKHA/LnRvdGFsPjEpYXdhaXQgZXhwYW5kUGFnZShpZCk7aWYoIXZhbGlkKGlkKSlyZXR1cm47CiAgICAgICAgLy8gU3RhcnQgb24gdGhlIGN1cnJlbnQgcGFnZTsgd2FsayB0b3dhcmQgdGhlIHRpbWUgYm91bmRhcnksIG5vdCBwYWdlIG9uZS4KICAgICAgICBjb25zdCBzZWVuPW5ldyBTZXQoKTsKICAgICAgICBmb3IobGV0IGNvdW50PTA7Y291bnQ8MTAwMCYmdmFsaWQoaWQpO2NvdW50KyspewogICAgICAgICAgdD10YWJsZSgpO2lmKCF0KXRocm93IEVycm9yKCdUYWJ1bGthIHptaXplbGEnKTtwPXBhZ2VyKHQpO2NvbnN0IHBhZ2U9cD8ucGFnZXx8MTsKICAgICAgICAgIGlmKHNlZW4uaGFzKHBhZ2UpKWJyZWFrO3NlZW4uYWRkKHBhZ2UpOwogICAgICAgICAgcHJvZ3Jlc3MoYEhsZWTDoW0gdGVybcOtbiDCtyBzdHJhbmEgJHtwYWdlfS8ke3A/LnRvdGFsfHwxfWApOwogICAgICAgICAgY29uc3QgcmFuZ2U9Ym91bmRzKHQpLHI9bmVhcmVzdFZpc2l0",
      "Um93KHJvd3ModCksbm93KSx0aW1lPXImJnZpc2l0Um93VGltZShyb3dUZXh0KHIpLG5vdyk7CiAgICAgICAgICBpZihyJiZ0aW1lIT09bnVsbCYmKCFiZXN0fHx0aW1lPGJlc3QudGltZSkpYmVzdD17dGltZSxwYWdlfTsKICAgICAgICAgIGlmKCFvcmRlciYmcmFuZ2Upb3JkZXI9cmFuZ2UuZGVzYyYmIXJhbmdlLmFzYz8nZGVzYyc6cmFuZ2UuYXNjJiYhcmFuZ2UuZGVzYz8nYXNjJzpudWxsOwogICAgICAgICAgaWYoIXB8fHAudG90YWw8PTEpYnJlYWs7CiAgICAgICAgICBpZighcmFuZ2V8fCFvcmRlcil7IC8vIFVua25vd24gb3JkZXJpbmc6IGV4YW1pbmUgcmVtYWluaW5nIHBhZ2VzIGNvbnNlcnZhdGl2ZWx5LgogICAgICAgICAgICBkaXI9cGFnZTxwLnRvdGFsJiYhc2Vlbi5oYXMocGFnZSsxKT8nbmV4dCc6cGFnZT4xJiYhc2Vlbi5oYXMocGFnZS0xKT8ncHJldic6bnVsbDsKICAgICAgICAgIH1lbHNlewogICAgICAgICAgICBjb25zdCBvbGRlcj1vcmRlcj09PSdkZXNjJz8nbmV4dCc6J3ByZXYnLG5ld2VyPW9sZGVyPT09J25leHQnPydwcmV2JzonbmV4dCc7CiAgICAgICAgICAgIGlmKHJhbmdlLm1pbjxub3cmJnJhbmdlLm1heD49bm93JiZiZXN0KWJyZWFrOwogICAgICAgICAgICBpZihyYW5nZS5tYXg8bm93KXtpZihiZXN0KWJyZWFrO2Rpcj1uZXdlcjt9CiAgICAgICAgICAgIGVsc2UgaWYocmFuZ2UubWluPj1ub3cpe2lmKHByaW9yJiZwcmlvci5tYXg8bm93JiZiZXN0KWJyZWFrO2Rpcj1vbGRlcjt9CiAgICAgICAgICAgIGVsc2UgZGly",
      "PW5ld2VyOyAvLyBNaXhlZCBwYWdlIHdpdGggb25seSBjYW5jZWxsZWQgZnV0dXJlIHJvd3MuCiAgICAgICAgICB9CiAgICAgICAgICBwcmlvcj1yYW5nZTsKICAgICAgICAgIGlmKCFkaXJ8fChkaXI9PT0nbmV4dCcmJnBhZ2U+PXAudG90YWwpfHwoZGlyPT09J3ByZXYnJiZwYWdlPD0xKSlicmVhazsKICAgICAgICAgIGlmKHNlZW4uaGFzKHBhZ2UrKGRpcj09PSduZXh0Jz8xOi0xKSkpYnJlYWs7CiAgICAgICAgICBpZighYXdhaXQgbW92ZShkaXIsaWQpKXRocm93IEVycm9yKCdTdHLDoW5rb3bDoW7DrScpOwogICAgICAgIH0KICAgICAgICBpZighdmFsaWQoaWQpKXJldHVybjsKICAgICAgICBpZighYmVzdCl7cHJvZ3Jlc3MoJ8W9w6FkbsOhIG5hZGNow6F6ZWrDrWPDrSBuw6F2xaF0xJt2YScsdHJ1ZSk7cmV0dXJuO30KICAgICAgICB3aGlsZSgocD10YWJsZSgpJiZwYWdlcih0YWJsZSgpKSkmJnAucGFnZSE9PWJlc3QucGFnZSl7cHJvZ3Jlc3MoYE90ZXbDrXLDoW0gdGVybcOtbiDCtyAke3AucGFnZX0vJHtwLnRvdGFsfWApO2lmKCFhd2FpdCBtb3ZlKHAucGFnZT5iZXN0LnBhZ2U/J3ByZXYnOiduZXh0JyxpZCkpdGhyb3cgRXJyb3IoJ1N0csOhbmtvdsOhbsOtJyk7fQogICAgICAgIGlmKCF2YWxpZChpZCkpcmV0dXJuO3Q9dGFibGUoKTtjb25zdCByPXQmJm5lYXJlc3RWaXNpdFJvdyhyb3dzKHQpLG5vdyk7aWYoIXJ8fHZpc2l0Um93VGltZShyb3dUZXh0KHIpLG5vdykhPT1iZXN0LnRpbWUpdGhyb3cgRXJyb3IoJ1bDvXNsZWRlayBzZSB6bcSb",
      "bmlsJyk7CiAgICAgICAgZm91bmRUaW1lPWJlc3QudGltZTttYXJrKHIpO3Byb2dyZXNzKCdOZWpibGnFvsWhw60gbsOhdsWhdMSbdmEgbmFsZXplbmEnLHRydWUpOwogICAgICB9Y2F0Y2goZSl7aWYodmFsaWQoaWQpKXtwcm9ncmVzcygnSGxlZMOhbsOtIG5lZG9rb27EjWVubyDigJMgemt1c3RlIHRsYcSNw610a28gem5vdnUnLHRydWUpO2NvbnNvbGUud2FybignRnl6aW9uKyBuw6F2xaF0xJt2eTonLGUpO319CiAgICAgIGZpbmFsbHl7aWYoaWQ9PT1qb2IpcnVubmluZz1mYWxzZTt9CiAgICB9CiAgICBsZXQganVtcD1udWxsOwogICAgZnVuY3Rpb24gbGF1bmNoKCl7aWYoIWNvbnRleHR8fHJ1bm5pbmcpcmV0dXJuO2Jsb2NrZWQ9ZmFsc2U7c3RhcnRlZD10cnVlO2ZvdW5kVGltZT1udWxsO2NvbnN0IGlkPSsram9iO3J1bm5pbmc9dHJ1ZTtzZXRUaW1lb3V0KCgpPT57aWYodmFsaWQoaWQpKXNlYXJjaChpZCk7ZWxzZSBpZihpZD09PWpvYilydW5uaW5nPWZhbHNlO30sNjApO30KICAgIGZ1bmN0aW9uIHN5bmMoKXtxdWV1ZWQ9ZmFsc2U7Y29uc3Qga2V5PWdldFNldHRpbmdzKCkubmVhcmVzdFZpc2l0P2FjdGl2ZSgpOicnO2lmKGtleSE9PWNvbnRleHQpe2pvYisrO2hpZGVQcm9ncmVzcygpO2NsZWFyKCk7Y29udGV4dD1rZXk7c3RhcnRlZD1mYWxzZTtydW5uaW5nPWZhbHNlO2Jsb2NrZWQ9ZmFsc2U7Zm91bmRUaW1lPW51bGw7fQogICAgICBpZigha2V5KXtqdW1wPy5yZW1vdmUoKTtqdW1wPW51bGw7cmV0dXJuO30KICAgICAgY29uc3QgdD10YWJs",
      "ZSgpO2lmKCF0KXJldHVybjsKICAgICAgaWYoIWp1bXApe2p1bXA9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnYnV0dG9uJyk7anVtcC50eXBlPSdidXR0b24nO2p1bXAudGV4dENvbnRlbnQ9J+KGsyBOZWpibGnFvsWhw60gdGVybcOtbic7anVtcC5zdHlsZS5jc3NUZXh0PSdwb3NpdGlvbjpmaXhlZDtyaWdodDoyMHB4O2JvdHRvbTo5MHB4O3otaW5kZXg6MjE0NzQ4MzYzOTtiYWNrZ3JvdW5kOiMxNjczNGM7Y29sb3I6d2hpdGU7Ym9yZGVyOjA7Ym9yZGVyLXJhZGl1czo4cHg7cGFkZGluZzo5cHggMTRweDtjdXJzb3I6cG9pbnRlcjtmb250OjYwMCAxM3B4IHN5c3RlbS11aTtib3gtc2hhZG93OjAgMnB4IDhweCAjMDAwMic7anVtcC5vbmNsaWNrPSgpPT57aWYocnVubmluZylyZXR1cm47aWYobWFya2VkPy5pc0Nvbm5lY3RlZCYmZm91bmRUaW1lPj1EYXRlLm5vdygpKXttYXJrKG1hcmtlZCk7cmV0dXJuO31sYXVuY2goKTt9O2RvY3VtZW50LmJvZHkuYXBwZW5kKGp1bXApO30KICAgICAgaWYoIXN0YXJ0ZWQmJiFibG9ja2VkJiZyb3dzKHQpLmxlbmd0aClsYXVuY2goKTsKICAgICAgaWYoIXJ1bm5pbmcmJmZvdW5kVGltZSE9PW51bGwmJiFtYXJrZWQ/LmlzQ29ubmVjdGVkJiYhYmxvY2tlZCl7Y29uc3Qgcj1uZWFyZXN0VmlzaXRSb3cocm93cyh0KSk7aWYociYmdmlzaXRSb3dUaW1lKHJvd1RleHQocikpPT09Zm91bmRUaW1lKW1hcmsocik7fQogICAgfQogICAgZnVuY3Rpb24gc2NoZWR1bGUoKXtpZighcXVldWVkKXtxdWV1ZWQ9dHJ1ZTtyZXF1ZXN0",
      "QW5pbWF0aW9uRnJhbWUoc3luYyk7fX0KICAgIG5ldyBNdXRhdGlvbk9ic2VydmVyKHNjaGVkdWxlKS5vYnNlcnZlKGRvY3VtZW50LmJvZHkse2NoaWxkTGlzdDp0cnVlLHN1YnRyZWU6dHJ1ZSxjaGFyYWN0ZXJEYXRhOnRydWUsYXR0cmlidXRlczp0cnVlLGF0dHJpYnV0ZUZpbHRlcjpbJ2FyaWEtc2VsZWN0ZWQnLCdhcmlhLWhpZGRlbicsJ2NsYXNzJywnaGlkZGVuJ119KTsKICAgIGRvY3VtZW50LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJyxlPT57aWYoIWludGVybmFsJiZlLmlzVHJ1c3RlZCl7Y29uc3QgdGFiPWUudGFyZ2V0LmNsb3Nlc3QoJ1tyb2xlPSJ0YWIiXSwucS10YWIsYScpO2lmKHRhYiYmY2xlYW4odGFiLnRleHRDb250ZW50KT09PSduYXZzdGV2eScmJmNvbnRleHQmJiFydW5uaW5nKXtzdGFydGVkPWZhbHNlO2Jsb2NrZWQ9ZmFsc2U7fSB9aWYoIWludGVybmFsJiZzdGFydGVkJiZlLmlzVHJ1c3RlZCl7Y29uc3QgdD10YWJsZSgpLHA9dCYmcGFnZXIodCk7aWYocCYmKHAucHJldi5jb250YWlucyhlLnRhcmdldCl8fHAubmV4dC5jb250YWlucyhlLnRhcmdldCkpKXtqb2IrKztydW5uaW5nPWZhbHNlO2Jsb2NrZWQ9dHJ1ZTtoaWRlUHJvZ3Jlc3MoKTtjbGVhcigpO319c2NoZWR1bGUoKTt9LHRydWUpO3dpbmRvdy5hZGRFdmVudExpc3RlbmVyKCdwb3BzdGF0ZScsc2NoZWR1bGUpO3NldEludGVydmFsKHNjaGVkdWxlLDEwMDApO3NjaGVkdWxlKCk7CiAgfQoKICBmdW5jdGlvbiBtYWtlQXBwZWFyYW5jZShzZXR0aW5ncywgaHJlZikgewog",
      "ICAgY29uc3QgcGF0aD1uZXcgVVJMKGhyZWYpLnBhdGhuYW1lOwogICAgbGV0IGNzcz0nJzsKICAgIGlmKHBhdGguc3RhcnRzV2l0aCgnL2NhbGVuZGFyL3BoeXNpb3RoZXJhcGlzdHMnKSkgewogICAgICBpZihzZXR0aW5ncy5jb250cmFzdCkgY3NzKz1gLmZjey0tZmMtbm9uLWJ1c2luZXNzLWNvbG9yOiR7c2V0dGluZ3Mub2ZmQ29sb3J9fS5mYyAuZmMtbm9uLWJ1c2luZXNze2JhY2tncm91bmQ6JHtzZXR0aW5ncy5vZmZDb2xvcn0haW1wb3J0YW50O29wYWNpdHk6MSFpbXBvcnRhbnR9XG5gOwogICAgICBpZihzZXR0aW5ncy5oaWRlUG9wdXApIGNzcys9Jy5idWJibGU6aGFzKC5idWJibGVfX2FjdGlvbnMpOmhhcyguYnViYmxlX19uYW1lKXtkaXNwbGF5Om5vbmUhaW1wb3J0YW50fVxuJzsKICAgICAgaWYoc2V0dGluZ3MudGltZUxhYmVscykgY3NzKz1QTFVTX1RJTUVfQ1NTKydcbic7CiAgICAgIGlmKHNldHRpbmdzLmhhdGNoKSBjc3MrPWAuZmMtdGltZWdyaWQtZXZlbnQ6aGFzKC5oYXRjaGVkLW92ZXJsYXkpe2JhY2tncm91bmQtY29sb3I6JHtzZXR0aW5ncy5oYXRjaENvbG9yfSFpbXBvcnRhbnQ7Ym9yZGVyLWNvbG9yOiM2YmE5ZDEhaW1wb3J0YW50fS5mYy10aW1lZ3JpZC1ldmVudDpoYXMoLmhhdGNoZWQtb3ZlcmxheSkgLmZjLWV2ZW50LW1haW57Y29sb3I6IzE3MmIzYSFpbXBvcnRhbnR9XG5gOwogICAgfQogICAgaWYocGF0aC5zdGFydHNXaXRoKCcvY2FsZW5kYXIvJykmJnNldHRpbmdzLmNhc2hIaWdobGlnaHQpewogICAgICBjb25zdCBy",
      "Z2I9c2V0dGluZ3MuY2FzaENvbG9yLnNsaWNlKDEpLm1hdGNoKC8uLi9nKS5tYXAodmFsdWU9PnBhcnNlSW50KHZhbHVlLDE2KS8yNTUpLm1hcCh2YWx1ZT0+dmFsdWU8PTAuMDQwNDU/dmFsdWUvMTIuOTI6KCh2YWx1ZSswLjA1NSkvMS4wNTUpKioyLjQpOwogICAgICBjb25zdCBsdW1pbmFuY2U9cmdiWzBdKjAuMjEyNityZ2JbMV0qMC43MTUyK3JnYlsyXSowLjA3MjI7CiAgICAgIGNvbnN0IGluaz1sdW1pbmFuY2U+MC4xNzk/JyMwMDAwMDAnOicjZmZmZmZmJzsKICAgICAgLy8gTGF0ZXIgYW5kIGVxdWFsbHkgc3BlY2lmaWMgcnVsZXMgZ2l2ZSBLRcWgIHByZWNlZGVuY2Ugb3ZlciBoYXRjaCBiYWNrZ3JvdW5kLCBrZWVwaW5nIGl0cyBwYXR0ZXJuLgogICAgICBjc3MrPWAuZmMgLmZjLWV2ZW50LmZ5emlvbi1wbHVzLWNhc2gtZXZlbnR7YmFja2dyb3VuZC1jb2xvcjoke3NldHRpbmdzLmNhc2hDb2xvcn0haW1wb3J0YW50O2JvcmRlci1jb2xvcjoke3NldHRpbmdzLmNhc2hDb2xvcn0haW1wb3J0YW50fS5mYyAuZmMtZXZlbnQuZnl6aW9uLXBsdXMtY2FzaC1ldmVudCAuZmMtZXZlbnQtbWFpbntjb2xvcjoke2lua30haW1wb3J0YW50fVxuYDsKICAgIH0KICAgIGlmKHBhdGguc3RhcnRzV2l0aCgnL3BhdGllbnRzJykmJnNldHRpbmdzLmhpZGVWaXNpdFN0YXR1cykgY3NzKz0nLnZpc2l0LXN0YXR1cy1zZWxlY3Rvci13cmFwe2Rpc3BsYXk6bm9uZSFpbXBvcnRhbnR9XG4nOwogICAgcmV0dXJuIGNzczsKICB9CgogIGZ1bmN0aW9uIHdvcmtpbmdSZXNv",
      "dXJjZVN0YXR1cyhyZXNvdXJjZSxldmVudHMsbm93PURhdGUubm93KCksYmxvY2tpbmcpewogICAgY29uc3QgZGF0ZT1wYXJ0cyhub3cpLmRhdGUsZGF5PW5ldyBEYXRlKGRhdGUrJ1QxMjowMDowMFonKS5nZXRVVENEYXkoKTsKICAgIGNvbnN0IGZyb209bG9jYWxNcyhkYXRlLCcwMDowMDowMCcpLHRvPWxvY2FsTXMobmV4dERheShkYXRlKSwnMDA6MDA6MDAnKTsKICAgIC8vIFByb2LDrWhhasOtY8OtIG7DoXbFoXTEm3ZhIGplIGTFr3ZvZGVtIGsgem9icmF6ZW7DrSBpIG1pbW8gcHJhdmlkZWxuw70gcm96dnJoLgogICAgLy8gU2Ftb3Ruw6kgdm9sbm8vcMWZZXN0w6F2a2Egc2UgemEgcHLDoWNpIG5lcG92YcW+dWplLgogICAgZm9yKGNvbnN0IGV2ZW50IG9mIGV2ZW50cyl7CiAgICAgIGlmKGlzVW5hdmFpbGFibGVFdmVudChldmVudCxibG9ja2luZyl8fGV2ZW50LmV4dGVuZGVkUHJvcHM/LmV2ZW50X3R5cGU9PT0nRXh0cmFPZmZpY2VIb3Vycyd8fGV2ZW50LmV4dGVuZGVkUHJvcHM/LmV2ZW50X3R5cGU9PT0ndGltZV9vZmYnfHxldmVudC5kaXNwbGF5PT09J2JhY2tncm91bmQnfHxldmVudC5kaXNwbGF5PT09J2ludmVyc2UtYmFja2dyb3VuZCcpY29udGludWU7CiAgICAgIGNvbnN0IGlkcz1BcnJheS5pc0FycmF5KGV2ZW50LnJlc291cmNlSWRzKT9ldmVudC5yZXNvdXJjZUlkczpbZXZlbnQucmVzb3VyY2VJZHx8ZXZlbnQuZXh0ZW5kZWRQcm9wcz8udXNlcl9pZF07CiAgICAgIGlmKCFpZHMuaW5jbHVkZXMocmVzb3VyY2UuaWQpKWNvbnRpbnVl",
      "OwogICAgICBjb25zdCBzdGFydD1pbnN0YW50KGV2ZW50LnN0YXJ0KSxlbmQ9aW5zdGFudChldmVudC5lbmQpOwogICAgICBpZihzdGFydD49ZW5kKXRocm93IEVycm9yKCdVZMOhbG9zdCB0ZXJhcGV1dGEgbcOhIG5lcGxhdG7DvSDEjWFzLicpOwogICAgICBpZihzdGFydDw9bm93JiZub3c8ZW5kKXJldHVybnt3b3JraW5nOnRydWUscmVhc29uOidQcsOhdsSbIG3DoSBwcm9iw61oYWrDrWPDrSB1ZMOhbG9zdCAoJytwYXJ0cyhzdGFydCkudGltZS5zbGljZSgwLDUpKyfigJMnK3BhcnRzKGVuZCkudGltZS5zbGljZSgwLDUpKycpLCB2xI1ldG7EmyB1ZMOhbG9zdMOtIG1pbW8gcHJhY292bsOtIGRvYnUuJ307CiAgICB9CiAgICBjb25zdCBydWxlcz13b3JrUnVsZXMocmVzb3VyY2UpOwogICAgdHJ5e2ZpbmRTbG90cyh7cmVzb3VyY2U6ey4uLnJlc291cmNlLGJ1c2luZXNzSG91cnM6cnVsZXN9LGV2ZW50czpbXSxmcm9tLHRvLGR1cmF0aW9uOjEsbm93OmZyb20sbGltaXQ6MX0pO30KICAgIGNhdGNoKGUpe3Rocm93IEVycm9yKChyZXNvdXJjZS50aXRsZXx8cmVzb3VyY2UuaWR8fCdUZXJhcGV1dCcpKyc6ICcrZS5tZXNzYWdlKTt9CiAgICBjb25zdCB0b2RheT1ydWxlcy5maWx0ZXIocj0+ci5kYXlzT2ZXZWVrLmluY2x1ZGVzKGRheSkpOwogICAgY29uc3QgcGVyaW9kcz1tZXJnZShbLi4udG9kYXkubWFwKHI9Pltsb2NhbE1zKGRhdGUsci5zdGFydFRpbWUpLGxvY2FsTXMoZGF0ZSxyLmVuZFRpbWUpXSksLi4uZXh0cmFPZmZpY2VQZXJpb2RzKHJlc291",
      "cmNlLGV2ZW50cyxmcm9tLHRvLGJsb2NraW5nKV0pOwogICAgY29uc3QgaG91cnM9cGVyaW9kcy5tYXAoKFthLGJdKT0+cGFydHMoYSkudGltZS5zbGljZSgwLDUpKyfigJMnK3BhcnRzKGIpLnRpbWUuc2xpY2UoMCw1KSkuam9pbignLCAnKTsKICAgIGlmKCFwZXJpb2RzLmxlbmd0aClyZXR1cm57d29ya2luZzpmYWxzZSxyZWFzb246J0RuZXMgbmVtw6EgbmFzdGF2ZW5vdSBwcmFjb3Zuw60gZG9idS4nfTsKICAgIGlmKCFwZXJpb2RzLnNvbWUoKFthLGJdKT0+YTw9bm93JiZub3c8YikpcmV0dXJue3dvcmtpbmc6ZmFsc2UscmVhc29uOidNaW1vIGRuZcWhbsOtIHByYWNvdm7DrSBkb2J1ICgnK2hvdXJzKycpLid9OwogICAgZm9yKGNvbnN0IGUgb2YgZXZlbnRzKXsKICAgICAgaWYoZS5leHRlbmRlZFByb3BzPy5ldmVudF90eXBlIT09J3RpbWVfb2ZmJyYmIWlzVW5hdmFpbGFibGVFdmVudChlLGJsb2NraW5nKSljb250aW51ZTsKICAgICAgY29uc3QgaWRzPUFycmF5LmlzQXJyYXkoZS5yZXNvdXJjZUlkcyk/ZS5yZXNvdXJjZUlkczpbZS5yZXNvdXJjZUlkfHxlLmV4dGVuZGVkUHJvcHM/LnVzZXJfaWRdOwogICAgICBpZighaWRzLmxlbmd0aHx8aWRzLnNvbWUoaWQ9PnR5cGVvZiBpZCE9PSdzdHJpbmcnfHwhaWQpKXRocm93IEVycm9yKCdCbG9rYWNpIHZvbG5hIG5lbHplIHDFmWnFmWFkaXQgdGVyYXBldXRvdmkuJyk7CiAgICAgIGlmKCFpZHMuaW5jbHVkZXMocmVzb3VyY2UuaWQpKWNvbnRpbnVlOwogICAgICBjb25zdCBzdGFydD1pbnN0YW50KGUu",
      "c3RhcnQpLGVuZD1pbnN0YW50KGUuZW5kKTsKICAgICAgaWYoc3RhcnQ+PWVuZCl0aHJvdyBFcnJvcignQmxva2FjZSB2b2xuYSBtw6EgbmVwbGF0bsO9IMSNYXMuJyk7CiAgICAgIGlmKHN0YXJ0PD1ub3cmJm5vdzxlbmQpcmV0dXJue3dvcmtpbmc6ZmFsc2UscmVhc29uOidQcsOhdsSbIG3DoSB2b2xubyBuZWJvIHDFmWVzdMOhdmt1ICgnK3BhcnRzKHN0YXJ0KS50aW1lLnNsaWNlKDAsNSkrJ+KAkycrcGFydHMoZW5kKS50aW1lLnNsaWNlKDAsNSkrJykuJ307CiAgICB9CiAgICByZXR1cm57d29ya2luZzp0cnVlLHJlYXNvbjonUHLDoXbEmyBwcmFjdWplICgnK2hvdXJzKycpLid9OwogIH0KICBmdW5jdGlvbiB3b3JraW5nUmVzb3VyY2VzKHJlc291cmNlcyxldmVudHMsbm93PURhdGUubm93KCksYmxvY2tpbmcpewogICAgcmV0dXJuIHJlc291cmNlcy5maWx0ZXIocmVzb3VyY2U9PndvcmtpbmdSZXNvdXJjZVN0YXR1cyhyZXNvdXJjZSxldmVudHMsbm93LGJsb2NraW5nKS53b3JraW5nKTsKICB9CiAgZnVuY3Rpb24gdG9kYXlFdmVudFN0YXR1cyhyZXNvdXJjZSxldmVudHMsbm93PURhdGUubm93KCkpewogICAgY29uc3QgZGF0ZT1wYXJ0cyhub3cpLmRhdGUsZnJvbT1sb2NhbE1zKGRhdGUsJzAwOjAwOjAwJyksdG89bG9jYWxNcyhuZXh0RGF5KGRhdGUpLCcwMDowMDowMCcpOwogICAgbGV0IGNvdW50PTA7CiAgICBmb3IoY29uc3QgZXZlbnQgb2YgZXZlbnRzKXsKICAgICAgY29uc3QgaWRzPUFycmF5LmlzQXJyYXkoZXZlbnQucmVzb3VyY2VJZHMp",
      "P2V2ZW50LnJlc291cmNlSWRzOltldmVudC5yZXNvdXJjZUlkfHxldmVudC5leHRlbmRlZFByb3BzPy51c2VyX2lkXTsKICAgICAgaWYoIWlkcy5sZW5ndGh8fGlkcy5zb21lKGlkPT50eXBlb2YgaWQhPT0nc3RyaW5nJ3x8IWlkKSl0aHJvdyBFcnJvcignVWTDoWxvc3QgbmVsemUgcMWZacWZYWRpdCB0ZXJhcGV1dG92aS4nKTsKICAgICAgaWYoIWlkcy5pbmNsdWRlcyhyZXNvdXJjZS5pZCkpY29udGludWU7CiAgICAgIGNvbnN0IHN0YXJ0PWluc3RhbnQoZXZlbnQuc3RhcnQpLGVuZD1pbnN0YW50KGV2ZW50LmVuZCk7CiAgICAgIGlmKHN0YXJ0Pj1lbmQpdGhyb3cgRXJyb3IoJ1Vkw6Fsb3N0IHRlcmFwZXV0YSBtw6EgbmVwbGF0bsO9IMSNYXMuJyk7CiAgICAgIGlmKHN0YXJ0PHRvJiZlbmQ+ZnJvbSljb3VudCsrOwogICAgfQogICAgcmV0dXJue3dvcmtpbmc6Y291bnQ+MCxyZWFzb246Y291bnQ/YERuZXMgbcOhICR7Y291bnR9IHVkw6Fsb3N0w60gKG1pbnVsw71jaCwgYWt0dcOhbG7DrWNoIG5lYm8gYnVkb3Vjw61jaCkuYDonRG5lcyBuZW3DoSDFvsOhZG5vdSB1ZMOhbG9zdC4nfTsKICB9CiAgZnVuY3Rpb24gc2VyaWVzU2VwYXJhdGVkKGVhcmxpZXIsbGF0ZXIpewogICAgcmV0dXJuIGxhdGVyLnN0YXJ0Pj1lYXJsaWVyLmVuZCYmcGFydHMobGF0ZXIuc3RhcnQpLmRhdGU+PWFkZERheXMocGFydHMoZWFybGllci5lbmQtMSkuZGF0ZSwyKTsKICB9CiAgZnVuY3Rpb24gcGxhblNlcmllcyhzbG90cyxjb3VudCxzaW5nbGVUaGVyYXBpc3QsZmlyc3RC",
      "ZWZvcmU9SW5maW5pdHkpIHsKICAgIGlmKCFOdW1iZXIuaXNJbnRlZ2VyKGNvdW50KXx8Y291bnQ8MXx8Y291bnQ+MzApdGhyb3cgRXJyb3IoJ1BvxI1ldCB0ZXJtw61uxa8gbXVzw60gYsO9dCAx4oCTMzAuJyk7CiAgICBpZih0eXBlb2Ygc2luZ2xlVGhlcmFwaXN0IT09J2Jvb2xlYW4nKXRocm93IEVycm9yKCdOZXBsYXRuw6Egdm9sYmEgdGVyYXBldXRhIHBybyBzw6lyaWkuJyk7CiAgICBpZihmaXJzdEJlZm9yZSE9PUluZmluaXR5JiYhTnVtYmVyLmlzRmluaXRlKGZpcnN0QmVmb3JlKSl0aHJvdyBFcnJvcignTmVwbGF0bsO9IGxpbWl0IHBydm7DrSBuw6F2xaF0xJt2eS4nKTsKICAgIGNvbnN0IHNvcnRlZD1bLi4uc2xvdHNdLnNvcnQoKGEsYik9PmEuc3RhcnQtYi5zdGFydHx8U3RyaW5nKGEudGl0bGUpLmxvY2FsZUNvbXBhcmUoU3RyaW5nKGIudGl0bGUpLCdjcycpfHxTdHJpbmcoYS5yZXNvdXJjZUlkKS5sb2NhbGVDb21wYXJlKFN0cmluZyhiLnJlc291cmNlSWQpKSk7CiAgICBjb25zdCBncm91cHM9bmV3IE1hcCgpOwogICAgZm9yKGNvbnN0IHNsb3Qgb2Ygc29ydGVkKXsKICAgICAgaWYoIU51bWJlci5pc0Zpbml0ZShzbG90LnN0YXJ0KXx8IU51bWJlci5pc0Zpbml0ZShzbG90LmVuZCl8fHNsb3QuZW5kPD1zbG90LnN0YXJ0fHx0eXBlb2Ygc2xvdC5yZXNvdXJjZUlkIT09J3N0cmluZyd8fCFzbG90LnJlc291cmNlSWQpCiAgICAgICAgdGhyb3cgRXJyb3IoJ1PDqXJpZSBvYnNhaHVqZSBuZXBsYXRuw70gdGVybcOtbi4nKTsKICAgICAgY29u",
      "c3Qga2V5PXNpbmdsZVRoZXJhcGlzdD9zbG90LnJlc291cmNlSWQ6J2NvbWJpbmVkJzsKICAgICAgaWYoIWdyb3Vwcy5oYXMoa2V5KSlncm91cHMuc2V0KGtleSxbXSk7CiAgICAgIGdyb3Vwcy5nZXQoa2V5KS5wdXNoKHNsb3QpOwogICAgfQogICAgY29uc3QgcGxhbnM9W10scGFydGlhbENhbmRpZGF0ZXM9W107bGV0IGF2YWlsYWJsZUNvdW50PTA7CiAgICBjb25zdCByZWNvcmQ9c2VsZWN0ZWQ9PnsKICAgICAgYXZhaWxhYmxlQ291bnQ9TWF0aC5tYXgoYXZhaWxhYmxlQ291bnQsc2VsZWN0ZWQubGVuZ3RoKTsKICAgICAgaWYoc2VsZWN0ZWQubGVuZ3RoPT09Y291bnQpe3BsYW5zLnB1c2goc2VsZWN0ZWQpO3JldHVybiB0cnVlO30KICAgICAgaWYoc2VsZWN0ZWQubGVuZ3RoKXBhcnRpYWxDYW5kaWRhdGVzLnB1c2goc2VsZWN0ZWQpOwogICAgICByZXR1cm4gZmFsc2U7CiAgICB9OwogICAgZm9yKGNvbnN0IGNhbmRpZGF0ZXMgb2YgZ3JvdXBzLnZhbHVlcygpKXsKICAgICAgY29uc3QgZGF5cz1uZXcgU2V0KCksc2VsZWN0ZWQ9W107CiAgICAgIGZvcihjb25zdCBzbG90IG9mIGNhbmRpZGF0ZXMpewogICAgICAgIGlmKCFzZWxlY3RlZC5sZW5ndGgmJnNsb3Quc3RhcnQ+PWZpcnN0QmVmb3JlKWJyZWFrOwogICAgICAgIGNvbnN0IGRhdGU9cGFydHMoc2xvdC5zdGFydCkuZGF0ZTsKICAgICAgICBpZihkYXlzLmhhcyhkYXRlKSljb250aW51ZTsKICAgICAgICBpZihzZWxlY3RlZC5sZW5ndGgmJiFzZXJpZXNTZXBhcmF0ZWQoc2VsZWN0ZWRbc2VsZWN0",
      "ZWQubGVuZ3RoLTFdLHNsb3QpKWNvbnRpbnVlOwogICAgICAgIHNlbGVjdGVkLnB1c2goey4uLnNsb3Qsc2VyaWVzUG9zaXRpb246c2VsZWN0ZWQubGVuZ3RoKzF9KTtkYXlzLmFkZChkYXRlKTsKICAgICAgICBpZihzZWxlY3RlZC5sZW5ndGg9PT1jb3VudClicmVhazsKICAgICAgfQogICAgICByZWNvcmQoc2VsZWN0ZWQpOwogICAgfQogICAgcGxhbnMuc29ydCgoYSxiKT0+YVthLmxlbmd0aC0xXS5lbmQtYltiLmxlbmd0aC0xXS5lbmR8fGFbMF0uc3RhcnQtYlswXS5zdGFydHx8U3RyaW5nKGFbMF0udGl0bGUpLmxvY2FsZUNvbXBhcmUoU3RyaW5nKGJbMF0udGl0bGUpLCdjcycpKTsKICAgIHBhcnRpYWxDYW5kaWRhdGVzLnNvcnQoKGEsYik9PmIubGVuZ3RoLWEubGVuZ3RofHxhW2EubGVuZ3RoLTFdLmVuZC1iW2IubGVuZ3RoLTFdLmVuZHx8YVswXS5zdGFydC1iWzBdLnN0YXJ0KTsKICAgIGNvbnN0IHNlZW49bmV3IFNldCgpLHBlclJlc291cmNlPW5ldyBNYXAoKSxwYXJ0aWFsUGxhbnM9W107CiAgICBmb3IoY29uc3QgcGxhbiBvZiBwYXJ0aWFsQ2FuZGlkYXRlcyl7CiAgICAgIGNvbnN0IHNpZ25hdHVyZT1wbGFuLm1hcChzPT5gJHtzLnJlc291cmNlSWR9OiR7cy5zdGFydH1gKS5qb2luKCd8Jyksa2V5PXNpbmdsZVRoZXJhcGlzdD9wbGFuWzBdLnJlc291cmNlSWQ6J2NvbWJpbmVkJzsKICAgICAgaWYoc2Vlbi5oYXMoc2lnbmF0dXJlKXx8KHBlclJlc291cmNlLmdldChrZXkpfHwwKT49KHNpbmdsZVRoZXJhcGlzdD8zOjUpKWNvbnRpbnVlOwog",
      "ICAgICBzZWVuLmFkZChzaWduYXR1cmUpO3BlclJlc291cmNlLnNldChrZXksKHBlclJlc291cmNlLmdldChrZXkpfHwwKSsxKTtwYXJ0aWFsUGxhbnMucHVzaChwbGFuKTsKICAgICAgaWYocGFydGlhbFBsYW5zLmxlbmd0aD09PTEwKWJyZWFrOwogICAgfQogICAgcmV0dXJue3BsYW5zLHBhcnRpYWxQbGFucyxhdmFpbGFibGVDb3VudH07CiAgfQogIGZ1bmN0aW9uIGdyb3VwU2xvdHNCeURheShzbG90cykgewogICAgY29uc3QgZ3JvdXBzPW5ldyBNYXAoKTsKICAgIGZvcihjb25zdCBzbG90IG9mIFsuLi5zbG90c10uc29ydCgoYSxiKT0+YS5zdGFydC1iLnN0YXJ0fHxTdHJpbmcoYS50aXRsZSkubG9jYWxlQ29tcGFyZShTdHJpbmcoYi50aXRsZSksJ2NzJykpKXsKICAgICAgY29uc3QgZGF0ZT1wYXJ0cyhzbG90LnN0YXJ0KS5kYXRlOwogICAgICBpZighZ3JvdXBzLmhhcyhkYXRlKSlncm91cHMuc2V0KGRhdGUse2RhdGUsc2xvdHM6W10sdGltZXM6bmV3IE1hcCgpLHRoZXJhcGlzdHM6bmV3IFNldCgpfSk7CiAgICAgIGNvbnN0IGdyb3VwPWdyb3Vwcy5nZXQoZGF0ZSk7Z3JvdXAuc2xvdHMucHVzaChzbG90KTtncm91cC50aW1lcy5zZXQocGFydHMoc2xvdC5zdGFydCkudGltZSxzbG90LnN0YXJ0KTtncm91cC50aGVyYXBpc3RzLmFkZChzbG90LnJlc291cmNlSWQpOwogICAgfQogICAgcmV0dXJuIFsuLi5ncm91cHMudmFsdWVzKCldLm1hcChnPT4oe2RhdGU6Zy5kYXRlLHNsb3RzOmcuc2xvdHMscHJldmlldzpbLi4uZy50aW1lcy52YWx1ZXMoKV0u",
      "c2xpY2UoMCwzKSxtb3JlVGltZXM6TWF0aC5tYXgoMCxnLnRpbWVzLnNpemUtMyksdGhlcmFwaXN0Q291bnQ6Zy50aGVyYXBpc3RzLnNpemV9KSk7CiAgfQogIGZ1bmN0aW9uIHNlcmllc1N0YXR1cyhwbGFuLGNvdW50LGZpcnN0QmVmb3JlPUluZmluaXR5KXsKICAgIGNvbnN0IHBvc2l0aW9ucz1wbGFuLm1hcChzPT5zLnNlcmllc1Bvc2l0aW9uKTsKICAgIGNvbnN0IHZhbGlkUG9zaXRpb25zPXBvc2l0aW9ucy5ldmVyeSgocCxpKT0+TnVtYmVyLmlzSW50ZWdlcihwKSYmcD49MSYmcDw9Y291bnQmJihpPT09MHx8cD5wb3NpdGlvbnNbaS0xXSkpOwogICAgY29uc3QgdmFsaWRPcmRlcj1wbGFuLmV2ZXJ5KChzLGkpPT5OdW1iZXIuaXNGaW5pdGUocy5zdGFydCkmJk51bWJlci5pc0Zpbml0ZShzLmVuZCkmJnMuZW5kPnMuc3RhcnQmJihpPT09MHx8c2VyaWVzU2VwYXJhdGVkKHBsYW5baS0xXSxzKSkpOwogICAgY29uc3QgZmlyc3RMYXRlPSEhcGxhbi5sZW5ndGgmJnBsYW5bMF0uc3RhcnQ+PWZpcnN0QmVmb3JlOwogICAgcmV0dXJue2NvbXBsZXRlOnBsYW4ubGVuZ3RoPT09Y291bnQmJnZhbGlkUG9zaXRpb25zJiZ2YWxpZE9yZGVyJiYhZmlyc3RMYXRlLGZpcnN0TGF0ZX07CiAgfQogIGZ1bmN0aW9uIHNlcmllc0FkZGl0aW9ucyhzbG90cyxwbGFuLGNvdW50LGZpcnN0QmVmb3JlPUluZmluaXR5KXsKICAgIGlmKHBsYW4ubGVuZ3RoPj1jb3VudClyZXR1cm5bXTsKICAgIGNvbnN0IGxhc3Q9cGxhbi5yZWR1Y2UoKGxhdGVzdCxzbG90KT0+IWxhdGVzdHx8",
      "c2xvdC5zdGFydD5sYXRlc3Quc3RhcnQ/c2xvdDpsYXRlc3QsbnVsbCk7CiAgICBjb25zdCBmb3VuZD1bXTsKICAgIGZvcihjb25zdCBjYW5kaWRhdGUgb2Ygc2xvdHMpewogICAgICBpZihsYXN0JiYoY2FuZGlkYXRlLnN0YXJ0PD1sYXN0LnN0YXJ0fHwhc2VyaWVzU2VwYXJhdGVkKGxhc3QsY2FuZGlkYXRlKSkpY29udGludWU7CiAgICAgIGlmKCFsYXN0JiZjYW5kaWRhdGUuc3RhcnQ+PWZpcnN0QmVmb3JlKWNvbnRpbnVlOwogICAgICBpZihwbGFuLnNvbWUocz0+cGFydHMocy5zdGFydCkuZGF0ZT09PXBhcnRzKGNhbmRpZGF0ZS5zdGFydCkuZGF0ZXx8Y2FuZGlkYXRlLnN0YXJ0PHMuZW5kJiZjYW5kaWRhdGUuZW5kPnMuc3RhcnQpKWNvbnRpbnVlOwogICAgICBmb3VuZC5wdXNoKHsuLi5jYW5kaWRhdGUsc2VyaWVzUG9zaXRpb246cGxhbi5sZW5ndGgrMX0pOwogICAgfQogICAgcmV0dXJuIGZvdW5kLnNvcnQoKGEsYik9PmEuc3RhcnQtYi5zdGFydHx8U3RyaW5nKGEudGl0bGUpLmxvY2FsZUNvbXBhcmUoU3RyaW5nKGIudGl0bGUpLCdjcycpKTsKICB9CiAgZnVuY3Rpb24gYWx0ZXJuYXRpdmVBbGxvd2VkKGNhbmRpZGF0ZSxjdXJyZW50LHBsYW4saW5kZXgsZmlyc3RCZWZvcmU9SW5maW5pdHksbW9kZT1udWxsKSB7CiAgICBpZihjYW5kaWRhdGUucmVzb3VyY2VJZD09PWN1cnJlbnQucmVzb3VyY2VJZCYmY2FuZGlkYXRlLnN0YXJ0PT09Y3VycmVudC5zdGFydCYmY2FuZGlkYXRlLmVuZD09PWN1cnJlbnQuZW5kKXJldHVybiBmYWxzZTsKICAgIGNv",
      "bnN0IHNhbWVEYXk9cGFydHMoY2FuZGlkYXRlLnN0YXJ0KS5kYXRlPT09cGFydHMoY3VycmVudC5zdGFydCkuZGF0ZTsKICAgIGlmKG1vZGU9PT0ndGltZScmJighc2FtZURheXx8Y2FuZGlkYXRlLnN0YXJ0PT09Y3VycmVudC5zdGFydCkpcmV0dXJuIGZhbHNlOwogICAgaWYobW9kZT09PSdkYXknJiZzYW1lRGF5KXJldHVybiBmYWxzZTsKICAgIGlmKCFwbGFuKXJldHVybiBjYW5kaWRhdGUuc3RhcnQ8Zmlyc3RCZWZvcmU7CiAgICBpZihpbmRleD09PTAmJmNhbmRpZGF0ZS5zdGFydD49Zmlyc3RCZWZvcmUpcmV0dXJuIGZhbHNlOwogICAgY29uc3QgZGF0ZT1wYXJ0cyhjYW5kaWRhdGUuc3RhcnQpLmRhdGU7CiAgICBmb3IobGV0IGk9MDtpPHBsYW4ubGVuZ3RoO2krKylpZihpIT09aW5kZXgpewogICAgICBpZihwYXJ0cyhwbGFuW2ldLnN0YXJ0KS5kYXRlPT09ZGF0ZSlyZXR1cm4gZmFsc2U7CiAgICAgIGlmKGNhbmRpZGF0ZS5zdGFydDxwbGFuW2ldLmVuZCYmY2FuZGlkYXRlLmVuZD5wbGFuW2ldLnN0YXJ0KXJldHVybiBmYWxzZTsKICAgIH0KICAgIGlmKGluZGV4PjAmJiFzZXJpZXNTZXBhcmF0ZWQocGxhbltpbmRleC0xXSxjYW5kaWRhdGUpKXJldHVybiBmYWxzZTsKICAgIGlmKGluZGV4KzE8cGxhbi5sZW5ndGgmJiFzZXJpZXNTZXBhcmF0ZWQoY2FuZGlkYXRlLHBsYW5baW5kZXgrMV0pKXJldHVybiBmYWxzZTsKICAgIHJldHVybiB0cnVlOwogIH0KICBmdW5jdGlvbiBwYXRpZW50Q2FyZEtleShwYXRobmFtZSkgewogICAgY29uc3QgbWF0Y2gg",
      "PSAvXlwvcGF0aWVudHNcLyg/OmRldGFpbFwvKT8oWzAtOV0rfFswLTlhLWZdezh9LVswLTlhLWZdezR9LVswLTlhLWZdezR9LVswLTlhLWZdezR9LVswLTlhLWZdezEyfSkoPzpcL3wkKS9pLmV4ZWMocGF0aG5hbWUpOwogICAgcmV0dXJuIG1hdGNoID8gbWF0Y2hbMV0gOiBudWxsOwogIH0KICBmdW5jdGlvbiBwcmV2aWV3TW9kZWwoc2xvdCwgcmVzb3VyY2UsIGV2ZW50cywgbm93ID0gRGF0ZS5ub3coKSwgaW5jbHVkZU92ZXJ0aW1lPXRydWUsIGJsb2NraW5nKSB7CiAgICBpZiAoIXNsb3QgfHwgc2xvdC5yZXNvdXJjZUlkICE9PSByZXNvdXJjZS5pZCB8fCAhTnVtYmVyLmlzRmluaXRlKHNsb3Quc3RhcnQpIHx8ICFOdW1iZXIuaXNGaW5pdGUoc2xvdC5lbmQpIHx8IHNsb3QuZW5kIDw9IHNsb3Quc3RhcnQpCiAgICAgIHRocm93IEVycm9yKCdOZXBsYXRuw70gdGVybcOtbiBuw6FobGVkdS4nKTsKICAgIGNvbnN0IGRhdGUgPSBwYXJ0cyhzbG90LnN0YXJ0KS5kYXRlOwogICAgY29uc3QgZnJvbSA9IGxvY2FsTXMoZGF0ZSwgJzAwOjAwOjAwJyksIHRvID0gbG9jYWxNcyhuZXh0RGF5KGRhdGUpLCAnMDA6MDA6MDAnKTsKICAgIGNvbnN0IGR1cmF0aW9uID0gKHNsb3QuZW5kIC0gc2xvdC5zdGFydCkgLyBNSU47CiAgICBjb25zdCByZXN1bHQgPSBmaW5kU2xvdHMoeyByZXNvdXJjZSwgZXZlbnRzLCBmcm9tOiBzbG90LnN0YXJ0LCB0bzogc2xvdC5lbmQsIGR1cmF0aW9uLCBub3csIGxpbWl0OiAyLCBpbmNsdWRlT3ZlcnRpbWUsIGJsb2NraW5nIH0pOwog",
      "ICAgY29uc3QgZnJlZSA9IHJlc3VsdC5zbG90cy5zb21lKHMgPT4gcy5zdGFydCA9PT0gc2xvdC5zdGFydCAmJiBzLmVuZCA9PT0gc2xvdC5lbmQpOwogICAgY29uc3QgYnVzeSA9IGV2ZW50cy5maWx0ZXIoZSA9PiAoZS5leHRlbmRlZFByb3BzPy5ldmVudF90eXBlIT09J0V4dHJhT2ZmaWNlSG91cnMnfHxpc1VuYXZhaWxhYmxlRXZlbnQoZSxibG9ja2luZykpICYmIChBcnJheS5pc0FycmF5KGUucmVzb3VyY2VJZHMpID8gZS5yZXNvdXJjZUlkcyA6IFtlLnJlc291cmNlSWQgfHwgZS5leHRlbmRlZFByb3BzPy51c2VyX2lkXSkuaW5jbHVkZXMocmVzb3VyY2UuaWQpKQogICAgICAubWFwKGUgPT4gKHsgc3RhcnQ6IGluc3RhbnQoZS5zdGFydCksIGVuZDogaW5zdGFudChlLmVuZCksaXNMdW5jaDppc0x1bmNoRXZlbnQoZSkgfSkpCiAgICAgIC5maWx0ZXIoZSA9PiBlLnN0YXJ0IDwgdG8gJiYgZS5lbmQgPiBmcm9tKS5tYXAoZSA9PiAoe3N0YXJ0OiBNYXRoLm1heChmcm9tLGUuc3RhcnQpLGVuZDogTWF0aC5taW4odG8sZS5lbmQpLGlzTHVuY2g6ZS5pc0x1bmNofSkpOwogICAgY29uc3Qgd2Vla2RheT1uZXcgRGF0ZShkYXRlKydUMTI6MDA6MDBaJykuZ2V0VVRDRGF5KCk7CiAgICBjb25zdCB3b3JraW5nPW1lcmdlKFsuLi4oaW5jbHVkZU92ZXJ0aW1lP2V4dHJhT2ZmaWNlUGVyaW9kcyhyZXNvdXJjZSxldmVudHMsZnJvbSx0byxibG9ja2luZyk6W10pLC4uLndvcmtSdWxlcyhyZXNvdXJjZSkuZmlsdGVyKHJ1bGU9PnJ1bGUuZGF5c09mV2Vlay5pbmNs",
      "dWRlcyh3ZWVrZGF5KSkKICAgICAgLm1hcChydWxlPT5bTWF0aC5tYXgoZnJvbSxsb2NhbE1zKGRhdGUscnVsZS5zdGFydFRpbWUpKSxNYXRoLm1pbih0byxsb2NhbE1zKGRhdGUscnVsZS5lbmRUaW1lKSldKQogICAgICAuZmlsdGVyKChbc3RhcnQsZW5kXSk9PnN0YXJ0PGVuZCldKS5tYXAoKFtzdGFydCxlbmRdKT0+KHtzdGFydCxlbmR9KSk7CiAgICByZXR1cm4geyBkYXRlLCBmcm9tLCB0bywgZnJlZSwgYnVzeSwgd29ya2luZyB9OwogIH0KICBpZiAodHlwZW9mIHdpbmRvdyA9PT0gJ3VuZGVmaW5lZCcpIHsKICAgIGlmICh0eXBlb2YgbW9kdWxlICE9PSAndW5kZWZpbmVkJykgbW9kdWxlLmV4cG9ydHMgPSB7IHZpc2l0Um93VGltZSwgbmVhcmVzdFZpc2l0Um93LCBpbnN1cmFuY2VDb2RlLCBzeW5jSW5zdXJhbmNlQ29kZXMsIGhhc0Nhc2hUYWcsIHN5bmNDYXNoRXZlbnRzLCB2b3VjaGVyVmlzaXRTdGF0dXMsIGNhbGVuZGFyV2Vla0xhYmVsLCB0b2RheUV2ZW50U3RhdHVzLCBwYXRpZW50Q2FyZEtleSwgcHJldmlld01vZGVsLCBzZXJpZXNTZXBhcmF0ZWQsIHdvcmtpbmdSZXNvdXJjZVN0YXR1cywgc2VyaWVzU3RhdHVzLCBzZXJpZXNBZGRpdGlvbnMsIHZhbGlkYXRlUGF0aWVudFByZWZlcmVuY2VzLCBwYXRpZW50QWxsb3dzLCBhbHRlcm5hdGl2ZUFsbG93ZWQsIGdyb3VwU2xvdHNCeURheSwgcGxhblNlcmllcywgd29ya2luZ1Jlc291cmNlcywgdmFsaWRhdGVQcmVmZXJlbmNlcywgdmFsaWRhdGVCdW5kbGUsIG1ha2VBcHBlYXJhbmNlLCBQTFVT",
      "X0RFRkFVTFRTLCBmaW5kU2xvdHMsIGZpbmRBbGxTbG90cywgbG9jYWxNcywgYXJyYXlPZiwgcGFydHMsIHJhbmdlQ2h1bmtzLCBsb2FkUmFuZ2UsIHBpY2tlclBlcmlvZCwgY2hvb3NlUGlja2VyRGF0ZSB9OwogICAgcmV0dXJuOwogIH0KICBpZiAod2luZG93Ll9fZnl6aW9uRnJlZVNsb3RzSW5zdGFsbGVkKSByZXR1cm47CiAgd2luZG93Ll9fZnl6aW9uRnJlZVNsb3RzSW5zdGFsbGVkID0gdHJ1ZTsKICBjb25zdCBSRVNPVVJDRV9DQUNIRV9LRVk9J2Z5emlvbi1wbHVzLXRoZXJhcGlzdC1kaXJlY3RvcnktdjEnOwogIGZ1bmN0aW9uIHJlYWRUaGVyYXBpc3REaXJlY3RvcnkoKXsKICAgIHRyeXsKICAgICAgY29uc3QgdmFsdWU9SlNPTi5wYXJzZShsb2NhbFN0b3JhZ2UuZ2V0SXRlbShSRVNPVVJDRV9DQUNIRV9LRVkpfHwnbnVsbCcpOwogICAgICBpZighdmFsdWV8fCFOdW1iZXIuaXNGaW5pdGUodmFsdWUuc2F2ZWQpfHxEYXRlLm5vdygpLXZhbHVlLnNhdmVkPjcqODY0MDAwMDB8fCFBcnJheS5pc0FycmF5KHZhbHVlLnJlc291cmNlcykpcmV0dXJuIG51bGw7CiAgICAgIGlmKHZhbHVlLnJlc291cmNlcy5zb21lKHI9PiFyfHx0eXBlb2Ygci5pZCE9PSdzdHJpbmcnfHx0eXBlb2Ygci50aXRsZSE9PSdzdHJpbmcnKSlyZXR1cm4gbnVsbDsKICAgICAgaWYobmV3IFNldCh2YWx1ZS5yZXNvdXJjZXMubWFwKHI9PnIuaWQpKS5zaXplIT09dmFsdWUucmVzb3VyY2VzLmxlbmd0aClyZXR1cm4gbnVsbDsKICAgICAgcmV0dXJuIHZhbHVlLnJlc291cmNlcy5t",
      "YXAocj0+KHtpZDpyLmlkLHRpdGxlOnIudGl0bGV9KSk7CiAgICB9Y2F0Y2goXyl7cmV0dXJuIG51bGw7fQogIH0KICBmdW5jdGlvbiBzYXZlVGhlcmFwaXN0RGlyZWN0b3J5KHJlc291cmNlcyl7CiAgICB0cnl7bG9jYWxTdG9yYWdlLnNldEl0ZW0oUkVTT1VSQ0VfQ0FDSEVfS0VZLEpTT04uc3RyaW5naWZ5KHtzYXZlZDpEYXRlLm5vdygpLHJlc291cmNlczpyZXNvdXJjZXMubWFwKHI9Pih7aWQ6ci5pZCx0aXRsZTpyLnRpdGxlfSkpfSkpO31jYXRjaChfKXt9CiAgfQogIGNvbnN0IHN0YXRlID0geyByZXNvdXJjZXM6IHJlYWRUaGVyYXBpc3REaXJlY3RvcnkoKSwgYmF0Y2g6IG51bGwsIHRyYW5zcG9ydDogbnVsbCwgcGVuZGluZzogbmV3IFNldCgpLCBlcnJvcjogJycsIHJldmlzaW9uOiAwLCBjaGFuZ2VzOiAwLCBzZXE6IDAsIGxhdGVzdEV2ZW50czogMCwgbGF0ZXN0UmVzb3VyY2VzOiAwIH07CiAgbGV0IHJlbmRlciA9ICgpID0+IHt9OwogIGZ1bmN0aW9uIGNsYXNzaWZ5KHJhdywgbWV0aG9kID0gJ0dFVCcpIHsKICAgIHRyeSB7CiAgICAgIGNvbnN0IHUgPSBuZXcgVVJMKHJhdywgbG9jYXRpb24uaHJlZik7CiAgICAgIGlmICh1Lm9yaWdpbiAhPT0gJ2h0dHBzOi8vYXBpLmZ5emlvbi5jeicpIHJldHVybiBudWxsOwogICAgICBpZiAobWV0aG9kLnRvVXBwZXJDYXNlKCkgIT09ICdHRVQnKSB7CiAgICAgICAgc3RhdGUuYmF0Y2ggPSBudWxsOyBzdGF0ZS5yZXZpc2lvbisrOyBzdGF0ZS5jaGFuZ2VzKys7IHJlbmRlcigpOyByZXR1cm4gbnVsbDsK",
      "ICAgICAgfQogICAgICBpZiAodS5wYXRobmFtZSA9PT0gJy92MS9jYWxlbmRhci11c2Vycy9yZXNvdXJjZXMvJykgcmV0dXJuIHsgdHlwZTogJ3Jlc291cmNlcycsIHVybDogdSB9OwogICAgICBpZiAodS5wYXRobmFtZSA9PT0gJy92MS9jYWxlbmRhci11c2Vycy9ldmVudHMvJykgcmV0dXJuIHsgdHlwZTogJ2V2ZW50cycsIHVybDogdSB9OwogICAgfSBjYXRjaCAoXykgeyAvKiBOZWpkZSBvIHNsZWRvdmFuw70gcG/FvmFkYXZlay4gKi8gfQogICAgcmV0dXJuIG51bGw7CiAgfQogIGZ1bmN0aW9uIGJlZ2luKGluZm8pIHsKICAgIGNvbnN0IHRva2VuID0gKytzdGF0ZS5zZXE7CiAgICBzdGF0ZS5wZW5kaW5nLmFkZCh0b2tlbik7IHN0YXRlLnJldmlzaW9uKys7CiAgICBpZiAoaW5mby50eXBlID09PSAnZXZlbnRzJykgeyBzdGF0ZS5sYXRlc3RFdmVudHMgPSB0b2tlbjsgc3RhdGUuYmF0Y2ggPSBudWxsOyB9CiAgICBlbHNlIHsgc3RhdGUubGF0ZXN0UmVzb3VyY2VzID0gdG9rZW47IH0KICAgIHN0YXRlLmVycm9yID0gJyc7IHJlbmRlcigpOyByZXR1cm4gdG9rZW47CiAgfQogIGZ1bmN0aW9uIGZpbmlzaChpbmZvLCB0b2tlbiwgc3RhdHVzLCBib2R5KSB7CiAgICBzdGF0ZS5wZW5kaW5nLmRlbGV0ZSh0b2tlbik7CiAgICBjb25zdCBsYXRlc3QgPSBpbmZvLnR5cGUgPT09ICdldmVudHMnID8gc3RhdGUubGF0ZXN0RXZlbnRzIDogc3RhdGUubGF0ZXN0UmVzb3VyY2VzOwogICAgaWYgKHRva2VuICE9PSBsYXRlc3QpIHsgcmVuZGVyKCk7IHJldHVybjsg",
      "fQogICAgdHJ5IHsKICAgICAgaWYgKHN0YXR1cyAhPT0gMjAwKSB0aHJvdyBFcnJvcihgTmHEjXRlbsOtICR7aW5mby50eXBlfSBzZWxoYWxvICgke3N0YXR1c30pLiBPYm5vdnRlIGthbGVuZMOhxZkuYCk7CiAgICAgIGlmIChpbmZvLnRyYW5zcG9ydCkgc3RhdGUudHJhbnNwb3J0ID0gaW5mby50cmFuc3BvcnQ7CiAgICAgIGNvbnN0IHZhbHVlcyA9IGFycmF5T2YoYm9keSk7CiAgICAgIGlmIChpbmZvLnR5cGUgPT09ICdyZXNvdXJjZXMnKSB7CiAgICAgICAgY29uc3QgaWRzID0gbmV3IFNldCgpOwogICAgICAgIHN0YXRlLnJlc291cmNlcyA9IHZhbHVlcy5tYXAociA9PiB7CiAgICAgICAgICBpZiAoIXIgfHwgdHlwZW9mIHIuaWQgIT09ICdzdHJpbmcnIHx8IGlkcy5oYXMoci5pZCkpIHRocm93IEVycm9yKCdOZXBsYXRuw70gc2V6bmFtIHRlcmFwZXV0xa8uJyk7CiAgICAgICAgICBpZHMuYWRkKHIuaWQpOwogICAgICAgICAgcmV0dXJuIHsgaWQ6IHIuaWQsIHRpdGxlOiBTdHJpbmcoci50aXRsZSB8fCAnVGVyYXBldXQnKSwgYnVzaW5lc3NIb3Vyczogci5idXNpbmVzc0hvdXJzIH07CiAgICAgICAgfSk7CiAgICAgICAgc2F2ZVRoZXJhcGlzdERpcmVjdG9yeShzdGF0ZS5yZXNvdXJjZXMpOwogICAgICB9IGVsc2UgewogICAgICAgIGlmIChbLi4uaW5mby51cmwuc2VhcmNoUGFyYW1zLmtleXMoKV0uc29tZShrID0+ICFbJ3N0YXJ0JywgJ2VuZCcsICd1c2VyX2lkcyddLmluY2x1ZGVzKGspKSkKICAgICAgICAgIHRocm93IEVycm9yKCdQb8W+YWRh",
      "dmVrIG3DoSBuZW92xJvFmWVuw6kgZmlsdHJ5LiDDmnBsbm9zdCB1ZMOhbG9zdMOtIG5lbHplIHBvdHZyZGl0LicpOwogICAgICAgIGNvbnN0IGZyb20gPSBpbnN0YW50KGluZm8udXJsLnNlYXJjaFBhcmFtcy5nZXQoJ3N0YXJ0JykpOwogICAgICAgIGNvbnN0IHRvID0gaW5zdGFudChpbmZvLnVybC5zZWFyY2hQYXJhbXMuZ2V0KCdlbmQnKSk7CiAgICAgICAgY29uc3QgaWRzID0gaW5mby51cmwuc2VhcmNoUGFyYW1zLmdldEFsbCgndXNlcl9pZHMnKTsKICAgICAgICBpZiAoIWlkcy5sZW5ndGggfHwgIShmcm9tIDwgdG8pKSB0aHJvdyBFcnJvcignUG/FvmFkYXZlayBuZXVyxI11amUgb3bEm8WZaXRlbG7DqSBvYmRvYsOtIGEgdGVyYXBldXR5LicpOwogICAgICAgIC8vIFVrbMOhZMOhbWUgcG91emUgZG9zdHVwbm9zdC4gSm3DqW5hIHBhY2llbnTFryBhbmkgcG96bsOhbWt5IG5lcMWZZWLDrXLDoW1lLgogICAgICAgIGNvbnN0IGV2ZW50cyA9IHZhbHVlcy5tYXAoZSA9PiAoeyBzdGFydDogZS5zdGFydCwgZW5kOiBlLmVuZCwgcmVzb3VyY2VJZDogZS5yZXNvdXJjZUlkLAogICAgICAgICAgcmVzb3VyY2VJZHM6IGUucmVzb3VyY2VJZHMsIGRpc3BsYXk6IGUuZGlzcGxheSwgcmVjdXJyZW5jZV9zZXR0aW5nczogZS5yZWN1cnJlbmNlX3NldHRpbmdzLAogICAgICAgICAgaXNMdW5jaDppc0x1bmNoRXZlbnQoZSksaXNUczppc1RzRXZlbnQoZSksaXNCb3JvdmFueTppc0Jvcm92YW55RXZlbnQoZSksZXh0ZW5kZWRQcm9wczogeyB1c2VyX2lkOiBlLmV4",
      "dGVuZGVkUHJvcHM/LnVzZXJfaWQsIGV2ZW50X3R5cGU6IGUuZXh0ZW5kZWRQcm9wcz8uZXZlbnRfdHlwZSB9IH0pKTsKICAgICAgICBzdGF0ZS5iYXRjaCA9IHsgZnJvbSwgdG8sIGlkcywgZXZlbnRzLCBsb2FkZWQ6IERhdGUubm93KCkgfTsKICAgICAgfQogICAgfSBjYXRjaCAoZSkgewogICAgICBzdGF0ZS5lcnJvciA9IGUubWVzc2FnZTsKICAgICAgaWYgKGluZm8udHlwZSA9PT0gJ2V2ZW50cycpIHN0YXRlLmJhdGNoID0gbnVsbDsKICAgIH0KICAgIHN0YXRlLnJldmlzaW9uKys7IHJlbmRlcigpOwogIH0KICBjb25zdCBvcmlnaW5hbEZldGNoID0gd2luZG93LmZldGNoOwogIGZ1bmN0aW9uIHRyYW5zcG9ydE9mKHJlcXVlc3QpIHsKICAgIGNvbnN0IGhlYWRlcnMgPSBuZXcgSGVhZGVycyhyZXF1ZXN0LmhlYWRlcnMpOwogICAgZm9yIChjb25zdCBuYW1lIG9mIFsnaWYtbm9uZS1tYXRjaCcsICdpZi1tb2RpZmllZC1zaW5jZScsICdyYW5nZScsICdjb250ZW50LWxlbmd0aCcsICdjb250ZW50LXR5cGUnXSkgaGVhZGVycy5kZWxldGUobmFtZSk7CiAgICByZXR1cm4geyBoZWFkZXJzLCBjcmVkZW50aWFsczogcmVxdWVzdC5jcmVkZW50aWFscyB8fCAnc2FtZS1vcmlnaW4nIH07CiAgfQogIHdpbmRvdy5mZXRjaCA9IGZ1bmN0aW9uKGlucHV0LCBpbml0KSB7CiAgICBjb25zdCBpbmZvID0gY2xhc3NpZnkodHlwZW9mIGlucHV0ID09PSAnc3RyaW5nJyB8fCBpbnB1dCBpbnN0YW5jZW9mIFVSTCA/IFN0cmluZyhpbnB1dCkgOiBpbnB1dC51cmwsCiAg",
      "ICAgIGluaXQ/Lm1ldGhvZCB8fCBpbnB1dD8ubWV0aG9kIHx8ICdHRVQnKTsKICAgIGlmICghaW5mbykgewogICAgICBsZXQgYXV0aFJlcXVlc3Q7CiAgICAgIHRyeSB7Y29uc3QgcmVxdWVzdD1uZXcgUmVxdWVzdChpbnB1dCxpbml0KTtpZihuZXcgVVJMKHJlcXVlc3QudXJsKS5vcmlnaW49PT0naHR0cHM6Ly9hcGkuZnl6aW9uLmN6JyYmcmVxdWVzdC5tZXRob2Q9PT0nR0VUJylhdXRoUmVxdWVzdD10cmFuc3BvcnRPZihyZXF1ZXN0KTt9Y2F0Y2goXyl7fQogICAgICBjb25zdCByZXN1bHQ9b3JpZ2luYWxGZXRjaC5hcHBseSh0aGlzLGFyZ3VtZW50cyk7CiAgICAgIGlmKGF1dGhSZXF1ZXN0KXJlc3VsdC50aGVuKHJlc3BvbnNlPT57aWYocmVzcG9uc2Uub2spe3N0YXRlLnRyYW5zcG9ydD1hdXRoUmVxdWVzdDtyZW5kZXIoKTt9fSwoKT0+e30pOwogICAgICByZXR1cm4gcmVzdWx0OwogICAgfQogICAgdHJ5IHsgaW5mby50cmFuc3BvcnQgPSB0cmFuc3BvcnRPZihuZXcgUmVxdWVzdChpbnB1dCwgaW5pdCkpOyB9IGNhdGNoIChfKSB7fQogICAgY29uc3QgdG9rZW4gPSBiZWdpbihpbmZvKTsKICAgIGxldCBwcm9taXNlOwogICAgdHJ5IHsgcHJvbWlzZSA9IG9yaWdpbmFsRmV0Y2guYXBwbHkodGhpcywgYXJndW1lbnRzKTsgfQogICAgY2F0Y2ggKGUpIHsgZmluaXNoKGluZm8sIHRva2VuLCAwLCBudWxsKTsgdGhyb3cgZTsgfQogICAgcmV0dXJuIHByb21pc2UudGhlbihyZXNwb25zZSA9PiB7CiAgICAgIHJlc3BvbnNlLmNsb25lKCkuanNvbigpLnRo",
      "ZW4oYm9keSA9PiBmaW5pc2goaW5mbywgdG9rZW4sIHJlc3BvbnNlLnN0YXR1cywgYm9keSksICgpID0+IGZpbmlzaChpbmZvLCB0b2tlbiwgcmVzcG9uc2Uuc3RhdHVzLCBudWxsKSk7CiAgICAgIHJldHVybiByZXNwb25zZTsKICAgIH0sIGUgPT4geyBmaW5pc2goaW5mbywgdG9rZW4sIDAsIG51bGwpOyB0aHJvdyBlOyB9KTsKICB9OwogIGNvbnN0IG9yaWdpbmFsT3BlbiA9IFhNTEh0dHBSZXF1ZXN0LnByb3RvdHlwZS5vcGVuOwogIGNvbnN0IG9yaWdpbmFsU2VuZCA9IFhNTEh0dHBSZXF1ZXN0LnByb3RvdHlwZS5zZW5kOwogIGNvbnN0IG9yaWdpbmFsU2V0SGVhZGVyID0gWE1MSHR0cFJlcXVlc3QucHJvdG90eXBlLnNldFJlcXVlc3RIZWFkZXI7CiAgY29uc3QgeGhySW5mbyA9IG5ldyBXZWFrTWFwKCk7CiAgWE1MSHR0cFJlcXVlc3QucHJvdG90eXBlLm9wZW4gPSBmdW5jdGlvbihtZXRob2QsIHVybCkgewogICAgbGV0IGluZm8gPSBjbGFzc2lmeShTdHJpbmcodXJsKSwgbWV0aG9kKTsKICAgIGlmKCFpbmZvKXt0cnl7Y29uc3QgdT1uZXcgVVJMKFN0cmluZyh1cmwpLGxvY2F0aW9uLmhyZWYpO2lmKHUub3JpZ2luPT09J2h0dHBzOi8vYXBpLmZ5emlvbi5jeicmJlN0cmluZyhtZXRob2QpLnRvVXBwZXJDYXNlKCk9PT0nR0VUJylpbmZvPXt0eXBlOidhdXRoJ307fWNhdGNoKF8pe319CiAgICBpZiAoaW5mbykgaW5mby50cmFuc3BvcnQgPSB7IGhlYWRlcnM6IG5ldyBIZWFkZXJzKCksIGNyZWRlbnRpYWxzOiAnc2FtZS1vcmlnaW4nIH07CiAgICB4",
      "aHJJbmZvLnNldCh0aGlzLCBpbmZvKTsKICAgIHJldHVybiBvcmlnaW5hbE9wZW4uYXBwbHkodGhpcywgYXJndW1lbnRzKTsKICB9OwogIFhNTEh0dHBSZXF1ZXN0LnByb3RvdHlwZS5zZXRSZXF1ZXN0SGVhZGVyID0gZnVuY3Rpb24obmFtZSwgdmFsdWUpIHsKICAgIGNvbnN0IGluZm8gPSB4aHJJbmZvLmdldCh0aGlzKTsKICAgIGlmIChpbmZvKSBpbmZvLnRyYW5zcG9ydC5oZWFkZXJzLmFwcGVuZChuYW1lLCB2YWx1ZSk7CiAgICByZXR1cm4gb3JpZ2luYWxTZXRIZWFkZXIuYXBwbHkodGhpcywgYXJndW1lbnRzKTsKICB9OwogIFhNTEh0dHBSZXF1ZXN0LnByb3RvdHlwZS5zZW5kID0gZnVuY3Rpb24oKSB7CiAgICBjb25zdCBpbmZvID0geGhySW5mby5nZXQodGhpcyk7CiAgICBpZiAoaW5mbykgewogICAgICBpbmZvLnRyYW5zcG9ydC5jcmVkZW50aWFscyA9IHRoaXMud2l0aENyZWRlbnRpYWxzID8gJ2luY2x1ZGUnIDogJ3NhbWUtb3JpZ2luJzsKICAgICAgaWYoaW5mby50eXBlPT09J2F1dGgnKXsKICAgICAgICB0aGlzLmFkZEV2ZW50TGlzdGVuZXIoJ2xvYWRlbmQnLCgpPT57aWYodGhpcy5zdGF0dXM+PTIwMCYmdGhpcy5zdGF0dXM8MzAwKXtzdGF0ZS50cmFuc3BvcnQ9aW5mby50cmFuc3BvcnQ7cmVuZGVyKCk7fX0se29uY2U6dHJ1ZX0pOwogICAgICAgIHJldHVybiBvcmlnaW5hbFNlbmQuYXBwbHkodGhpcyxhcmd1bWVudHMpOwogICAgICB9CiAgICAgIGNvbnN0IHRva2VuID0gYmVnaW4oaW5mbyk7CiAgICAgIHRoaXMuYWRkRXZlbnRMaXN0",
      "ZW5lcignbG9hZGVuZCcsICgpID0+IHsKICAgICAgICBsZXQgYm9keSA9IG51bGw7CiAgICAgICAgdHJ5IHsgYm9keSA9IHRoaXMucmVzcG9uc2VUeXBlID09PSAnanNvbicgPyB0aGlzLnJlc3BvbnNlIDogSlNPTi5wYXJzZSh0aGlzLnJlc3BvbnNlVGV4dCk7IH0gY2F0Y2ggKF8pIHt9CiAgICAgICAgZmluaXNoKGluZm8sIHRva2VuLCB0aGlzLnN0YXR1cywgYm9keSk7CiAgICAgIH0sIHsgb25jZTogdHJ1ZSB9KTsKICAgIH0KICAgIHJldHVybiBvcmlnaW5hbFNlbmQuYXBwbHkodGhpcywgYXJndW1lbnRzKTsKICB9OwogIGFzeW5jIGZ1bmN0aW9uIHJlYWRBcGkodXJsLCB0cmFuc3BvcnQsIHNpZ25hbCkgewogICAgY29uc3QgdSA9IG5ldyBVUkwodXJsKTsKICAgIGlmICh1Lm9yaWdpbiAhPT0gJ2h0dHBzOi8vYXBpLmZ5emlvbi5jeicgfHwgIVsnL3YxL2NhbGVuZGFyLXVzZXJzL2V2ZW50cy8nLCAnL3YxL2NhbGVuZGFyLXVzZXJzL3Jlc291cmNlcy8nXS5pbmNsdWRlcyh1LnBhdGhuYW1lKSkKICAgICAgdGhyb3cgRXJyb3IoJ05lcG92b2xlbsO9IHpkcm9qIGRhdC4nKTsKICAgIGNvbnN0IHJlc3BvbnNlID0gYXdhaXQgb3JpZ2luYWxGZXRjaC5jYWxsKHdpbmRvdywgdS5ocmVmLCB7IG1ldGhvZDogJ0dFVCcsIGhlYWRlcnM6IG5ldyBIZWFkZXJzKHRyYW5zcG9ydC5oZWFkZXJzKSwKICAgICAgY3JlZGVudGlhbHM6IHRyYW5zcG9ydC5jcmVkZW50aWFscywgY2FjaGU6ICduby1zdG9yZScsIHNpZ25hbCB9KTsKICAgIGlmIChyZXNwb25zZS5zdGF0",
      "dXMgPT09IDQwMSB8fCByZXNwb25zZS5zdGF0dXMgPT09IDQwMykKICAgICAgdGhyb3cgRXJyb3IoJ1DFmWlobMOhxaFlbsOtIHZ5cHLFoWVsbyBuZWJvIHDFmcOtc3R1cCBuZWJ5bCBwb3ZvbGVuLiBPYm5vdnRlIEZ5emlvbiBhIHprdXN0ZSBobGVkw6Fuw60gem5vdnUuJyk7CiAgICBpZiAocmVzcG9uc2Uuc3RhdHVzICE9PSAyMDApIHRocm93IEVycm9yKGBOYcSNw610w6Fuw60gc2VsaGFsbyAoJHtyZXNwb25zZS5zdGF0dXN9KS4gVsO9c2xlZGt5IG5lYnlseSBwb3XFvml0eS5gKTsKICAgIHJldHVybiByZXNwb25zZS5qc29uKCk7CiAgfQogIGFzeW5jIGZ1bmN0aW9uIGNsb3NlVGhlcmFwaXN0TWVudShjb21ibykgewogICAgaWYoY29tYm8uZ2V0QXR0cmlidXRlKCdhcmlhLWV4cGFuZGVkJykhPT0ndHJ1ZScpcmV0dXJuOwogICAgY29tYm8uZm9jdXMoKTsKICAgIGZvcihjb25zdCB0eXBlIG9mIFsna2V5ZG93bicsJ2tleXVwJ10pY29tYm8uZGlzcGF0Y2hFdmVudChuZXcgS2V5Ym9hcmRFdmVudCh0eXBlLHtrZXk6J0VzY2FwZScsY29kZTonRXNjYXBlJyxrZXlDb2RlOjI3LHdoaWNoOjI3LGJ1YmJsZXM6dHJ1ZX0pKTsKICAgIGF3YWl0IG5ldyBQcm9taXNlKHJlc29sdmU9PnNldFRpbWVvdXQocmVzb2x2ZSwxNTApKTsKICAgIGlmKGNvbWJvLmdldEF0dHJpYnV0ZSgnYXJpYS1leHBhbmRlZCcpPT09J3RydWUnKWZvcihjb25zdCB0eXBlIG9mIFsnbW91c2Vkb3duJywnbW91c2V1cCcsJ2NsaWNrJ10pCiAgICAgIGRvY3VtZW50LmJvZHkuZGlzcGF0",
      "Y2hFdmVudChuZXcgTW91c2VFdmVudCh0eXBlLHtidWJibGVzOnRydWUsY29tcG9zZWQ6dHJ1ZSxidXR0b246MH0pKTsKICAgIGF3YWl0IHdhaXRGb3IoKCk9PmNvbWJvLmdldEF0dHJpYnV0ZSgnYXJpYS1leHBhbmRlZCcpIT09J3RydWUnLCdOYWLDrWRrdSB0ZXJhcGV1dMWvIHNlIG5lcG9kYcWZaWxvIHphdsWZw610LicpOwogIH0KICBhc3luYyBmdW5jdGlvbiBzZXRUaGVyYXBpc3RTZWxlY3Rpb24ocmVzb3VyY2VzLCBkZXNpcmVkSWRzLCBjaGVjaywgcHJvZ3Jlc3MpIHsKICAgIGNvbnN0IG5hbWVzPW5ldyBNYXAoKSx3YW50ZWQ9bmV3IFNldChkZXNpcmVkSWRzKTsKICAgIGZvcihjb25zdCByIG9mIHJlc291cmNlcyl7CiAgICAgIGNvbnN0IG5hbWU9bm9ybWFsaXplKHIudGl0bGUpLnJlcGxhY2UoL1xzKy9nLCcgJyk7CiAgICAgIGlmKCFyLmlkfHwhbmFtZXx8bmFtZXMuaGFzKG5hbWUpKXRocm93IEVycm9yKCdTZXpuYW0gb2JzYWh1amUgbmVqZWRub3puYcSNbsOhIGptw6luYSB0ZXJhcGV1dMWvLiBWw71ixJtyIHByb3ZlxI90ZSBydcSNbsSbLicpOwogICAgICBuYW1lcy5zZXQobmFtZSxyLmlkKTsKICAgIH0KICAgIGNvbnN0IHZpc2libGU9ZT0+ZS5nZXRDbGllbnRSZWN0cygpLmxlbmd0aD4wOwogICAgY29uc3QgZmllbGRzPVsuLi5kb2N1bWVudC5xdWVyeVNlbGVjdG9yQWxsKCdsYWJlbC5xLXNlbGVjdC0tbXVsdGlwbGUnKV0uZmlsdGVyKGU9PnZpc2libGUoZSkmJgogICAgICAvXih0ZXJhcGV1dGl8dGhlcmFwaXN0cylcYi8udGVzdChu",
      "b3JtYWxpemUoZS5xdWVyeVNlbGVjdG9yKCcucS1maWVsZF9fbmF0aXZlIC5lbGxpcHNpcycpPy50ZXh0Q29udGVudCkpKTsKICAgIGlmKGZpZWxkcy5sZW5ndGghPT0xKXRocm93IEVycm9yKCdPdGV2xZlldGUgS2FsZW5kw6HFmS4gRmlsdHIgdGVyYXBldXTFryBzZSBuZXBvZGHFmWlsbyBqZWRub3puYcSNbsSbIG5hasOtdC4nKTsKICAgIGNvbnN0IGZpZWxkPWZpZWxkc1swXSxjb21ibz1maWVsZC5xdWVyeVNlbGVjdG9yKCdpbnB1dFtyb2xlPSJjb21ib2JveCJdJyk7CiAgICBpZighY29tYm8pdGhyb3cgRXJyb3IoJ0NoeWLDrSBvdmzDoWTDoW7DrSBmaWx0cnUgdGVyYXBldXTFry4nKTsKICAgIGxldCBsaXN0OwogICAgdHJ5ewogICAgICBpZihjb21iby5nZXRBdHRyaWJ1dGUoJ2FyaWEtZXhwYW5kZWQnKSE9PSd0cnVlJylmaWVsZC5xdWVyeVNlbGVjdG9yKCcucS1maWVsZF9fY29udHJvbCcpLmNsaWNrKCk7CiAgICAgIGxpc3Q9YXdhaXQgd2FpdEZvcigoKT0+e2NvbnN0IGw9ZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoY29tYm8uZ2V0QXR0cmlidXRlKCdhcmlhLWNvbnRyb2xzJykpO3JldHVybiBsJiZ2aXNpYmxlKGwpJiZsLnF1ZXJ5U2VsZWN0b3IoJ1tyb2xlPSJvcHRpb24iXScpP2w6bnVsbDt9LCdOYWLDrWRrYSB0ZXJhcGV1dMWvIHNlIG5lb3RldsWZZWxhLicpOwogICAgICBsZXQgc2Nyb2xsZXI9bnVsbDsKICAgICAgZm9yKGxldCBlPWxpc3Q7ZSYmZSE9PWRvY3VtZW50LmJvZHk7ZT1lLnBhcmVudEVsZW1lbnQpewogICAgICAgIGlmKGUu",
      "c2Nyb2xsSGVpZ2h0PmUuY2xpZW50SGVpZ2h0KzImJi8oYXV0b3xzY3JvbGx8b3ZlcmxheSkvLnRlc3QoZ2V0Q29tcHV0ZWRTdHlsZShlKS5vdmVyZmxvd1kpKXtzY3JvbGxlcj1lO2JyZWFrO30KICAgICAgfQogICAgICBjb25zdCByZWFkT3B0aW9ucz0oKT0+Wy4uLmxpc3QucXVlcnlTZWxlY3RvckFsbCgnW3JvbGU9Im9wdGlvbiJdJyldLm1hcChlbGVtZW50PT57CiAgICAgICAgY29uc3QgbmFtZT1ub3JtYWxpemUoZWxlbWVudC5xdWVyeVNlbGVjdG9yKCcucS1pdGVtX19sYWJlbCcpPy50ZXh0Q29udGVudCkucmVwbGFjZSgvXHMrL2csJyAnKSxpZD1uYW1lcy5nZXQobmFtZSksc2VsZWN0ZWQ9ZWxlbWVudC5nZXRBdHRyaWJ1dGUoJ2FyaWEtc2VsZWN0ZWQnKTsKICAgICAgICBpZighaWQpdGhyb3cgRXJyb3IoJ05hYsOtZGthIG9ic2FodWplIG5lem7DoW1vdSBwb2xvxb5rdS4gVsO9YsSbciBwcm92ZcSPdGUgcnXEjW7Emy4nKTsKICAgICAgICBpZighWyd0cnVlJywnZmFsc2UnXS5pbmNsdWRlcyhzZWxlY3RlZCkpdGhyb3cgRXJyb3IoJ05lbHplIHVyxI1pdCBzdGF2IHbDvWLEm3J1IHRlcmFwZXV0YS4nKTsKICAgICAgICByZXR1cm57ZWxlbWVudCxpZCxzZWxlY3RlZDpzZWxlY3RlZD09PSd0cnVlJyxkaXNhYmxlZDplbGVtZW50LmdldEF0dHJpYnV0ZSgnYXJpYS1kaXNhYmxlZCcpPT09J3RydWUnfTsKICAgICAgfSk7CiAgICAgIGFzeW5jIGZ1bmN0aW9uIHNjYW4odmlzaXQpewogICAgICAgIGNvbnN0IHNlZW49bmV3IFNldCgpOwogICAgICAg",
      "IGlmKHNjcm9sbGVyKXtzY3JvbGxlci5zY3JvbGxUb3A9MDtzY3JvbGxlci5kaXNwYXRjaEV2ZW50KG5ldyBFdmVudCgnc2Nyb2xsJykpO2F3YWl0IG5ldyBQcm9taXNlKHI9PnNldFRpbWVvdXQociwxMDApKTt9CiAgICAgICAgZm9yKGxldCBwYWdlPTA7cGFnZTwyNTA7cGFnZSsrKXsKICAgICAgICAgIGNoZWNrKCk7CiAgICAgICAgICBmb3IoY29uc3Qgb3B0aW9uIG9mIHJlYWRPcHRpb25zKCkpaWYoIXNlZW4uaGFzKG9wdGlvbi5pZCkpe3NlZW4uYWRkKG9wdGlvbi5pZCk7YXdhaXQgdmlzaXQob3B0aW9uKTt9CiAgICAgICAgICBpZighc2Nyb2xsZXJ8fHNjcm9sbGVyLnNjcm9sbFRvcCtzY3JvbGxlci5jbGllbnRIZWlnaHQ+PXNjcm9sbGVyLnNjcm9sbEhlaWdodC0yKXJldHVybiBzZWVuOwogICAgICAgICAgY29uc3QgYmVmb3JlPXNjcm9sbGVyLnNjcm9sbFRvcDtzY3JvbGxlci5zY3JvbGxUb3ArPU1hdGgubWF4KDEsTWF0aC5mbG9vcihzY3JvbGxlci5jbGllbnRIZWlnaHQqLjY1KSk7c2Nyb2xsZXIuZGlzcGF0Y2hFdmVudChuZXcgRXZlbnQoJ3Njcm9sbCcpKTsKICAgICAgICAgIGF3YWl0IG5ldyBQcm9taXNlKHI9PnNldFRpbWVvdXQociwxMDApKTsKICAgICAgICAgIGlmKHNjcm9sbGVyLnNjcm9sbFRvcD09PWJlZm9yZSl0aHJvdyBFcnJvcignTmVsemUgcHJvasOtdCBjZWzDvSBzZXpuYW0gdGVyYXBldXTFry4nKTsKICAgICAgICB9CiAgICAgICAgdGhyb3cgRXJyb3IoJ1Nlem5hbSB0ZXJhcGV1dMWvIGplIHDFmcOtbGnFoSBkbG91aMO9",
      "LicpOwogICAgICB9CiAgICAgIGNvbnN0IGF2YWlsYWJsZT1hd2FpdCBzY2FuKGFzeW5jIG9wdGlvbj0+ewogICAgICAgIGlmKG9wdGlvbi5kaXNhYmxlZCYmb3B0aW9uLnNlbGVjdGVkIT09d2FudGVkLmhhcyhvcHRpb24uaWQpKXRocm93IEVycm9yKCdOxJtrdGVyw6lobyB0ZXJhcGV1dGEgbmVsemUgcMWZZXBub3V0LicpOwogICAgICB9KTsKICAgICAgaWYoWy4uLndhbnRlZF0uc29tZShpZD0+IWF2YWlsYWJsZS5oYXMoaWQpKSl0aHJvdyBFcnJvcignUG/FvmFkb3ZhbsO9IHRlcmFwZXV0IGNoeWLDrSB2IGFrdHXDoWxuw61tIGZpbHRydS4gWmtvbnRyb2x1anRlIHByYWNvdmnFoXTEmy4nKTsKICAgICAgbGV0IGNoYW5nZWQ9MDsKICAgICAgYXdhaXQgc2Nhbihhc3luYyBvcHRpb249PnsKICAgICAgICBpZihvcHRpb24uc2VsZWN0ZWQ9PT13YW50ZWQuaGFzKG9wdGlvbi5pZCkpcmV0dXJuOwogICAgICAgIGNoZWNrKCk7CiAgICAgICAgY29uc3QgY3VycmVudE9wdGlvbj1yZWFkT3B0aW9ucygpLmZpbmQobz0+by5pZD09PW9wdGlvbi5pZCk7CiAgICAgICAgaWYoIWN1cnJlbnRPcHRpb24pdGhyb3cgRXJyb3IoJ1BvbG/FvmthIHRlcmFwZXV0YSB6bWl6ZWxhLiBaa29udHJvbHVqdGUgxI3DoXN0ZcSNbsO9IHbDvWLEm3IgdmUgZmlsdHJ1LicpOwogICAgICAgIGN1cnJlbnRPcHRpb24uZWxlbWVudC5jbGljaygpO2NoYW5nZWQrKztwcm9ncmVzcyhjaGFuZ2VkKTsKICAgICAgICBhd2FpdCB3YWl0Rm9yKCgpPT57CiAgICAgICAgICBjb25zdCBjdXJy",
      "ZW50PXJlYWRPcHRpb25zKCkuZmluZChvPT5vLmlkPT09b3B0aW9uLmlkKTsKICAgICAgICAgIHJldHVybiBjdXJyZW50JiZjdXJyZW50LnNlbGVjdGVkPT09d2FudGVkLmhhcyhvcHRpb24uaWQpOwogICAgICAgIH0sJ1DFmWVwbnV0w60gdGVyYXBldXRhIG5lYnlsbyBwb3R2cnplbm8uIFNlem5hbSBtxa/FvmUgYsO9dCB6bcSbbsSbbiDEjcOhc3RlxI1uxJsuJyk7CiAgICAgIH0pOwogICAgICBjb25zdCBhY3R1YWw9bmV3IFNldCgpO2F3YWl0IHNjYW4oYXN5bmMgb3B0aW9uPT57aWYob3B0aW9uLnNlbGVjdGVkKWFjdHVhbC5hZGQob3B0aW9uLmlkKTt9KTsKICAgICAgaWYoYWN0dWFsLnNpemUhPT13YW50ZWQuc2l6ZXx8Wy4uLndhbnRlZF0uc29tZShpZD0+IWFjdHVhbC5oYXMoaWQpKSl0aHJvdyBFcnJvcignVsO9YsSbciBuZW9kcG92w61kw6EgemFkw6Fuw60uIFprb250cm9sdWp0ZSBmaWx0ciB0ZXJhcGV1dMWvLicpOwogICAgICByZXR1cm4gYWN0dWFsLnNpemU7CiAgICB9ZmluYWxseXthd2FpdCBjbG9zZVRoZXJhcGlzdE1lbnUoY29tYm8pO30KICB9CiAgYXN5bmMgZnVuY3Rpb24gZW5zdXJlVGhlcmFwaXN0VmlzaWJsZShkYXRlLCByZXNvdXJjZUlkLCB0aXRsZSkgewogICAgY29uc3QgdmlzaWJsZSA9IGVsZW1lbnQgPT4gZWxlbWVudC5nZXRDbGllbnRSZWN0cygpLmxlbmd0aCA+IDA7CiAgICBjb25zdCBoYXNDb2x1bW4gPSAoKSA9PiBbLi4uZG9jdW1lbnQucXVlcnlTZWxlY3RvckFsbCgndGQuZmMtdGltZWdyaWQtY29sW2RhdGEtZGF0",
      "ZV1bZGF0YS1yZXNvdXJjZS1pZF0nKV0KICAgICAgLnNvbWUoZSA9PiBlLmRhdGFzZXQuZGF0ZSA9PT0gZGF0ZSAmJiBlLmRhdGFzZXQucmVzb3VyY2VJZCA9PT0gcmVzb3VyY2VJZCk7CiAgICBpZiAoaGFzQ29sdW1uKCkpIHJldHVybjsKICAgIGNvbnN0IGV4cGVjdGVkID0gbm9ybWFsaXplKHRpdGxlKS5yZXBsYWNlKC9ccysvZywgJyAnKTsKICAgIGlmICghZXhwZWN0ZWQgfHwgKHN0YXRlLnJlc291cmNlcyB8fCBbXSkuZmlsdGVyKHIgPT4gbm9ybWFsaXplKHIudGl0bGUpLnJlcGxhY2UoL1xzKy9nLCAnICcpID09PSBleHBlY3RlZCkubGVuZ3RoICE9PSAxKQogICAgICB0aHJvdyBFcnJvcignSm3DqW5vIHRlcmFwZXV0YSBuZW7DrSB2IHNlem5hbXUgamVkbm96bmHEjW7DqS4gVnliZXJ0ZSBqZWhvIHNsb3VwZWMgcnXEjW7Emy4nKTsKICAgIGNvbnN0IGZpZWxkcyA9IFsuLi5kb2N1bWVudC5xdWVyeVNlbGVjdG9yQWxsKCdsYWJlbC5xLXNlbGVjdC0tbXVsdGlwbGUnKV0uZmlsdGVyKGUgPT4gdmlzaWJsZShlKSAmJgogICAgICAvXih0ZXJhcGV1dGl8dGhlcmFwaXN0cylcYi8udGVzdChub3JtYWxpemUoZS5xdWVyeVNlbGVjdG9yKCcucS1maWVsZF9fbmF0aXZlIC5lbGxpcHNpcycpPy50ZXh0Q29udGVudCkpKTsKICAgIGlmIChmaWVsZHMubGVuZ3RoICE9PSAxKSB0aHJvdyBFcnJvcignRmlsdHIgdGVyYXBldXTFryBzZSBuZXBvZGHFmWlsbyBqZWRub3puYcSNbsSbIG5hasOtdC4nKTsKICAgIGNvbnN0IGZpZWxkID0gZmllbGRzWzBdLCBjb21i",
      "byA9IGZpZWxkLnF1ZXJ5U2VsZWN0b3IoJ2lucHV0W3JvbGU9ImNvbWJvYm94Il0nKTsKICAgIGlmICghY29tYm8pIHRocm93IEVycm9yKCdDaHliw60gb3Zsw6Fkw6Fuw60gZmlsdHJ1IHRlcmFwZXV0xa8uJyk7CiAgICBpZiAoY29tYm8uZ2V0QXR0cmlidXRlKCdhcmlhLWV4cGFuZGVkJykgIT09ICd0cnVlJykgZmllbGQucXVlcnlTZWxlY3RvcignLnEtZmllbGRfX2NvbnRyb2wnKS5jbGljaygpOwogICAgY29uc3QgbGlzdCA9IGF3YWl0IHdhaXRGb3IoKCkgPT4gewogICAgICBjb25zdCBjb250cm9sbGVkID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoY29tYm8uZ2V0QXR0cmlidXRlKCdhcmlhLWNvbnRyb2xzJykpOwogICAgICByZXR1cm4gY29udHJvbGxlZCAmJiB2aXNpYmxlKGNvbnRyb2xsZWQpICYmIGNvbnRyb2xsZWQucXVlcnlTZWxlY3RvcignW3JvbGU9Im9wdGlvbiJdJykgPyBjb250cm9sbGVkIDogbnVsbDsKICAgIH0sICdOYWLDrWRrYSB0ZXJhcGV1dMWvIHNlIG5lb3RldsWZZWxhLicpOwogICAgY29uc3Qgb3B0aW9ucyA9IFsuLi5saXN0LnF1ZXJ5U2VsZWN0b3JBbGwoJ1tyb2xlPSJvcHRpb24iXScpXS5maWx0ZXIoZSA9PgogICAgICBub3JtYWxpemUoZS5xdWVyeVNlbGVjdG9yKCcucS1pdGVtX19sYWJlbCcpPy50ZXh0Q29udGVudCkucmVwbGFjZSgvXHMrL2csICcgJykgPT09IGV4cGVjdGVkKTsKICAgIGlmIChvcHRpb25zLmxlbmd0aCAhPT0gMSkgdGhyb3cgRXJyb3IoJ1RlcmFwZXV0YSBuZWx6ZSB2IG5hYsOtZGNlIGplZG5v",
      "em5hxI1uxJsgdXLEjWl0IHBvZGxlIGptw6luYS4gVnliZXJ0ZSBobyBydcSNbsSbLicpOwogICAgY29uc3Qgb3B0aW9uID0gb3B0aW9uc1swXSwgc2VsZWN0ZWQgPSBvcHRpb24uZ2V0QXR0cmlidXRlKCdhcmlhLXNlbGVjdGVkJyk7CiAgICBpZiAob3B0aW9uLmdldEF0dHJpYnV0ZSgnYXJpYS1kaXNhYmxlZCcpID09PSAndHJ1ZScpIHRocm93IEVycm9yKCdUZXJhcGV1dGEgbnluw60gbmVsemUgemFwbm91dC4nKTsKICAgIGlmIChzZWxlY3RlZCA9PT0gJ2ZhbHNlJykgewogICAgICBvcHRpb24uY2xpY2soKTsKICAgICAgYXdhaXQgd2FpdEZvcigoKSA9PiBoYXNDb2x1bW4oKSB8fCBbLi4ubGlzdC5xdWVyeVNlbGVjdG9yQWxsKCdbcm9sZT0ib3B0aW9uIl0nKV0uc29tZShlID0+CiAgICAgICAgbm9ybWFsaXplKGUucXVlcnlTZWxlY3RvcignLnEtaXRlbV9fbGFiZWwnKT8udGV4dENvbnRlbnQpLnJlcGxhY2UoL1xzKy9nLCAnICcpID09PSBleHBlY3RlZCAmJiBlLmdldEF0dHJpYnV0ZSgnYXJpYS1zZWxlY3RlZCcpID09PSAndHJ1ZScpLAogICAgICAgICdaYXBudXTDrSB0ZXJhcGV1dGEgc2UgbmVwb2RhxZlpbG8gcG90dnJkaXQuJyk7CiAgICB9IGVsc2UgaWYgKHNlbGVjdGVkICE9PSAndHJ1ZScpIHRocm93IEVycm9yKCdOZXpuw6Ftw70gc3RhdiB2w71ixJtydSB0ZXJhcGV1dGEuJyk7CiAgICBpZiAoY29tYm8uZ2V0QXR0cmlidXRlKCdhcmlhLWV4cGFuZGVkJykgPT09ICd0cnVlJykgewogICAgICBjb21iby5mb2N1cygpOwogICAgICBjb21i",
      "by5kaXNwYXRjaEV2ZW50KG5ldyBLZXlib2FyZEV2ZW50KCdrZXlkb3duJywgeyBrZXk6ICdFc2NhcGUnLCBjb2RlOiAnRXNjYXBlJywga2V5Q29kZTogMjcsIHdoaWNoOiAyNywgYnViYmxlczogdHJ1ZSB9KSk7CiAgICAgIGNvbWJvLmRpc3BhdGNoRXZlbnQobmV3IEtleWJvYXJkRXZlbnQoJ2tleXVwJywgeyBrZXk6ICdFc2NhcGUnLCBjb2RlOiAnRXNjYXBlJywga2V5Q29kZTogMjcsIHdoaWNoOiAyNywgYnViYmxlczogdHJ1ZSB9KSk7CiAgICAgIGF3YWl0IG5ldyBQcm9taXNlKHJlc29sdmUgPT4gc2V0VGltZW91dChyZXNvbHZlLCAxNTApKTsKICAgICAgaWYgKGNvbWJvLmdldEF0dHJpYnV0ZSgnYXJpYS1leHBhbmRlZCcpID09PSAndHJ1ZScpIHsKICAgICAgICAvLyBLbGlrbnV0w60gbmEgc2Ftb3Ruw6kgdMSbbG8gc3Ryw6Fua3kgemF2xZllIG5hYsOtZGt1IGJleiBrbGlrbnV0w60gbmEgYnXFiGt1IGthbGVuZMOhxZllLgogICAgICAgIGRvY3VtZW50LmJvZHkuZGlzcGF0Y2hFdmVudChuZXcgTW91c2VFdmVudCgnbW91c2Vkb3duJywgeyBidWJibGVzOiB0cnVlLCBjb21wb3NlZDogdHJ1ZSwgYnV0dG9uOiAwIH0pKTsKICAgICAgICBkb2N1bWVudC5ib2R5LmRpc3BhdGNoRXZlbnQobmV3IE1vdXNlRXZlbnQoJ21vdXNldXAnLCB7IGJ1YmJsZXM6IHRydWUsIGNvbXBvc2VkOiB0cnVlLCBidXR0b246IDAgfSkpOwogICAgICAgIGRvY3VtZW50LmJvZHkuZGlzcGF0Y2hFdmVudChuZXcgTW91c2VFdmVudCgnY2xpY2snLCB7IGJ1YmJsZXM6IHRy",
      "dWUsIGNvbXBvc2VkOiB0cnVlLCBidXR0b246IDAgfSkpOwogICAgICB9CiAgICAgIGF3YWl0IHdhaXRGb3IoKCkgPT4gY29tYm8uZ2V0QXR0cmlidXRlKCdhcmlhLWV4cGFuZGVkJykgIT09ICd0cnVlJywgJ05hYsOtZGt1IHRlcmFwZXV0xa8gc2UgbmVwb2RhxZlpbG8gemF2xZnDrXQuJyk7CiAgICB9CiAgICBhd2FpdCB3YWl0Rm9yKGhhc0NvbHVtbiwgJ1RlcmFwZXV0IGJ5bCB2eWJyw6FuLCBhbGUgamVobyBzbG91cGVjIHNlIG5lb2JqZXZpbC4gWmtvbnRyb2x1anRlIHpvYnJhemVuw60ga2FsZW5kw6HFmWUuJywgMTAwMDApOwogIH0KICBhc3luYyBmdW5jdGlvbiBuYXZpZ2F0ZUNhbGVuZGFyRGF0ZShkYXRlLGNoZWNrPSgpPT57fSkgewogICAgY2hlY2soKTsKICAgIGNvbnN0IHZpc2libGUgPSBlbGVtZW50ID0+IGVsZW1lbnQuZ2V0Q2xpZW50UmVjdHMoKS5sZW5ndGggPiAwOwogICAgY29uc3QgdmlzaWJsZVBpY2tlcnMgPSAoKSA9PiBbLi4uZG9jdW1lbnQucXVlcnlTZWxlY3RvckFsbCgnLnEtZGF0ZV9fbWFpbicpXS5maWx0ZXIodmlzaWJsZSk7CiAgICBsZXQgcGlja2VycyA9IHZpc2libGVQaWNrZXJzKCk7CiAgICBpZiAocGlja2Vycy5sZW5ndGggPiAxKSB0aHJvdyBFcnJvcignSmUgb3RldsWZZW5vIHbDrWNlIHbDvWLEm3LFryBkYXRhLiBaYXbFmWV0ZSBqZSBhIHprdXN0ZSB0ZXJtw61uIHpub3Z1LicpOwogICAgaWYgKCFwaWNrZXJzLmxlbmd0aCkgewogICAgICBjb25zdCBoZWFkZXJzID0gWy4uLmRvY3VtZW50LnF1ZXJ5U2VsZWN0",
      "b3JBbGwoJy5zd2l0Y2hlcl9faGVhZGVyLmN1cnNvci1wb2ludGVyJyldLmZpbHRlcihlID0+IHZpc2libGUoZSkgJiYgL1xiXGR7NH1cYi8udGVzdChlLnRleHRDb250ZW50KSk7CiAgICAgIGlmIChoZWFkZXJzLmxlbmd0aCAhPT0gMSkgdGhyb3cgRXJyb3IoJ090ZXbFmWV0ZSBzdHLDoW5rdSBLYWxlbmTDocWZLiBPdmzDoWTDoW7DrSBkYXRhIHNlIG5lcG9kYcWZaWxvIGplZG5vem5hxI1uxJsgbmFqw610LicpOwogICAgICBoZWFkZXJzWzBdLmNsaWNrKCk7CiAgICAgIGF3YWl0IHdhaXRGb3IoKCkgPT4gdmlzaWJsZVBpY2tlcnMoKS5sZW5ndGggPT09IDEsICdWw71ixJtyIGRhdGEgc2UgbmVvdGV2xZllbC4nKTsKICAgICAgcGlja2VycyA9IHZpc2libGVQaWNrZXJzKCk7CiAgICB9CiAgICBjb25zdCBwaWNrZXIgPSBwaWNrZXJzWzBdOwogICAgYXdhaXQgY2hvb3NlUGlja2VyRGF0ZShwaWNrZXIsIGRhdGUpOwogICAgY2hlY2soKTsKICAgIGNvbnN0IGNsb3NlID0gWy4uLnBpY2tlci5xdWVyeVNlbGVjdG9yQWxsKCcucS1kYXRlX19hY3Rpb25zIGJ1dHRvbicpXS5maW5kKGIgPT4gWyd6YXZyaXQnLCAnY2xvc2UnXS5pbmNsdWRlcyhub3JtYWxpemUoYi50ZXh0Q29udGVudCkpKTsKICAgIGlmICh2aXNpYmxlKHBpY2tlcikgJiYgY2xvc2UgJiYgIWNsb3NlLmRpc2FibGVkKSBjbG9zZS5jbGljaygpOwogICAgYXdhaXQgd2FpdEZvcigoKSA9PiBbLi4uZG9jdW1lbnQucXVlcnlTZWxlY3RvckFsbCgndGQuZmMtdGltZWdyaWQtY29sW2RhdGEtZGF0",
      "ZV0sdGguZmMtY29sLWhlYWRlci1jZWxsW2RhdGEtZGF0ZV0nKV0uc29tZShlID0+IGUuZGF0YXNldC5kYXRlID09PSBkYXRlKSwKICAgICAgJ0RlbiBieWwgdnlicsOhbiwgYWxlIGplaG8gem9icmF6ZW7DrSB2IGthbGVuZMOhxZlpIHNlIG5lcG9kYcWZaWxvIHBvdHZyZGl0LiBaa29udHJvbHVqdGUgZGF0dW0gcnXEjW7Emy4nLCAxMDAwMCk7CiAgICBhd2FpdCB3YWl0Rm9yKCgpID0+ICFzdGF0ZS5wZW5kaW5nLnNpemUsICdLYWxlbmTDocWZIGplxaF0xJsgbmVuYcSNZXRsIHVkw6Fsb3N0aS4gWmtvbnRyb2x1anRlIHp2b2xlbsO9IGRlbi4nLCAxMDAwMCk7CiAgICBjaGVjaygpOwogIH0KICBhc3luYyBmdW5jdGlvbiBuYXZpZ2F0ZVRvU2xvdChzbG90LCByZXNvdXJjZUlkKSB7CiAgICBjb25zdCBkYXRlID0gcGFydHMoc2xvdC5zdGFydCkuZGF0ZTsKICAgIGF3YWl0IG5hdmlnYXRlQ2FsZW5kYXJEYXRlKGRhdGUpOwogICAgYXdhaXQgZW5zdXJlVGhlcmFwaXN0VmlzaWJsZShkYXRlLCByZXNvdXJjZUlkLCBzbG90LnRpdGxlKTsKICAgIGF3YWl0IHdhaXRGb3IoKCkgPT4gIXN0YXRlLnBlbmRpbmcuc2l6ZSwgJ0thbGVuZMOhxZkgamXFoXTEmyBuYcSNw610w6EgdWTDoWxvc3RpIHphcG51dMOpaG8gdGVyYXBldXRhLicsIDEwMDAwKTsKICAgIGNvbnN0IGNsb2NrID0gcGFydHMoc2xvdC5zdGFydCkudGltZTsKICAgIGNvbnN0IHJvd3MgPSBbLi4uZG9jdW1lbnQucXVlcnlTZWxlY3RvckFsbCgnLmZjLXRpbWVncmlkLXNsb3QtbGFuZVtkYXRhLXRp",
      "bWVdJyldOwogICAgY29uc3Qgcm93ID0gcm93cy5maWx0ZXIoZSA9PiBlLmRhdGFzZXQudGltZSA8PSBjbG9jaykuc29ydCgoYSwgYikgPT4gYi5kYXRhc2V0LnRpbWUubG9jYWxlQ29tcGFyZShhLmRhdGFzZXQudGltZSkpWzBdOwogICAgaWYgKHJvdykgcm93LnNjcm9sbEludG9WaWV3KHsgYmxvY2s6ICdjZW50ZXInLCBpbmxpbmU6ICduZWFyZXN0JywgYmVoYXZpb3I6ICdzbW9vdGgnIH0pOwogICAgY29uc3QgY29sdW1uID0gWy4uLmRvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGwoJ3RkLmZjLXRpbWVncmlkLWNvbFtkYXRhLWRhdGVdW2RhdGEtcmVzb3VyY2UtaWRdJyldLmZpbmQoZSA9PiBlLmRhdGFzZXQuZGF0ZSA9PT0gZGF0ZSAmJiBlLmRhdGFzZXQucmVzb3VyY2VJZCA9PT0gcmVzb3VyY2VJZCk7CiAgICBpZiAoY29sdW1uKSB7CiAgICAgIGNvbnN0IG9sZCA9IGNvbHVtbi5zdHlsZS5vdXRsaW5lOwogICAgICBjb2x1bW4uc3R5bGUub3V0bGluZSA9ICcycHggc29saWQgI2VkNDM3NCc7CiAgICAgIHNldFRpbWVvdXQoKCkgPT4geyBjb2x1bW4uc3R5bGUub3V0bGluZSA9IG9sZDsgfSwgNDAwMCk7CiAgICB9CiAgICByZXR1cm4gY29sdW1uID8gJ0thbGVuZMOhxZkgb3RldsWZZW4gbmEgdnlicmFuw6ltIGRuaTsgc2xvdXBlYyB0ZXJhcGV1dGEgamUgZG/EjWFzbsSbIHp2w71yYXpuxJtuLicgOgogICAgICAnS2FsZW5kw6HFmSBvdGV2xZllbiBuYSB2eWJyYW7DqW0gZG5pLiBUZXJhcGV1dCBuZW7DrSB2IGFrdHXDoWxuw61tIHpvYnJhemVuw60g",
      "4oCUIHZ5YmVydGUgamVqIHZlIGZpbHRydS4nOwogIH0KICAvLyBQxZllbm9zIHByb2LDrWjDoSBwxZllcyBza3V0ZcSNbsOpIG92bMOhZGFjw60gcHJ2a3k7IG5pa2R5IG5lb2Rlc8OtbMOhIGZvcm11bMOhxZkuCiAgY29uc3QgdmlzaXRWaXNpYmxlID0gbm9kZSA9PiAhIW5vZGUgJiYgbm9kZS5nZXRDbGllbnRSZWN0cygpLmxlbmd0aCA+IDA7CiAgZnVuY3Rpb24gdmlzaXRGaWVsZChmb3JtLCBuYW1lKSB7CiAgICBjb25zdCBtYXRjaGVzPVsuLi5mb3JtLnF1ZXJ5U2VsZWN0b3JBbGwoJ2xhYmVsLnEtZmllbGQnKV0uZmlsdGVyKGxhYmVsPT4KICAgICAgbm9ybWFsaXplKGxhYmVsLnF1ZXJ5U2VsZWN0b3IoJy5xLWZpZWxkX19iZWZvcmUgcCcpPy50ZXh0Q29udGVudCkucmVwbGFjZSgvXCovZywnJykudHJpbSgpPT09bm9ybWFsaXplKG5hbWUpKTsKICAgIGlmKG1hdGNoZXMubGVuZ3RoIT09MSl0aHJvdyBFcnJvcignUG9sZSAnK25hbWUrJyBuZW7DrSBqZWRub3puYcSNbsOpLicpOwogICAgcmV0dXJuIG1hdGNoZXNbMF07CiAgfQogIGZ1bmN0aW9uIHZpc2l0Rm9ybSgpIHsKICAgIGNvbnN0IGZvcm1zPVsuLi5kb2N1bWVudC5xdWVyeVNlbGVjdG9yQWxsKCdmb3JtLnEtZm9ybScpXS5maWx0ZXIoZm9ybT0+dmlzaXRWaXNpYmxlKGZvcm0pJiYKICAgICAgZm9ybS5xdWVyeVNlbGVjdG9yKCcuZGF0ZS10aW1lX19pbnB1dC1ncm91cCcpJiZbLi4uZm9ybS5xdWVyeVNlbGVjdG9yQWxsKCcucS1maWVsZF9fYmVmb3JlIHAnKV0uc29tZShwPT5ub3JtYWxp",
      "emUocC50ZXh0Q29udGVudCkucmVwbGFjZSgvXCovZywnJykudHJpbSgpPT09J2tsaWVudCcpKTsKICAgIGlmKGZvcm1zLmxlbmd0aD4xKXRocm93IEVycm9yKCdKZSBvdGV2xZllbm8gdsOtY2UgZm9ybXVsw6HFmcWvIG7DoXbFoXTEm3Z5LicpOwogICAgcmV0dXJuIGZvcm1zWzBdOwogIH0KICBmdW5jdGlvbiB2aXNpdElucHV0KGlucHV0LHZhbHVlKSB7CiAgICBpZighaW5wdXR8fGlucHV0LmRpc2FibGVkfHxpbnB1dC5yZWFkT25seSl0aHJvdyBFcnJvcignUG9sZSBuw6F2xaF0xJt2eSBuZWx6ZSB1cHJhdml0LicpOwogICAgaW5wdXQuZm9jdXMoKTsKICAgIE9iamVjdC5nZXRPd25Qcm9wZXJ0eURlc2NyaXB0b3IoSFRNTElucHV0RWxlbWVudC5wcm90b3R5cGUsJ3ZhbHVlJykuc2V0LmNhbGwoaW5wdXQsdmFsdWUpOwogICAgaW5wdXQuZGlzcGF0Y2hFdmVudChuZXcgRXZlbnQoJ2lucHV0Jyx7YnViYmxlczp0cnVlfSkpOwogICAgaW5wdXQuZGlzcGF0Y2hFdmVudChuZXcgRXZlbnQoJ2NoYW5nZScse2J1YmJsZXM6dHJ1ZX0pKTtpbnB1dC5ibHVyKCk7CiAgfQogIGFzeW5jIGZ1bmN0aW9uIHZpc2l0U2VsZWN0KGZpZWxkLCB0aXRsZSwgcGF0aWVudElkPW51bGwsIG1hdGNoZXNUaXRsZT1udWxsLCBtYXRjaGVzT3B0aW9uPW51bGwsIGNoZWNrPSgpPT57fSkgewogICAgY2hlY2soKTsKICAgIGNvbnN0IG1hdGNoZXNUZXh0PW1hdGNoZXNUaXRsZXx8KCh0ZXh0KT0+bm9ybWFsaXplKHRleHQpPT09bm9ybWFsaXplKHRpdGxlKSk7CiAgICBjb25zdCBj",
      "b21ibz1maWVsZC5xdWVyeVNlbGVjdG9yKCdbcm9sZT0iY29tYm9ib3giXScpOwogICAgaWYoIWNvbWJvKXRocm93IEVycm9yKCdWw71ixJtyb3bDqSBwb2xlIG5lbsOtIGRvc3R1cG7DqS4nKTsKICAgIGNvbnN0IGN1cnJlbnQ9ZmllbGQucXVlcnlTZWxlY3RvcignLnEtZmllbGRfX25hdGl2ZSAuZWxsaXBzaXMnKT8udGV4dENvbnRlbnQudHJpbSgpOwogICAgaWYoIXBhdGllbnRJZCYmIW1hdGNoZXNPcHRpb24mJm1hdGNoZXNUZXh0KGN1cnJlbnQpKXJldHVybiB0cnVlOwogICAgZmllbGQucXVlcnlTZWxlY3RvcignLnEtZmllbGRfX2NvbnRyb2wnKS5jbGljaygpOwogICAgdHJ5IHsKICAgICAgYXdhaXQgd2FpdEZvcigoKT0+e2NoZWNrKCk7cmV0dXJuIGNvbWJvLmdldEF0dHJpYnV0ZSgnYXJpYS1leHBhbmRlZCcpPT09J3RydWUnO30sJ05hYsOtZGthIHNlIG5lb3RldsWZZWxhLicpOwogICAgICBjb25zdCBtYXRjaGVzPWF3YWl0IHdhaXRGb3IoKCk9PnsKICAgICAgICBjaGVjaygpOwogICAgICAgIGxldCBsaXN0PWRvY3VtZW50LmdldEVsZW1lbnRCeUlkKGNvbWJvLmdldEF0dHJpYnV0ZSgnYXJpYS1jb250cm9scycpKTsKICAgICAgICBpZighbGlzdHx8IXZpc2l0VmlzaWJsZShsaXN0KSl7CiAgICAgICAgICBjb25zdCBsaXN0cz1bLi4uZG9jdW1lbnQucXVlcnlTZWxlY3RvckFsbCgnW3JvbGU9Imxpc3Rib3giXScpXS5maWx0ZXIodmlzaXRWaXNpYmxlKTsKICAgICAgICAgIGlmKGxpc3RzLmxlbmd0aCE9PTEpcmV0dXJuIG51bGw7CiAgICAg",
      "ICAgICBsaXN0PWxpc3RzWzBdOwogICAgICAgIH0KICAgICAgICBsZXQgb3B0aW9ucz1bLi4ubGlzdC5xdWVyeVNlbGVjdG9yQWxsKCdbcm9sZT0ib3B0aW9uIl0nKV0uZmlsdGVyKHZpc2l0VmlzaWJsZSk7CiAgICAgICAgaWYoIW9wdGlvbnMubGVuZ3RoKW9wdGlvbnM9Wy4uLmxpc3QucXVlcnlTZWxlY3RvckFsbCgnLnEtaXRlbS0tY2xpY2thYmxlJyldLmZpbHRlcih2aXNpdFZpc2libGUpOwogICAgICAgIGNvbnN0IGZvdW5kPW9wdGlvbnMuZmlsdGVyKG9wdGlvbj0+cGF0aWVudElkID8KICAgICAgICAgIG9wdGlvbi5nZXRBdHRyaWJ1dGUoJ2RhdGEtcGF0aWVudC1pZCcpPT09cGF0aWVudElkfHxbLi4ub3B0aW9uLnF1ZXJ5U2VsZWN0b3JBbGwoJ2FbaHJlZl0nKV0uc29tZShhPT5wYXRpZW50Q2FyZEtleShuZXcgVVJMKGEuaHJlZixsb2NhdGlvbi5ocmVmKS5wYXRobmFtZSk9PT1wYXRpZW50SWQpIDoKICAgICAgICAgIG1hdGNoZXNPcHRpb24/bWF0Y2hlc09wdGlvbihvcHRpb24pOm1hdGNoZXNUZXh0KG9wdGlvbi5xdWVyeVNlbGVjdG9yKCcucS1pdGVtX19sYWJlbDpub3QoLnEtaXRlbV9fbGFiZWwtLWNhcHRpb24pJyk/LnRleHRDb250ZW50fHxvcHRpb24udGV4dENvbnRlbnQpKTsKICAgICAgICBpZihmb3VuZC5sZW5ndGg+MSl0aHJvdyBFcnJvcignTmFiw61ka2Egb2JzYWh1amUgdsOtY2Ugc2hvZG7DvWNoIHBvbG/FvmVrLiBWeWJlcnRlIHBvbG/Fvmt1IHJ1xI1uxJsuJyk7CiAgICAgICAgcmV0dXJuIGZvdW5kLmxlbmd0aD09PTE/Zm91",
      "bmQ6bnVsbDsKICAgICAgfSwnUG/FvmFkb3ZhbsOhIHBvbG/FvmthIHNlIHYgbmFiw61kY2UgbmVuYcSNZXRsYSBuZWJvIG5lbsOtIGRvc3R1cG7DoS4gVnliZXJ0ZSBqZWogcnXEjW7Emy4nLDEwMDAwKTsKICAgICAgY2hlY2soKTttYXRjaGVzWzBdLmNsaWNrKCk7CiAgICAgIGF3YWl0IHdhaXRGb3IoKCk9PntjaGVjaygpO3JldHVybiBjb21iby5nZXRBdHRyaWJ1dGUoJ2FyaWEtZXhwYW5kZWQnKSE9PSd0cnVlJzt9LCdWw71ixJtyIG5lYnlsIHBvdHZyemVuLicpOwogICAgICBhd2FpdCB3YWl0Rm9yKCgpPT57Y2hlY2soKTtyZXR1cm4gcGF0aWVudElkID8gISFmaWVsZC5xdWVyeVNlbGVjdG9yKCcucS1maWVsZF9fbmF0aXZlIC5lbGxpcHNpcycpPy50ZXh0Q29udGVudC50cmltKCkgOgogICAgICAgIG1hdGNoZXNUZXh0KGZpZWxkLnF1ZXJ5U2VsZWN0b3IoJy5xLWZpZWxkX19uYXRpdmUgLmVsbGlwc2lzJyk/LnRleHRDb250ZW50KTt9LAogICAgICAgICdGb3JtdWzDocWZIG5lcG90dnJkaWwgdnlicmFub3UgcG9sb8W+a3UuJywxMDAwMCk7CiAgICAgIHJldHVybiB0cnVlOwogICAgfSBjYXRjaChlcnJvcil7aWYobWF0Y2hlc1RpdGxlKWVycm9yLm5vUmV0cnk9dHJ1ZTt0aHJvdyBlcnJvcjt9CiAgICBmaW5hbGx5IHsKICAgICAgLy8gRXNjYXBlIGEga2xpa8OhbsOtIG5hIGJvZHkgbW9ob3UgemF2xZnDrXQgY2Vsw70gZGlhbG9nIG5vdsOpIG7DoXbFoXTEm3Z5LgogICAgICAvLyBOYWLDrWRrdSB6YXbDrXLDoW1lIGplbiBqZWrDrW0gdmxhc3Ru",
      "w61tIG92bMOhZMOhbsOtbSB1dm5pdMWZIGZvcm11bMOhxZllLgogICAgICBpZihmaWVsZC5pc0Nvbm5lY3RlZCYmY29tYm8uZ2V0QXR0cmlidXRlKCdhcmlhLWV4cGFuZGVkJyk9PT0ndHJ1ZScpewogICAgICAgIGNoZWNrKCk7CiAgICAgICAgY29uc3QgY29udHJvbD1maWVsZC5xdWVyeVNlbGVjdG9yKCcucS1maWVsZF9fY29udHJvbCcpOwogICAgICAgIGlmKCFjb250cm9sKXRocm93IEVycm9yKCdOYWLDrWRrdSBuZWx6ZSBiZXpwZcSNbsSbIHphdsWZw610LiBaYXbFmWV0ZSBqaSBydcSNbsSbLicpOwogICAgICAgIGNvbnRyb2wuY2xpY2soKTsKICAgICAgICBhd2FpdCB3YWl0Rm9yKCgpPT57Y2hlY2soKTtyZXR1cm4gY29tYm8uZ2V0QXR0cmlidXRlKCdhcmlhLWV4cGFuZGVkJykhPT0ndHJ1ZSc7fSwnTmFiw61ka2EgesWvc3RhbGEgb3RldsWZZW7DoS4gWmF2xZlldGUgamkgcnXEjW7Emy4nLDIwMDApOwogICAgICB9CiAgICB9CiAgfQogIGZ1bmN0aW9uIG5ld1Zpc2l0QnV0dG9uVGV4dChidXR0b24pIHsKICAgIGNvbnN0IGV4cGxpY2l0PWJ1dHRvbi5nZXRBdHRyaWJ1dGUoJ2FyaWEtbGFiZWwnKTsKICAgIGlmKGV4cGxpY2l0KXJldHVybiBub3JtYWxpemUoZXhwbGljaXQpLnJlcGxhY2UoL15cK1xzKi8sICcnKS50cmltKCk7CiAgICBjb25zdCBjb3B5PWJ1dHRvbi5jbG9uZU5vZGUodHJ1ZSk7CiAgICBjb3B5LnF1ZXJ5U2VsZWN0b3JBbGwoJ2ksLnEtaWNvbixzdmcsLnEtZm9jdXMtaGVscGVyJykuZm9yRWFjaChub2RlPT5ub2RlLnJlbW92",
      "ZSgpKTsKICAgIHJldHVybiBub3JtYWxpemUoY29weS50ZXh0Q29udGVudCkucmVwbGFjZSgvXlwrXHMqLywgJycpLnJlcGxhY2UoL1xzKy9nLCcgJykudHJpbSgpOwogIH0KICBmdW5jdGlvbiB2aXNpdFBhdGllbnRJZChmb3JtKSB7CiAgICBjb25zdCBmaWVsZD12aXNpdEZpZWxkKGZvcm0sJ0tsaWVudCcpOwogICAgY29uc3QgaWRzPW5ldyBTZXQoWy4uLmZpZWxkLnF1ZXJ5U2VsZWN0b3JBbGwoJ1tkYXRhLXBhdGllbnQtaWRdLGFbaHJlZl0nKV0ubWFwKG5vZGU9PgogICAgICBub2RlLmdldEF0dHJpYnV0ZSgnZGF0YS1wYXRpZW50LWlkJyl8fHBhdGllbnRDYXJkS2V5KG5ldyBVUkwobm9kZS5ocmVmLGxvY2F0aW9uLmhyZWYpLnBhdGhuYW1lKSkuZmlsdGVyKEJvb2xlYW4pKTsKICAgIGlmKGlkcy5zaXplPjEpdGhyb3cgRXJyb3IoJ1RvdG/Fvm5vc3Qga2xpZW50YSB2ZSBmb3JtdWzDocWZaSBuZW7DrSBqZWRub3puYcSNbsOhLicpOwogICAgcmV0dXJuIFsuLi5pZHNdWzBdfHxudWxsOwogIH0KICBhc3luYyBmdW5jdGlvbiBvcGVuVmlzaXRGcm9tQ2FyZChwYXRpZW50SWQsIGNoZWNrPSgpPT57fSwgb25PcGVuaW5nPSgpPT57fSkgewogICAgY2hlY2soKTsKICAgIGNvbnN0IGN1cnJlbnRJZD1wYXRpZW50Q2FyZEtleShsb2NhdGlvbi5wYXRobmFtZSk7CiAgICBpZihwYXRpZW50SWQmJmN1cnJlbnRJZCE9PXBhdGllbnRJZCl0aHJvdyBFcnJvcignVGVudG8gbsOhdnJoIHBvY2jDoXrDrSB6IGppbsOpIGthcnR5IGtsaWVudGEuIE90ZXbFmWV0ZSBG",
      "eXppb24rIHogYWt0dcOhbG7DrSBrYXJ0eSBhIHZ5YmVydGUgdGVybcOtbiB6bm92dS4nKTsKICAgIGxldCBmb3JtPXZpc2l0Rm9ybSgpOwogICAgY29uc3QgZXhpc3Rpbmc9ISFmb3JtOwogICAgaWYoZXhpc3RpbmcmJighcGF0aWVudElkfHx2aXNpdFBhdGllbnRJZChmb3JtKSE9PXBhdGllbnRJZCkpdGhyb3cgRXJyb3IoJ090ZXbFmWVuw70gZm9ybXVsw6HFmSBuZWx6ZSBiZXpwZcSNbsSbIHDFmWnFmWFkaXQga2xpZW50b3ZpLiBaYXbFmWV0ZSBqZWogYSBzcHVzxaV0ZSBwxZnDrXByYXZ1IHoga2FydHkga2xpZW50YS4nKTsKICAgIGlmKCFmb3JtKXsKICAgICAgY29uc3QgYnV0dG9ucz1bLi4uZG9jdW1lbnQucXVlcnlTZWxlY3RvckFsbCgnYnV0dG9uLGEnKV0uZmlsdGVyKGJ1dHRvbj0+CiAgICAgICAgKHZpc2l0VmlzaWJsZShidXR0b24pfHxidXR0b24uaGFzQXR0cmlidXRlKCdkYXRhLWZ5emlvbi1wbHVzLWhpZGRlbi1uZXctdmlzaXQnKSkmJiFidXR0b24uY2xvc2VzdCgnZm9ybSxbcm9sZT0iZGlhbG9nIl0sLnEtZGlhbG9nJykmJiFidXR0b24uZGlzYWJsZWQmJmJ1dHRvbi5nZXRBdHRyaWJ1dGUoJ2FyaWEtZGlzYWJsZWQnKSE9PSd0cnVlJyYmCiAgICAgICAgWydub3ZhIG5hdnN0ZXZhJywnbmF2c3RldmEnXS5pbmNsdWRlcyhuZXdWaXNpdEJ1dHRvblRleHQoYnV0dG9uKSkpOwogICAgICBpZihidXR0b25zLmxlbmd0aCE9PTEpdGhyb3cgRXJyb3IoJ1RsYcSNw610a28gKyBOw6F2xaF0xJt2YSAvIE5vdsOhIG7DoXbFoXTEm3ZhIG5lYnls",
      "byBqZWRub3puYcSNbsSbIG5hbGV6ZW5vIG5hIGthcnTEmy4gT3RldsWZZXRlIGZvcm11bMOhxZkgcnXEjW7EmyBhIGtsaWtuxJt0ZSBuYSBQxZlpcHJhdml0IG7DoXbFoXTEm3Z1IHpub3Z1LicpOwogICAgICBjaGVjaygpO29uT3BlbmluZygpO2J1dHRvbnNbMF0uY2xpY2soKTsKICAgICAgZm9ybT1hd2FpdCB3YWl0Rm9yKCgpPT57Y2hlY2soKTtyZXR1cm4gdmlzaXRGb3JtKCk7fSwnRm9ybXVsw6HFmSBOb3bDoSBuw6F2xaF0xJt2YSBzZSBwbyBrbGlrbnV0w60gbmVvdGV2xZllbC4nLFRJTUVPVVRTLmZvcm0pOwogICAgfQogICAgYXdhaXQgd2FpdEZvcigoKT0+ewogICAgICBjaGVjaygpOwogICAgICBjb25zdCBsaXZlPXZpc2l0Rm9ybSgpO2lmKCFsaXZlKXJldHVybiBmYWxzZTsKICAgICAgdHJ5IHsKICAgICAgICBjb25zdCBmaWVsZHM9WydLbGllbnQnLCdUZXJhcGV1dCcsJ0TDqWxrYSAobWluLiknXS5tYXAobmFtZT0+dmlzaXRGaWVsZChsaXZlLG5hbWUpKTsKICAgICAgICBjb25zdCBpbnB1dHM9Wy4uLmxpdmUucXVlcnlTZWxlY3RvckFsbCgnLmRhdGUtdGltZV9faW5wdXQtZ3JvdXAgaW5wdXQucS1maWVsZF9fbmF0aXZlJyldOwogICAgICAgIGNvbnN0IGNvbnRyb2xzPVtmaWVsZHNbMV0ucXVlcnlTZWxlY3RvcignW3JvbGU9ImNvbWJvYm94Il0nKSxmaWVsZHNbMl0ucXVlcnlTZWxlY3RvcignaW5wdXQucS1maWVsZF9fbmF0aXZlJyksLi4uaW5wdXRzXTsKICAgICAgICBpZihpbnB1dHMubGVuZ3RoIT09Mnx8Y29udHJvbHMuc29tZShp",
      "bnB1dD0+IWlucHV0fHxpbnB1dC5kaXNhYmxlZHx8aW5wdXQuZ2V0QXR0cmlidXRlKCdhcmlhLWRpc2FibGVkJyk9PT0ndHJ1ZScpKXJldHVybiBmYWxzZTsKICAgICAgICBpZihjdXJyZW50SWQmJiFmaWVsZHNbMF0ucXVlcnlTZWxlY3RvcignLnEtZmllbGRfX25hdGl2ZSAuZWxsaXBzaXMnKT8udGV4dENvbnRlbnQudHJpbSgpKXJldHVybiBmYWxzZTsKICAgICAgICAvLyBQxZllZCB6YWjDoWplbsOtbSB6w6FwaXN1IG3Fr8W+ZSBWdWUgw7p2b2Ruw60gZm9ybXVsw6HFmSBuYWhyYWRpdCBwbyBuYcSNdGVuw60gZGF0LgogICAgICAgIGZvcm09bGl2ZTsKICAgICAgICBjb25zdCBpZD12aXNpdFBhdGllbnRJZChsaXZlKTsKICAgICAgICBpZihpZCYmaWQhPT1wYXRpZW50SWQpcmV0dXJuIGZhbHNlOwogICAgICAgIHJldHVybiB0cnVlOwogICAgICB9Y2F0Y2goXyl7cmV0dXJuIGZhbHNlO30KICAgIH0sJ0Zvcm11bMOhxZkgbmVibyBwxZllZHZ5cGxuxJtuw60ga2xpZW50YSBqZcWhdMSbIG5lbsOtIHDFmWlwcmF2ZW7DqS4gw5pkYWplIHRlcm3DrW51IG5lYnlseSB6bcSbbsSbbnkuJyxUSU1FT1VUUy5mb3JtKTsKICAgIHJldHVybiBmb3JtOwogIH0KICBhc3luYyBmdW5jdGlvbiB3YWl0Rm9yVmlzaXRTZXR0bGVkKGNoZWNrPSgpPT57fSkgewogICAgbGV0IGxhc3Q9bnVsbCxsYXN0SW5wdXRzPVtdLHNpZ25hdHVyZT0nJyxzdGFibGVTaW5jZT1EYXRlLm5vdygpOwogICAgcmV0dXJuIHdhaXRGb3IoKCk9PnsKICAgICAgY2hlY2soKTsKICAgICAgY29u",
      "c3QgZm9ybT12aXNpdEZvcm0oKTtpZighZm9ybSlyZXR1cm4gZmFsc2U7CiAgICAgIHRyeSB7CiAgICAgICAgY29uc3QgaW5wdXRzPVsuLi5mb3JtLnF1ZXJ5U2VsZWN0b3JBbGwoJy5kYXRlLXRpbWVfX2lucHV0LWdyb3VwIGlucHV0LnEtZmllbGRfX25hdGl2ZScpLHZpc2l0RmllbGQoZm9ybSwnRMOpbGthIChtaW4uKScpLnF1ZXJ5U2VsZWN0b3IoJ2lucHV0LnEtZmllbGRfX25hdGl2ZScpLHZpc2l0RmllbGQoZm9ybSwnVGVyYXBldXQnKS5xdWVyeVNlbGVjdG9yKCdbcm9sZT0iY29tYm9ib3giXScpXTsKICAgICAgICBpZihpbnB1dHMubGVuZ3RoIT09NHx8aW5wdXRzLnNvbWUoaW5wdXQ9PiFpbnB1dHx8IWlucHV0LmlzQ29ubmVjdGVkfHxpbnB1dC5kaXNhYmxlZCkpcmV0dXJuIGZhbHNlOwogICAgICAgIGNvbnN0IG5leHQ9aW5wdXRzLm1hcChpbnB1dD0+aW5wdXQudmFsdWV8fCcnKS5qb2luKCd8JykrJ3wnK1snS2xpZW50JywnU2x1xb5iYScsJ1RlcmFwZXV0JywnTcOtc3Rub3N0J10ubWFwKG5hbWU9PnZpc2l0RmllbGQoZm9ybSxuYW1lKS5xdWVyeVNlbGVjdG9yKCcucS1maWVsZF9fbmF0aXZlIC5lbGxpcHNpcycpPy50ZXh0Q29udGVudHx8JycpLmpvaW4oJ3wnKTsKICAgICAgICBpZihmb3JtIT09bGFzdHx8aW5wdXRzLnNvbWUoKGlucHV0LGkpPT5pbnB1dCE9PWxhc3RJbnB1dHNbaV0pfHxuZXh0IT09c2lnbmF0dXJlKXtsYXN0PWZvcm07bGFzdElucHV0cz1pbnB1dHM7c2lnbmF0dXJlPW5leHQ7c3RhYmxlU2luY2U9RGF0ZS5ub3coKTty",
      "ZXR1cm4gZmFsc2U7fQogICAgICAgIHJldHVybiBEYXRlLm5vdygpLXN0YWJsZVNpbmNlPj0xMDAwP2Zvcm06ZmFsc2U7CiAgICAgIH1jYXRjaChfKXtyZXR1cm4gZmFsc2U7fQogICAgfSwnRm9ybXVsw6HFmSBzZSBuZWRva29uxI1pbCBuYcSNw610YXQuIFprdXN0ZSBwxZnDrXByYXZ1IHpub3Z1LicsVElNRU9VVFMuZm9ybSk7CiAgfQogIGFzeW5jIGZ1bmN0aW9uIHJldHJ5VmlzaXRQcmVwYXJhdGlvbihhdHRlbXB0LCBjYW5SZXRyeSkgewogICAgZm9yKGxldCBudW1iZXI9MDtudW1iZXI8MztudW1iZXIrKyl7CiAgICAgIHRyeXtyZXR1cm4gYXdhaXQgYXR0ZW1wdChudW1iZXIpO30KICAgICAgY2F0Y2goZXJyb3Ipe2lmKG51bWJlcj09PTJ8fCFjYW5SZXRyeShlcnJvcikpdGhyb3cgZXJyb3I7fQogICAgfQogIH0KICBhc3luYyBmdW5jdGlvbiBzZXR0bGVWaXNpdFZhbHVlcyhjaGVja1ZhbHVlcykgewogICAgY29uc3QgZGVhZGxpbmU9RGF0ZS5ub3coKStUSU1FT1VUUy5zZXR0bGU7bGV0IHN0YWJsZVNpbmNlPURhdGUubm93KCk7CiAgICB3aGlsZShEYXRlLm5vdygpPGRlYWRsaW5lKXsKICAgICAgYXdhaXQgbmV3IFByb21pc2UocmVzb2x2ZT0+c2V0VGltZW91dChyZXNvbHZlLDEwMCkpOwogICAgICBpZighY2hlY2tWYWx1ZXMoKSlzdGFibGVTaW5jZT1EYXRlLm5vdygpOwogICAgICBlbHNlIGlmKERhdGUubm93KCktc3RhYmxlU2luY2U+PTMwMDApcmV0dXJuOwogICAgfQogICAgdGhyb3cgRXJyb3IoJ0Z5emlvbiBvcGFrb3ZhbsSbIHDFmWVw",
      "aXN1amUgZGF0dW0sIMSNYXMgbmVibyBkw6lsa3UuIMOaZGFqZSBuZWpzb3UgcG90dnJ6ZW7DqTsgemtvbnRyb2x1anRlIGZvcm11bMOhxZkgcnXEjW7Emy4nKTsKICB9CiAgZnVuY3Rpb24gc2VydmljZU5hbWVNYXRjaGVzKGFjdHVhbCwgZXhwZWN0ZWQsIGR1cmF0aW9uPW51bGwpIHsKICAgIGNvbnN0IGNsZWFuPXRleHQ9Pm5vcm1hbGl6ZSh0ZXh0KS5yZXBsYWNlKC9ccysvZywnJykucmVwbGFjZSgvWygpLl0vZywnJyk7CiAgICBjb25zdCBjYW5kaWRhdGU9Y2xlYW4oYWN0dWFsKSx0YXJnZXQ9Y2xlYW4oZXhwZWN0ZWQpLG1pbnV0ZXM9LygxNXwzMHw0NSltaW4kLy5leGVjKHRhcmdldCk/LlsxXTsKICAgIHJldHVybiBjYW5kaWRhdGU9PT10YXJnZXR8fCEhbWludXRlcyYmY2FuZGlkYXRlPT09dGFyZ2V0K21pbnV0ZXMrJ21pbid8fHRhcmdldD09PSd0ZXJhcGllJyYmWzE1LDMwXS5pbmNsdWRlcyhkdXJhdGlvbikmJmNhbmRpZGF0ZT09PSd0ZXJhcGllJytkdXJhdGlvbisnbWluJzsKICB9CiAgZnVuY3Rpb24gc2VydmljZU9wdGlvbk1hdGNoZXMob3B0aW9uLCBleHBlY3RlZCwgbWludXRlcykgewogICAgY29uc3QgbmFtZT1vcHRpb24ucXVlcnlTZWxlY3RvcignLnEtaXRlbV9fbGFiZWw6bm90KC5xLWl0ZW1fX2xhYmVsLS1jYXB0aW9uKScpPy50ZXh0Q29udGVudHx8Jyc7CiAgICBpZighc2VydmljZU5hbWVNYXRjaGVzKG5hbWUsZXhwZWN0ZWQsbWludXRlcykpcmV0dXJuIGZhbHNlOwogICAgY29uc3QgZHVyYXRpb25zPVsuLi5TdHJpbmcob3B0",
      "aW9uLnRleHRDb250ZW50fHwnJykubWF0Y2hBbGwoLyg/Ol58W15cZF0pKFxkKylccyptaW4oPzp1dCg/OmF8eSk/fHV0ZXM/KT9cYi9naSldLm1hcChtYXRjaD0+TnVtYmVyKG1hdGNoWzFdKSk7CiAgICAvLyBVIHNob2Ruw71jaCBuw6F6dsWvIGplIHJvemhvZHVqw61jw60gZMOpbGthIHYgY2Vsw6kgcG9sb8W+Y2UsIHbEjWV0bsSbIHByYXbDqWhvIHNsb3VwY2UuCiAgICByZXR1cm4gZHVyYXRpb25zLmxlbmd0aD4wJiZkdXJhdGlvbnMuZXZlcnkodmFsdWU9PnZhbHVlPT09bWludXRlcyk7CiAgfQogIGZ1bmN0aW9uIHNlcnZpY2VGb3JEdXJhdGlvbihtaW51dGVzKSB7CiAgICByZXR1cm4gKHsxNTonVGVyYXBpZScsMzA6J1RlcmFwaWUnLDQ1Oidrb21wbGV4bsOtIHRlcmFwaWUgNDVtaW4nfSlbbWludXRlc118fG51bGw7CiAgfQogIGFzeW5jIGZ1bmN0aW9uIHZlcmlmeVZpc2l0U2xvdChzbG90LCBzaWduYWwsIGNoZWNrLCBpbmNsdWRlT3ZlcnRpbWU9dHJ1ZSwgYmxvY2tpbmcpIHsKICAgIGNoZWNrKCk7CiAgICBpZighc2xvdHx8IU51bWJlci5pc0Zpbml0ZShzbG90LnN0YXJ0KXx8c2xvdC5zdGFydDw9RGF0ZS5ub3coKSl0aHJvdyBFcnJvcignVGVybcOtbiBqacW+IHphxI1hbCBuZWJvIG5lbsOtIHBsYXRuw70uIFZ5aGxlZGVqdGUgbm92w70uJyk7CiAgICBpZighc3RhdGUudHJhbnNwb3J0KXRocm93IEVycm9yKCdDaHliw60gcMWZaWhsw6HFoWVuw60uIE90ZXbFmWV0ZSBrYWxlbmTDocWZLicpOwogICAgY29uc3QgYXV0aD17aGVhZGVyczpu",
      "ZXcgSGVhZGVycyhzdGF0ZS50cmFuc3BvcnQuaGVhZGVycyksY3JlZGVudGlhbHM6c3RhdGUudHJhbnNwb3J0LmNyZWRlbnRpYWxzfTsKICAgIGNvbnN0IHJlc291cmNlcz1hcnJheU9mKGF3YWl0IHJlYWRBcGkoJ2h0dHBzOi8vYXBpLmZ5emlvbi5jei92MS9jYWxlbmRhci11c2Vycy9yZXNvdXJjZXMvJyxhdXRoLHNpZ25hbCkpO2NoZWNrKCk7CiAgICBjb25zdCByZXNvdXJjZT1yZXNvdXJjZXMuZmluZChyPT5yLmlkPT09c2xvdC5yZXNvdXJjZUlkKTsKICAgIGlmKCFyZXNvdXJjZXx8bm9ybWFsaXplKHJlc291cmNlLnRpdGxlKSE9PW5vcm1hbGl6ZShzbG90LnRpdGxlKXx8cmVzb3VyY2VzLmZpbHRlcihyPT5ub3JtYWxpemUoci50aXRsZSk9PT1ub3JtYWxpemUoc2xvdC50aXRsZSkpLmxlbmd0aCE9PTEpCiAgICAgIHRocm93IEVycm9yKCdUZXJhcGV1dGEgbmVsemUgamVkbm96bmHEjW7EmyBvdsSbxZlpdCBwb2RsZSBqbcOpbmEgYSBJRC4gVnliZXJ0ZSBqZWogcnXEjW7Emy4nKTsKICAgIGNvbnN0IGRhdGU9cGFydHMoc2xvdC5zdGFydCkuZGF0ZSx1cmw9bmV3IFVSTCgnaHR0cHM6Ly9hcGkuZnl6aW9uLmN6L3YxL2NhbGVuZGFyLXVzZXJzL2V2ZW50cy8nKTsKICAgIHVybC5zZWFyY2hQYXJhbXMuc2V0KCdzdGFydCcsbmV3IERhdGUobG9jYWxNcyhkYXRlLCcwMDowMDowMCcpKS50b0lTT1N0cmluZygpKTsKICAgIHVybC5zZWFyY2hQYXJhbXMuc2V0KCdlbmQnLG5ldyBEYXRlKGxvY2FsTXMobmV4dERheShkYXRlKSwnMDA6MDA6MDAnKSkudG9J",
      "U09TdHJpbmcoKSk7dXJsLnNlYXJjaFBhcmFtcy5hcHBlbmQoJ3VzZXJfaWRzJyxzbG90LnJlc291cmNlSWQpOwogICAgY29uc3QgZXZlbnRzPWF2YWlsYWJpbGl0eU9ubHkoYXJyYXlPZihhd2FpdCByZWFkQXBpKHVybCxhdXRoLHNpZ25hbCkpKTtjaGVjaygpOwogICAgaWYoIXByZXZpZXdNb2RlbChzbG90LHJlc291cmNlLGV2ZW50cyxEYXRlLm5vdygpLGluY2x1ZGVPdmVydGltZSxibG9ja2luZykuZnJlZSl0aHJvdyBFcnJvcignVGVybcOtbiBqacW+IG5lbsOtIHZvbG7DvS4gU3B1c8WldGUgbm92w6kgaGxlZMOhbsOtLicpOwogIH0KICBhc3luYyBmdW5jdGlvbiBwcmVwYXJlVmlzaXQoc2xvdCwgcGF0aWVudElkLCBwcm9ncmVzcz0oKT0+e30sIHNpZ25hbCwgaW5jbHVkZU92ZXJ0aW1lPXRydWUsIGJsb2NraW5nKSB7CiAgICBjb25zdCBwYXRoPWxvY2F0aW9uLnBhdGhuYW1lLGRlYWRsaW5lPURhdGUubm93KCkrVElNRU9VVFMucHJlcGFyYXRpb247CiAgICBpZighcGF0aWVudElkfHxwYXRpZW50Q2FyZEtleShwYXRoKSE9PXBhdGllbnRJZCl0aHJvdyBFcnJvcignU3B1c8WldGUgcMWZw61wcmF2dSB6IGthcnR5IHBvxb5hZG92YW7DqWhvIGtsaWVudGEuJyk7CiAgICBsZXQgYm91bmRGb3JtPW51bGwsY2xpZW50U2lnbmF0dXJlPW51bGwsY29udGV4dFBhdGg9cGF0aCxvcGVuaW5nRnJvbUNhcmQ9ZmFsc2U7CiAgICBsZXQgZm9ybSxjYW5jZWxsZWQ9ZmFsc2Usc2VydmljZUF0dGVtcHRlZD1mYWxzZSxzZXJ2aWNlU2VsZWN0ZWQ9ZmFsc2U7CiAg",
      "ICBjb25zdCByZXF1ZXN0ZWRTZXJ2aWNlPXNlcnZpY2VGb3JEdXJhdGlvbigoc2xvdC5lbmQtc2xvdC5zdGFydCkvTUlOKTsKICAgIC8vIGZvY3VzKCkvYmx1cigpIG1vaG91IHZ5dm9sYXQgZMWvdsSbcnlob2Ruw6kgY2hhbmdlIHVkw6Fsb3N0aSBpIHDFmWkgbmHFoWVtIHrDoXBpc3UuCiAgICAvLyBSdcSNbsOtIHrDoXNhaCByb3pwb3puw6F2w6FtZSBwb2RsZSB1xb5pdmF0ZWxza8OpaG8gesOhbcSbcnUgcMWZZWQgc2Ftb3Rub3Ugem3Em25vdS4KICAgIGNvbnN0IG9uRWRpdD1ldmVudD0+ewogICAgICBpZighZXZlbnQuaXNUcnVzdGVkKXJldHVybjsKICAgICAgY29uc3QgdGFyZ2V0PWV2ZW50LnRhcmdldDsKICAgICAgaWYoZXZlbnQudHlwZT09PSdwb2ludGVyZG93bid8fGV2ZW50LnR5cGU9PT0na2V5ZG93bid8fAogICAgICAgIGV2ZW50LnR5cGU9PT0nYmVmb3JlaW5wdXQnJiZ0YXJnZXQ/LmNsb3Nlc3Q/LignZm9ybS5xLWZvcm0sW3JvbGU9Imxpc3Rib3giXSwucS1tZW51JykpY2FuY2VsbGVkPXRydWU7CiAgICB9OwogICAgY29uc3QgZXZlbnRzPVsnYmVmb3JlaW5wdXQnLCdwb2ludGVyZG93bicsJ2tleWRvd24nXTsKICAgIGV2ZW50cy5mb3JFYWNoKHR5cGU9PmRvY3VtZW50LmFkZEV2ZW50TGlzdGVuZXIodHlwZSxvbkVkaXQsdHJ1ZSkpOwogICAgY29uc3QgY2hlY2s9KCk9PnsKICAgICAgaWYoY2FuY2VsbGVkfHxzaWduYWw/LmFib3J0ZWQpdGhyb3cgRXJyb3IoJ1DFmcOtcHJhdmEgcMWZZXJ1xaFlbmEgdcW+aXZhdGVsZW0uJyk7CiAg",
      "ICAgIGlmKERhdGUubm93KCk+PWRlYWRsaW5lKXRocm93IEVycm9yKCdWeXByxaFlbCBjZWxrb3bDvSBsaW1pdCBwxZnDrXByYXZ5ICgxMjAgc2VrdW5kKS4nKTsKICAgICAgY29uc3QgY3VycmVudFBhdGllbnQ9cGF0aWVudENhcmRLZXkobG9jYXRpb24ucGF0aG5hbWUpOwogICAgICBpZihjdXJyZW50UGF0aWVudCYmY3VycmVudFBhdGllbnQhPT1wYXRpZW50SWQpdGhyb3cgRXJyb3IoJ090ZXbFmWVsYSBzZSBrYXJ0YSBqaW7DqWhvIGtsaWVudGEuIFDFmcOtcHJhdmEgYnlsYSB6YXN0YXZlbmEuJyk7CiAgICAgIGlmKG9wZW5pbmdGcm9tQ2FyZCYmbG9jYXRpb24ucGF0aG5hbWUhPT1jb250ZXh0UGF0aCYmCiAgICAgICAgKGN1cnJlbnRQYXRpZW50IT09cGF0aWVudElkfHwhL1wvbmV3XC8/JC8udGVzdChsb2NhdGlvbi5wYXRobmFtZSkpKXRocm93IEVycm9yKCdPdGV2xZllbGEgc2UgbmVvxI1la8OhdmFuw6Egc3Ryw6Fua2EgbcOtc3RvIG5vdsOpIG7DoXbFoXTEm3Z5LicpOwogICAgICBjb25zdCBxdWVyeVBhdGllbnQ9bmV3IFVSTFNlYXJjaFBhcmFtcyhsb2NhdGlvbi5zZWFyY2h8fCcnKS5nZXQoJ3BhdGllbnRJZCcpOwogICAgICBpZihxdWVyeVBhdGllbnQmJnF1ZXJ5UGF0aWVudCE9PXBhdGllbnRJZCl0aHJvdyBFcnJvcignRm9ybXVsw6HFmSB2IGFkcmVzZSBvZGthenVqZSBuYSBqaW7DqWhvIGtsaWVudGEuJyk7CiAgICAgIC8vIFZsYXN0bsOtIG90ZXbFmWVuw60gbm92w6kgbsOhdsWhdMSbdnkgbcWvxb5lIHDFmWVqw610IHoga2FydHkg",
      "bmEgamlub3UgYWRyZXN1LgogICAgICAvLyBQxZllY2hvZCBwb3ZvbHVqZW1lIHBvdXplIG1lemkgbmHFocOtbSBrbGlrbnV0w61tIGEgdXN0w6FsZW7DrW0gZm9ybXVsw6HFmWUuCiAgICAgIGlmKCFvcGVuaW5nRnJvbUNhcmQmJmxvY2F0aW9uLnBhdGhuYW1lIT09Y29udGV4dFBhdGgpdGhyb3cgRXJyb3IoJ1N0csOhbmthIHNlIGLEm2hlbSBwxZnDrXByYXZ5IHptxJtuaWxhLiBTcHVzxaV0ZSBwxZnDrXByYXZ1IHpub3Z1LicpOwogICAgICBpZihib3VuZEZvcm0pewogICAgICAgIGlmKHZpc2l0Rm9ybSgpIT09Ym91bmRGb3JtfHwhYm91bmRGb3JtLmlzQ29ubmVjdGVkKXRocm93IEVycm9yKCdGb3JtdWzDocWZIGJ5bCB6YXbFmWVuIG5lYm8gbmFocmF6ZW4uJyk7CiAgICAgICAgY29uc3QgaWQ9dmlzaXRQYXRpZW50SWQoYm91bmRGb3JtKSxuYW1lPXZpc2l0RmllbGQoYm91bmRGb3JtLCdLbGllbnQnKS5xdWVyeVNlbGVjdG9yKCcucS1maWVsZF9fbmF0aXZlIC5lbGxpcHNpcycpPy50ZXh0Q29udGVudC50cmltKCk7CiAgICAgICAgaWYoaWQmJmlkIT09cGF0aWVudElkfHxuYW1lIT09Y2xpZW50U2lnbmF0dXJlKXRocm93IEVycm9yKCdLbGllbnQgdmUgZm9ybXVsw6HFmWkgc2Ugem3Em25pbC4nKTsKICAgICAgfQogICAgfTsKICAgIHRyeSB7CiAgICAgIHByb2dyZXNzKCdPdsSbxZl1amkgYWt0dcOhbG7DrSBkb3N0dXBub3N0IHRlcm3DrW514oCmJyk7CiAgICAgIGF3YWl0IHZlcmlmeVZpc2l0U2xvdChzbG90LHNpZ25hbCxjaGVjayxpbmNsdWRl",
      "T3ZlcnRpbWUsYmxvY2tpbmcpO2NoZWNrKCk7CiAgICAgIHByb2dyZXNzKCdPdGV2w61yw6FtIGZvcm11bMOhxZkgbsOhdsWhdMSbdnnigKYnKTsKICAgICAgYXdhaXQgb3BlblZpc2l0RnJvbUNhcmQocGF0aWVudElkLGNoZWNrLCgpPT57b3BlbmluZ0Zyb21DYXJkPXRydWU7fSk7CiAgICAgIHByb2dyZXNzKCfEjGVrw6FtIG5hIGRva29uxI1lbsOtIG5hxI3DrXTDoW7DrSBmb3JtdWzDocWZZeKApicpOwogICAgICAvLyBUb3Rvxb5ub3N0IERPTSB1emx1IGEga2xpZW50YSB1emFta25lbWUgYcW+IHBvIGRva29uxI1lbsOtIMO6dm9kbsOtaG8gcMWZZWtyZXNsZW7DrS4KICAgICAgYm91bmRGb3JtPWF3YWl0IHdhaXRGb3JWaXNpdFNldHRsZWQoY2hlY2spOwogICAgICBjbGllbnRTaWduYXR1cmU9dmlzaXRGaWVsZChib3VuZEZvcm0sJ0tsaWVudCcpLnF1ZXJ5U2VsZWN0b3IoJy5xLWZpZWxkX19uYXRpdmUgLmVsbGlwc2lzJyk/LnRleHRDb250ZW50LnRyaW0oKTsKICAgICAgaWYoIWNsaWVudFNpZ25hdHVyZSl0aHJvdyBFcnJvcignRnl6aW9uIGRvc3VkIG5lcMWZZWR2eXBsbmlsIGtsaWVudGEuIFphdsWZZXRlIGZvcm11bMOhxZkgYSB6a3VzdGUgcMWZw61wcmF2dSB6bm92dS4nKTsKICAgICAgY29udGV4dFBhdGg9bG9jYXRpb24ucGF0aG5hbWU7b3BlbmluZ0Zyb21DYXJkPWZhbHNlOwogICAgICBjaGVjaygpOwogICAgICBhd2FpdCByZXRyeVZpc2l0UHJlcGFyYXRpb24oYXN5bmMoKT0+ewogICAgICAgIGNoZWNrKCk7Zm9ybT1hd2FpdCB3YWl0",
      "Rm9yVmlzaXRTZXR0bGVkKGNoZWNrKTsKICAgIGlmKHJlcXVlc3RlZFNlcnZpY2UmJiFzZXJ2aWNlQXR0ZW1wdGVkKXsKICAgICAgc2VydmljZUF0dGVtcHRlZD10cnVlO3Byb2dyZXNzKCdWeWLDrXLDoW0gc2x1xb5idSAnK3JlcXVlc3RlZFNlcnZpY2UrJ+KApicpOwogICAgICB0cnl7c2VydmljZVNlbGVjdGVkPWF3YWl0IHZpc2l0U2VsZWN0KHZpc2l0RmllbGQoZm9ybSwnU2x1xb5iYScpLHJlcXVlc3RlZFNlcnZpY2UsbnVsbCx0ZXh0PT5zZXJ2aWNlTmFtZU1hdGNoZXModGV4dCxyZXF1ZXN0ZWRTZXJ2aWNlLChzbG90LmVuZC1zbG90LnN0YXJ0KS9NSU4pLG9wdGlvbj0+c2VydmljZU9wdGlvbk1hdGNoZXMob3B0aW9uLHJlcXVlc3RlZFNlcnZpY2UsKHNsb3QuZW5kLXNsb3Quc3RhcnQpL01JTiksY2hlY2spO30KICAgICAgY2F0Y2goZXJyb3Ipe2NoZWNrKCk7cHJvZ3Jlc3MoJ1NsdcW+YnUgc2UgbmVwb2RhxZlpbG8gdnlicmF0LiBQb2tyYcSNdWppIHYgZG9wbG7Em27DrSB0ZXJtw61udeKApicpO30KICAgICAgY2hlY2soKTtmb3JtPWF3YWl0IHdhaXRGb3JWaXNpdFNldHRsZWQoY2hlY2spOwogICAgfQogICAgcHJvZ3Jlc3MoJ0RvcGzFiHVqaSB0ZXJhcGV1dGEsIGTDqWxrdSwgZGF0dW0gYSDEjWFz4oCmJyk7CiAgICBjb25zdCB0aGVyYXBpc3Q9dmlzaXRGaWVsZChmb3JtLCdUZXJhcGV1dCcpOwogICAgaWYoIWF3YWl0IHZpc2l0U2VsZWN0KHRoZXJhcGlzdCxzbG90LnRpdGxlLG51bGwsbnVsbCxudWxsLGNoZWNrKSl0aHJvdyBFcnJvcign",
      "VGVyYXBldXQgbmVieWwgamVkbm96bmHEjW7EmyBuYWxlemVuIHYgbmFiw61kY2UuIFZ5YmVydGUgamVqIHJ1xI1uxJsuJyk7CiAgICBjaGVjaygpO2Zvcm09YXdhaXQgd2FpdEZvclZpc2l0U2V0dGxlZChjaGVjayk7CiAgICBjb25zdCBkdXJhdGlvbj1TdHJpbmcoKHNsb3QuZW5kLXNsb3Quc3RhcnQpL01JTik7CiAgICB2aXNpdElucHV0KHZpc2l0RmllbGQoZm9ybSwnRMOpbGthIChtaW4uKScpLnF1ZXJ5U2VsZWN0b3IoJ2lucHV0LnEtZmllbGRfX25hdGl2ZScpLGR1cmF0aW9uKTsKICAgIC8vIFNsdcW+YmEgYSBkw6lsa2EgbW9ob3UgdmUgVnVlIHNwdXN0aXQgcMWZZXBvxI1ldCDEjWFzdS4gxIxhcyB6YXBpc3VqZW1lIGHFviBwbyBuxJttLgogICAgZm9ybT1hd2FpdCB3YWl0Rm9yVmlzaXRTZXR0bGVkKGNoZWNrKTsKICAgIGNvbnN0IHtkYXRlLHRpbWV9PXBhcnRzKHNsb3Quc3RhcnQpLFt5LG0sZF09ZGF0ZS5zcGxpdCgnLScpOwogICAgZnVuY3Rpb24gY3VycmVudElucHV0cygpewogICAgICBjb25zdCBsaXZlPXZpc2l0Rm9ybSgpO2lmKCFsaXZlKXRocm93IEVycm9yKCdGb3JtdWzDocWZIGJ5bCBixJtoZW0gcMWZw61wcmF2eSB6YXbFmWVuLicpOwogICAgICBjb25zdCBpbnB1dHM9Wy4uLmxpdmUucXVlcnlTZWxlY3RvckFsbCgnLmRhdGUtdGltZV9faW5wdXQtZ3JvdXAgaW5wdXQucS1maWVsZF9fbmF0aXZlJyldOwogICAgICBpZihpbnB1dHMubGVuZ3RoIT09Mil0aHJvdyBFcnJvcignRGF0dW0gYSDEjWFzIG5lbWFqw60gb8SNZWvDoXZh",
      "bm91IHN0cnVrdHVydS4nKTsKICAgICAgZm9ybT1saXZlO3JldHVybiBpbnB1dHM7CiAgICB9CiAgICBjb25zdCBvbGQ9Y3VycmVudElucHV0cygpWzBdLnZhbHVlOwogICAgY29uc3QgZGF0ZVZhbHVlPS9eXGR7NH0tXGR7Mn0tXGR7Mn0kLy50ZXN0KG9sZCk/ZGF0ZToKICAgICAgL15cZHsyfVwuXGR7Mn1cLlxkezR9JC8udGVzdChvbGQpP2Ake2R9LiR7bX0uJHt5fWA6YCR7TnVtYmVyKGQpfS4gJHtOdW1iZXIobSl9LiAke3l9YDsKICAgIHZpc2l0SW5wdXQoY3VycmVudElucHV0cygpWzBdLGRhdGVWYWx1ZSk7CiAgICBhd2FpdCBuZXcgUHJvbWlzZShyZXNvbHZlPT5zZXRUaW1lb3V0KHJlc29sdmUsMjUwKSk7Y2hlY2soKTsKICAgIHZpc2l0SW5wdXQoY3VycmVudElucHV0cygpWzFdLHRpbWUuc2xpY2UoMCw1KSk7CiAgICAvLyBQb3R2cnplbsOtIHZ5xb5hZHVqZSAzIHNla3VuZHkgYmV6ZSB6bcSbbnkuIFBvemRuw60gcMWZZXBpcyBzbHXFvmJ5IG9wcmF2w61tZSBhdXRvbWF0aWNreS4KICAgIGF3YWl0IHNldHRsZVZpc2l0VmFsdWVzKCgpPT57CiAgICAgIGNoZWNrKCk7Y29uc3QgaW5wdXRzPWN1cnJlbnRJbnB1dHMoKTsKICAgICAgaWYoc2VydmljZVNlbGVjdGVkJiYhc2VydmljZU5hbWVNYXRjaGVzKHZpc2l0RmllbGQoZm9ybSwnU2x1xb5iYScpLnF1ZXJ5U2VsZWN0b3IoJy5xLWZpZWxkX19uYXRpdmUgLmVsbGlwc2lzJyk/LnRleHRDb250ZW50LHJlcXVlc3RlZFNlcnZpY2UsKHNsb3QuZW5kLXNsb3Quc3RhcnQpL01JTikpc2VydmljZVNl",
      "bGVjdGVkPWZhbHNlOwogICAgICBpZihub3JtYWxpemUodmlzaXRGaWVsZChmb3JtLCdUZXJhcGV1dCcpLnF1ZXJ5U2VsZWN0b3IoJy5xLWZpZWxkX19uYXRpdmUgLmVsbGlwc2lzJyk/LnRleHRDb250ZW50KSE9PW5vcm1hbGl6ZShzbG90LnRpdGxlKSl0aHJvdyBFcnJvcignRm9ybXVsw6HFmSB6bcSbbmlsIHRlcmFwZXV0YS4nKTsKICAgICAgbGV0IGNoYW5nZWQ9ZmFsc2U7CiAgICAgIGNvbnN0IGxlbmd0aD12aXNpdEZpZWxkKGZvcm0sJ0TDqWxrYSAobWluLiknKS5xdWVyeVNlbGVjdG9yKCdpbnB1dC5xLWZpZWxkX19uYXRpdmUnKTsKICAgICAgaWYoTnVtYmVyKGxlbmd0aC52YWx1ZSkhPT1OdW1iZXIoZHVyYXRpb24pKXt2aXNpdElucHV0KGxlbmd0aCxkdXJhdGlvbik7Y2hhbmdlZD10cnVlO30KICAgICAgaWYoaW5wdXRzWzBdLnZhbHVlIT09ZGF0ZVZhbHVlKXt2aXNpdElucHV0KGlucHV0c1swXSxkYXRlVmFsdWUpO2NoYW5nZWQ9dHJ1ZTt9CiAgICAgIGlmKGlucHV0c1sxXS52YWx1ZSE9PXRpbWUuc2xpY2UoMCw1KSl7dmlzaXRJbnB1dChpbnB1dHNbMV0sdGltZS5zbGljZSgwLDUpKTtjaGFuZ2VkPXRydWU7fQogICAgICByZXR1cm4gIWNoYW5nZWQ7CiAgICB9KTsKICAgICAgfSxlcnJvcj0+IWVycm9yLm5vUmV0cnkmJiFjYW5jZWxsZWQmJiEhdmlzaXRGb3JtKCkmJiEvdsOtY2V8bmVqZWRub3puYcSNfHJ1xI1uw60gw7pwcmF2Ly50ZXN0KGVycm9yLm1lc3NhZ2UpKTsKICAgIC8vIFBvbW9jbsOpIFBPU1QgcG/FvmFkYXZreSBmb3JtdWzD",
      "ocWZZSB0YWvDqSBtxJtuw60gc3RhdGUuY2hhbmdlcy4gRG9zdHVwbm9zdCBwcm90bwogICAgLy8gcG90dnJ6dWplbWUgxI1lcnN0dsO9bSDEjXRlbsOtbSBtw61zdG8gesOhbcSbbnkga2HFvmTDqWhvIFBPU1QgemEgem3Em251IGthbGVuZMOhxZllLgogICAgY29uc3QgdmFsdWVTaWduYXR1cmU9KCk9PkpTT04uc3RyaW5naWZ5KFsKICAgICAgLi4uWy4uLmZvcm0ucXVlcnlTZWxlY3RvckFsbCgnLmRhdGUtdGltZV9faW5wdXQtZ3JvdXAgaW5wdXQucS1maWVsZF9fbmF0aXZlJyldLm1hcChpbnB1dD0+aW5wdXQudmFsdWUpLAogICAgICB2aXNpdEZpZWxkKGZvcm0sJ0TDqWxrYSAobWluLiknKS5xdWVyeVNlbGVjdG9yKCdpbnB1dC5xLWZpZWxkX19uYXRpdmUnKT8udmFsdWUsCiAgICAgIC4uLlsnS2xpZW50JywnU2x1xb5iYScsJ1RlcmFwZXV0JywnTcOtc3Rub3N0J10ubWFwKG5hbWU9PnZpc2l0RmllbGQoZm9ybSxuYW1lKS5xdWVyeVNlbGVjdG9yKCcucS1maWVsZF9fbmF0aXZlIC5lbGxpcHNpcycpPy50ZXh0Q29udGVudHx8JycpCiAgICBdKTsKICAgIGNoZWNrKCk7Y29uc3QgY29uZmlybWVkVmFsdWVzPXZhbHVlU2lnbmF0dXJlKCk7CiAgICBwcm9ncmVzcygnWm5vdnUgb3bEm8WZdWppIGRvc3R1cG5vc3QgcMWZaXByYXZlbsOpaG8gdGVybcOtbnXigKYnKTsKICAgIGF3YWl0IHZlcmlmeVZpc2l0U2xvdChzbG90LHNpZ25hbCxjaGVjayxpbmNsdWRlT3ZlcnRpbWUsYmxvY2tpbmcpO2NoZWNrKCk7CiAgICBpZih2YWx1ZVNpZ25hdHVyZSgpIT09",
      "Y29uZmlybWVkVmFsdWVzKXRocm93IEVycm9yKCfDmmRhamUgZm9ybXVsw6HFmWUgc2UgYsSbaGVtIHrDoXbEm3JlxI1uw6lobyBvdsSbxZllbsOtIHptxJtuaWx5LiBaa29udHJvbHVqdGUgamUgYSBzcHVzxaV0ZSBwxZnDrXByYXZ1IHpub3Z1LicpOwogICAgY29uc3QgY2xpZW50PXZpc2l0RmllbGQoZm9ybSwnS2xpZW50JykucXVlcnlTZWxlY3RvcignLnEtZmllbGRfX25hdGl2ZSAuZWxsaXBzaXMnKT8udGV4dENvbnRlbnQudHJpbSgpOwogICAgcmV0dXJuICdQxZllZHZ5cGxuxJtubyBkYXR1bSwgxI1hcywgZMOpbGthIGEgdGVyYXBldXQuICcrKGNsaWVudD8nS2xpZW50IHDFmWVkdnlwbG7Em27DvSBGeXppb25lbSB6xa9zdGFsIHphY2hvdmFuw70uJzonS2xpZW50IG5lbsOtIHZ5YnJhbsO9IOKAlCBkb3BsxYh0ZSBqZWogbmVibyBvdGV2xZlldGUgbsOhdsWhdMSbdnUgeiBrYXJ0eSBrbGllbnRhLicpKyhzZXJ2aWNlU2VsZWN0ZWQ/JyBTbHXFvmJhOiAnK3JlcXVlc3RlZFNlcnZpY2UrJy4nOicgUE9aT1I6IHNsdcW+YmEgbmVuw60gYXV0b21hdGlja3kgb3bEm8WZZW7DoSDigJQgdnliZXJ0ZSBqaSBydcSNbsSbIGEgemtvbnRyb2x1anRlIHBvdG9tIMSNYXMgaSBkw6lsa3UuJykrJyBaa29udHJvbHVqdGUgbcOtc3Rub3N0IGEgdsWhZWNobnkgw7pkYWplLiBOw6F2xaF0xJt2YSBuZW7DrSB1bG/FvmVuw6EuJzsKICAgIH0gZmluYWxseSB7ZXZlbnRzLmZvckVhY2godHlwZT0+ZG9jdW1lbnQucmVtb3ZlRXZlbnRMaXN0ZW5lcih0eXBlLG9uRWRp",
      "dCx0cnVlKSk7fQogIH0KICBmdW5jdGlvbiBtb3VudCgpIHsKICAgIGNvbnN0IGhvc3QgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KCdkaXYnKTsKICAgIGRvY3VtZW50LmRvY3VtZW50RWxlbWVudC5hcHBlbmQoaG9zdCk7CiAgICBjb25zdCByb290ID0gaG9zdC5hdHRhY2hTaGFkb3coeyBtb2RlOiAnb3BlbicgfSk7CiAgICByb290LmlubmVySFRNTCA9IGA8c3R5bGU+CiAgICAgIDpob3N0e2FsbDppbml0aWFsO2ZvbnQtZmFtaWx5OkFyaWFsLHNhbnMtc2VyaWY7Y29sb3I6IzIwMjMyYTtmb250LXNpemU6MTRweH0KICAgICAgI2FjdGl2aXR5e3Bvc2l0aW9uOnN0aWNreTtib3R0b206MDtoZWlnaHQ6M3B4O21hcmdpbjoxMnB4IDAgMDt6LWluZGV4OjE7Ym9yZGVyLXJhZGl1czozcHg7YmFja2dyb3VuZDojZWQ0Mzc0MjU7cG9pbnRlci1ldmVudHM6bm9uZTtvdmVyZmxvdzpoaWRkZW59CiAgICAgICNhY3Rpdml0eSBzcGFue2Rpc3BsYXk6YmxvY2s7d2lkdGg6MzUlO2hlaWdodDoxMDAlO2JhY2tncm91bmQ6I2VkNDM3NDtvcGFjaXR5OjB9CiAgICAgICNhY3Rpdml0eVtkYXRhLWFjdGl2ZT0idHJ1ZSJdIHNwYW57b3BhY2l0eToxO2FuaW1hdGlvbjpmeXppb24tcHJvZ3Jlc3MgMS4zcyBlYXNlLWluLW91dCBpbmZpbml0ZX0KICAgICAgQGtleWZyYW1lcyBmeXppb24tcHJvZ3Jlc3N7ZnJvbXt0cmFuc2Zvcm06dHJhbnNsYXRlWCgtMTEwJSl9dG97dHJhbnNmb3JtOnRyYW5zbGF0ZVgoMzk1JSl9fQogICAgICBAbWVkaWEocHJlZmVycy1yZWR1Y2VkLW1v",
      "dGlvbjpyZWR1Y2UpeyNhY3Rpdml0eVtkYXRhLWFjdGl2ZT0idHJ1ZSJdIHNwYW57YW5pbWF0aW9uOm5vbmU7d2lkdGg6MTAwJX19CiAgICAgICp7Ym94LXNpemluZzpib3JkZXItYm94fWJ1dHRvbixpbnB1dCxzZWxlY3R7Zm9udDppbmhlcml0fWJ1dHRvbntjdXJzb3I6cG9pbnRlcn0KICAgICAgI3dpZGdldHtwb3NpdGlvbjpmaXhlZDtib3R0b206MjBweDtsZWZ0OjIwcHg7ei1pbmRleDoyMTQ3NDgzNjQ2O2Rpc3BsYXk6ZmxleDtmbGV4LWRpcmVjdGlvbjpjb2x1bW4tcmV2ZXJzZTthbGlnbi1pdGVtczpmbGV4LXN0YXJ0O2dhcDo4cHg7d2lkdGg6bWF4LWNvbnRlbnQ7bWF4LXdpZHRoOmNhbGMoMTAwdncgLSAxNnB4KX0KICAgICAgI3RvZ2dsZXtiYWNrZ3JvdW5kOiNlZDQzNzQ7Y29sb3I6d2hpdGU7Ym9yZGVyOjA7Ym9yZGVyLXJhZGl1czo5cHg7cGFkZGluZzoxMnB4IDE2cHg7Ym94LXNoYWRvdzowIDJweCAxMnB4ICMwMDAzfQogICAgICAjcGFuZWx7YmFja2dyb3VuZDp3aGl0ZTtib3JkZXI6MXB4IHNvbGlkICNkZGQ7Ym9yZGVyLXJhZGl1czoxMnB4O3dpZHRoOm1pbig0MjBweCxjYWxjKDEwMHZ3IC0gMTZweCkpO21heC1oZWlnaHQ6bWluKDgwdmgsY2FsYygxMDB2aCAtIDgwcHgpKTtvdmVyZmxvdzphdXRvO3BhZGRpbmc6MThweDtib3gtc2hhZG93OjAgOHB4IDMycHggIzAwMDN9CiAgICAgIFtoaWRkZW5de2Rpc3BsYXk6bm9uZSFpbXBvcnRhbnR9aDJ7Zm9udC1zaXplOjE4cHg7bWFyZ2luOjAgMCAxMnB4fXB7bGluZS1oZWlnaHQ6MS40NTtt",
      "YXJnaW46MTBweCAwfWxhYmVse2Rpc3BsYXk6YmxvY2s7bWFyZ2luOjEycHggMCA1cHh9CiAgICAgIHNlbGVjdCxpbnB1dHt3aWR0aDoxMDAlO3BhZGRpbmc6OXB4O2JvcmRlcjoxcHggc29saWQgI2NjYztib3JkZXItcmFkaXVzOjZweDtiYWNrZ3JvdW5kOndoaXRlO2NvbG9yOiMyMDIzMmF9CiAgICAgICNzZWFyY2h7d2lkdGg6MTAwJTtwYWRkaW5nOjExcHg7bWFyZ2luLXRvcDoxNHB4O2JhY2tncm91bmQ6I2VkNDM3NDtjb2xvcjp3aGl0ZTtib3JkZXI6MDtib3JkZXItcmFkaXVzOjZweH0KICAgICAgYnV0dG9uOmRpc2FibGVke29wYWNpdHk6LjU7Y3Vyc29yOmRlZmF1bHR9Lm11dGVke2NvbG9yOiM2NjY7Zm9udC1zaXplOjEycHh9I3N0YXR1c3t3aGl0ZS1zcGFjZTpwcmUtbGluZX0jcmVzdWx0c3twYWRkaW5nOjA7bGlzdC1zdHlsZTpub25lfWxpe3BhZGRpbmc6OXB4IDA7Ym9yZGVyLWJvdHRvbToxcHggc29saWQgI2VlZX0KICAgICAgI2Nsb3Nle2JvcmRlcjowO2JhY2tncm91bmQ6bm9uZTtmb250LXNpemU6MjBweH1zdHJvbmd7Zm9udC13ZWlnaHQ6Ym9sZH0KICAgICAgI2hlYWRpbmd7ZGlzcGxheTpmbGV4O2FsaWduLWl0ZW1zOmNlbnRlcjtqdXN0aWZ5LWNvbnRlbnQ6c3BhY2UtYmV0d2VlbjtnYXA6OHB4O3Bvc2l0aW9uOnN0aWNreTt0b3A6LTE4cHg7YmFja2dyb3VuZDp3aGl0ZTtwYWRkaW5nOjEwcHggMDtjdXJzb3I6bW92ZTt0b3VjaC1hY3Rpb246bm9uZTt1c2VyLXNlbGVjdDpub25lfQogICAgICAjaGVhZGluZyBoMnttYXJnaW46MH0j",
      "dG9nZ2xle3RvdWNoLWFjdGlvbjpub25lO3VzZXItc2VsZWN0Om5vbmV9I3NuYXBzaG90e2NvbG9yOiM5NDU5MDA7Zm9udC1zaXplOjEycHh9CiAgICAgIC5zbG90LWxpbmt7ZGlzcGxheTpibG9jazt3aWR0aDoxMDAlO3RleHQtYWxpZ246bGVmdDtib3JkZXI6MDtiYWNrZ3JvdW5kOnRyYW5zcGFyZW50O2NvbG9yOiNiNTI4NTQ7cGFkZGluZzo4cHg7Ym9yZGVyLXJhZGl1czo2cHh9CiAgICAgIC5zbG90LWxpbms6aG92ZXIsLnNsb3QtbGluazpmb2N1cy12aXNpYmxle2JhY2tncm91bmQ6I2ZmZjBmNTtvdXRsaW5lOjFweCBzb2xpZCAjZWQ0Mzc0fQogICAgICAjdGhlcmFwaXN0LWxpc3R7bWF4LWhlaWdodDoxODBweDtvdmVyZmxvdzphdXRvO2JvcmRlcjoxcHggc29saWQgI2RkZDtib3JkZXItcmFkaXVzOjZweDtwYWRkaW5nOjZweCAxMHB4O21hcmdpbi10b3A6OHB4fQogICAgICAjdGhlcmFwaXN0LWxpc3QgbGFiZWx7ZGlzcGxheTpmbGV4O2FsaWduLWl0ZW1zOmNlbnRlcjtnYXA6OHB4O21hcmdpbjo2cHggMDtjdXJzb3I6cG9pbnRlcn0KICAgICAgI3RoZXJhcGlzdC1saXN0IGlucHV0e3dpZHRoOmF1dG87bWFyZ2luOjA7cGFkZGluZzowfSNzZWxlY3Rpb24tYWN0aW9uc3tkaXNwbGF5OmZsZXg7Z2FwOjhweDttYXJnaW46OHB4IDB9CiAgICAgICNzZWxlY3Rpb24tYWN0aW9ucyBidXR0b257YmFja2dyb3VuZDp3aGl0ZTtib3JkZXI6MXB4IHNvbGlkICNjY2M7Ym9yZGVyLXJhZGl1czo1cHg7cGFkZGluZzo1cHggOHB4fQogICAgICBkZXRhaWxze2Jv",
      "cmRlci1ib3R0b206MXB4IHNvbGlkICNlZWU7cGFkZGluZzoxMHB4IDB9c3VtbWFyeXtjdXJzb3I6cG9pbnRlcjtmb250LXdlaWdodDpib2xkfQogICAgICAucGx1cy1zd2l0Y2hlcyBsYWJlbDpoYXMoaW5wdXQpe2Rpc3BsYXk6ZmxleDthbGlnbi1pdGVtczpjZW50ZXI7Z2FwOjhweH0ucGx1cy1zd2l0Y2hlcyBpbnB1dFt0eXBlPSJjaGVja2JveCJde3dpZHRoOmF1dG87bWFyZ2luOjB9CiAgICAgIGlucHV0W3R5cGU9ImNvbG9yIl17aGVpZ2h0OjM2cHg7cGFkZGluZzozcHg7d2lkdGg6ODBweH0jc2V0dGluZ3MgYnV0dG9ue21hcmdpbjo1cHggNHB4IDVweCAwO3BhZGRpbmc6N3B4O2JvcmRlcjoxcHggc29saWQgI2NjYztib3JkZXItcmFkaXVzOjZweDtiYWNrZ3JvdW5kOndoaXRlfQogICAgICAjc2V0dGluZ3MgYXtjb2xvcjojYjUyODU0fSNzZXR0aW5ncyBzdW1tYXJ5OmZvY3VzLXZpc2libGV7b3V0bGluZToycHggc29saWQgI2VkNDM3NH0KICAgICAgI3RpbGUtcm93e2Rpc3BsYXk6ZmxleDtnYXA6OHB4O2ZsZXgtd3JhcDp3cmFwO21heC13aWR0aDpjYWxjKDEwMHZ3IC0gMTZweCl9CiAgICAgICN0aGVyYXBpc3RzLXRvZ2dsZXtkaXNwbGF5OmlubGluZS1mbGV4O2FsaWduLWl0ZW1zOmNlbnRlcjtqdXN0aWZ5LWNvbnRlbnQ6Y2VudGVyO2dhcDo4cHg7YmFja2dyb3VuZDojZmFmYmZjO2NvbG9yOiM0YjU1NjM7Ym9yZGVyOjFweCBzb2xpZCAjZDdkZGUyO2JvcmRlci1yYWRpdXM6NXB4O3BhZGRpbmc6NXB4IDlweDtmb250LXdlaWdodDo1MDA7Ym94",
      "LXNoYWRvdzpub25lfQogICAgICAjdGhlcmFwaXN0cy10b2dnbGU6aG92ZXJ7YmFja2dyb3VuZDojZjBmM2Y1O2JvcmRlci1jb2xvcjojYjdjMWNhO2NvbG9yOiMyNjNkNDl9CiAgICAgICN0aGVyYXBpc3RzLXRvZ2dsZVthcmlhLWV4cGFuZGVkPSJ0cnVlIl17YmFja2dyb3VuZDojZWRmMmY0O2JvcmRlci1jb2xvcjojYWViZWM2O2NvbG9yOiMyNjNkNDl9CiAgICAgICN0aGVyYXBpc3RzLXRvZ2dsZTpmb2N1cy12aXNpYmxle291dGxpbmU6MnB4IHNvbGlkICM2NTdlOGI7b3V0bGluZS1vZmZzZXQ6MnB4fQogICAgICAjdGhlcmFwaXN0cy10b2dnbGU6OmFmdGVye2NvbnRlbnQ6Jyc7d2lkdGg6NXB4O2hlaWdodDo1cHg7Ym9yZGVyLXJpZ2h0OjEuNXB4IHNvbGlkIGN1cnJlbnRDb2xvcjtib3JkZXItYm90dG9tOjEuNXB4IHNvbGlkIGN1cnJlbnRDb2xvcjt0cmFuc2Zvcm06dHJhbnNsYXRlWSgtMnB4KSByb3RhdGUoNDVkZWcpO29wYWNpdHk6Ljd9CiAgICAgICN0aGVyYXBpc3RzLXRvZ2dsZVthcmlhLWV4cGFuZGVkPSJ0cnVlIl06OmFmdGVye3RyYW5zZm9ybTp0cmFuc2xhdGVZKDFweCkgcm90YXRlKDIyNWRlZyl9CiAgICAgICN0aGVyYXBpc3RzLXBhbmVse2JhY2tncm91bmQ6d2hpdGU7Ym9yZGVyOjFweCBzb2xpZCAjZGRkO2JvcmRlci1yYWRpdXM6MTJweDtwYWRkaW5nOjE2cHg7d2lkdGg6bWluKDQyMHB4LGNhbGMoMTAwdncgLSAxNnB4KSk7bWF4LWhlaWdodDo2MHZoO292ZXJmbG93OmF1dG87Ym94LXNoYWRvdzowIDhweCAzMnB4ICMwMDAzfQog",
      "ICAgICAjdGhlcmFwaXN0cy1wYW5lbCBidXR0b257ZGlzcGxheTpibG9jazt3aWR0aDoxMDAlO3RleHQtYWxpZ246bGVmdDttYXJnaW4tdG9wOjhweDtiYWNrZ3JvdW5kOiNmNGY2ZjU7Ym9yZGVyOjFweCBzb2xpZCAjZGJlMGRlO3BhZGRpbmc6MTBweDtib3JkZXItcmFkaXVzOjdweH0KICAgICAgI3RoZXJhcGlzdHMtcGFuZWwgYnV0dG9uOmhvdmVye2JhY2tncm91bmQ6I2ZmZjBmNX0jdGhlcmFwaXN0cy1ub3d7Y29sb3I6I2I1Mjg1NDtmb250LXdlaWdodDpib2xkfQogICAgICAjc2V0dGluZ3N7Ym9yZGVyOjFweCBzb2xpZCAjZGRkO2JvcmRlci1yYWRpdXM6OHB4O3BhZGRpbmc6MTBweDttYXJnaW46MTJweCAwfQogICAgICAjc2V0dGluZ3MtbGlzdHttYXgtaGVpZ2h0OjE4MHB4O292ZXJmbG93OmF1dG99I3NldHRpbmdzLWxpc3QgbGFiZWx7ZGlzcGxheTpmbGV4O2FsaWduLWl0ZW1zOmNlbnRlcjtnYXA6OHB4O21hcmdpbjo4cHggMH0KICAgICAgI3NldHRpbmdzLWxpc3QgaW5wdXR7d2lkdGg6YXV0bzttYXJnaW46MH0jc2V0dGluZ3MtdG9nZ2xlLCNzZXR0aW5ncy1yZXNldHtiYWNrZ3JvdW5kOndoaXRlO2JvcmRlcjoxcHggc29saWQgI2NjYztib3JkZXItcmFkaXVzOjVweDtwYWRkaW5nOjZweCA5cHg7bWFyZ2luOjZweCAwfQogICAgICAjc2VyaWVzLWZpZWxkc3ttYXJnaW46MTJweCAwO3BhZGRpbmc6MTJweDtiYWNrZ3JvdW5kOiNmZmY1Zjg7Ym9yZGVyOjFweCBzb2xpZCAjZjBkMGRiO2JvcmRlci1yYWRpdXM6OHB4fQogICAgICAjc2VyaWVz",
      "LWZpZWxkcyBsYWJlbDpoYXMoaW5wdXRbdHlwZT0iY2hlY2tib3giXSl7ZGlzcGxheTpmbGV4O2FsaWduLWl0ZW1zOmNlbnRlcjtnYXA6OHB4fSNzZXJpZXMtZmllbGRzIGlucHV0W3R5cGU9ImNoZWNrYm94Il17d2lkdGg6YXV0bzttYXJnaW46MH0KICAgICAgLnNlcmllcy1wbGFue21hcmdpbjoxMnB4IDA7cGFkZGluZzoxMnB4O2JvcmRlcjoxcHggc29saWQgI2VhZDhkZjtib3JkZXItcmFkaXVzOjlweDtiYWNrZ3JvdW5kOiNmZmZhZmJ9LnNlcmllcy1wbGFuIG9se2xpc3Qtc3R5bGU6bm9uZTtwYWRkaW5nOjA7bWFyZ2luOjVweCAwfQogICAgICAjcmVzdWx0cz5saS5kYXktZ3JvdXB7cGFkZGluZzowO2JvcmRlcjoxcHggc29saWQgI2U0ZTZlNTtib3JkZXItcmFkaXVzOjlweDttYXJnaW46N3B4IDA7b3ZlcmZsb3c6aGlkZGVufQogICAgICAjcmVzdWx0cyBkZXRhaWxzLmRheS1yZXN1bHR7cGFkZGluZzowO2JvcmRlcjowfSNyZXN1bHRzIC5kYXktcmVzdWx0PnN1bW1hcnl7cGFkZGluZzoxMHB4IDEycHg7Y3Vyc29yOnBvaW50ZXI7bGlzdC1zdHlsZTpub25lO2JhY2tncm91bmQ6I2Y4ZjlmOH0KICAgICAgI3Jlc3VsdHMgLmRheS1yZXN1bHQ+c3VtbWFyeTo6LXdlYmtpdC1kZXRhaWxzLW1hcmtlcntkaXNwbGF5Om5vbmV9LmRheS10aXRsZXtkaXNwbGF5OmZsZXg7YWxpZ24taXRlbXM6Y2VudGVyO2p1c3RpZnktY29udGVudDpzcGFjZS1iZXR3ZWVuO2dhcDo4cHg7Zm9udC1zaXplOjE0cHh9CiAgICAgIC5kYXktY291bnR7Zm9udC1zaXplOjExcHg7",
      "Zm9udC13ZWlnaHQ6bm9ybWFsO2NvbG9yOiM2NjZ9LmRheS1wcmV2aWV3e2Rpc3BsYXk6YmxvY2s7bWFyZ2luLXRvcDozcHg7Zm9udC1zaXplOjEycHg7Y29sb3I6IzY2Njtmb250LXdlaWdodDpub3JtYWx9CiAgICAgIC5kYXktY2hldnJvbntmb250LXNpemU6MTJweDtjb2xvcjojYjUyODU0O2Rpc3BsYXk6aW5saW5lLWJsb2NrO21hcmdpbi1yaWdodDo1cHh9LmRheS1yZXN1bHRbb3Blbl0gLmRheS1jaGV2cm9ue3RyYW5zZm9ybTpyb3RhdGUoOTBkZWcpfQogICAgICAuZGF5LW9wdGlvbnN7bGlzdC1zdHlsZTpub25lO21hcmdpbjowO3BhZGRpbmc6MCA2cHh9LmRheS1vcHRpb25zIC5zbG90LWxpbmt7Zm9udC1zaXplOjEzcHg7cGFkZGluZzo5cHggNnB4fQogICAgICAuc2xvdC1hY3Rpb25ze2Rpc3BsYXk6Z3JpZDtncmlkLXRlbXBsYXRlLWNvbHVtbnM6cmVwZWF0KDIsbWlubWF4KDAsMWZyKSk7Z2FwOjdweDtwYWRkaW5nOjhweDtiYWNrZ3JvdW5kOiNmOGZhZjk7Ym9yZGVyOjFweCBzb2xpZCAjZTBlN2U0O2JvcmRlci1yYWRpdXM6OXB4fQogICAgICAuc2xvdC1hY3Rpb25zIC5zbG90LWxpbmt7Z3JpZC1jb2x1bW46MS8tMTttaW4td2lkdGg6MDtwYWRkaW5nOjEwcHghaW1wb3J0YW50O2JhY2tncm91bmQ6d2hpdGU7Ym9yZGVyOjFweCBzb2xpZCAjZTJlOWU2O2Rpc3BsYXk6ZmxleDtmbGV4LWRpcmVjdGlvbjpjb2x1bW47Z2FwOjVweH0KICAgICAgLnNsb3QtZGF0ZXtmb250LXNpemU6MTRweDtmb250LXdlaWdodDo0MDA7Y29sb3I6IzI0M2U0Nzts",
      "aW5lLWhlaWdodDoxLjR9CiAgICAgIC5zbG90LXRpbWV7Zm9udC1zaXplOjE3cHg7Zm9udC13ZWlnaHQ6NTAwO2NvbG9yOiNhNTIzNTI7bGluZS1oZWlnaHQ6MS4yNTtmb250LXZhcmlhbnQtbnVtZXJpYzp0YWJ1bGFyLW51bXN9CiAgICAgIC5zbG90LXRoZXJhcGlzdHtmb250LXNpemU6MTNweDtjb2xvcjojNTI2NDZiO2xpbmUtaGVpZ2h0OjEuNDtvdmVyZmxvdy13cmFwOmFueXdoZXJlfQogICAgICAuc2xvdC1hY3Rpb25zIC5hbHRlcm5hdGl2ZS1idG57d2lkdGg6MTAwJTttaW4td2lkdGg6MDttaW4taGVpZ2h0OjM0cHg7d2hpdGUtc3BhY2U6bm9ybWFsO2xpbmUtaGVpZ2h0OjEuMzV9CiAgICAgIDpob3N0KC5ib29raW5nLWRpc2FibGVkKSAucHJlcGFyZS12aXNpdCw6aG9zdCgubm8tYm9va2luZy1jb250ZXh0KSAucHJlcGFyZS12aXNpdHtkaXNwbGF5Om5vbmUhaW1wb3J0YW50fQogICAgICAuc2xvdC1hY3Rpb25zIC5wcmVwYXJlLXZpc2l0e2dyaWQtY29sdW1uOjEvLTE7YmFja2dyb3VuZDojYTUyMzUyO2NvbG9yOndoaXRlO2ZvbnQtd2VpZ2h0OjcwMDtib3JkZXItY29sb3I6I2E1MjM1Mjtmb250LXNpemU6MTNweH0KICAgICAgLnNsb3QtYWN0aW9ucyAucmVtb3ZlLXNsb3R7Z3JpZC1jb2x1bW46MjtqdXN0aWZ5LXNlbGY6ZW5kO3dpZHRoOjM2cHh9CiAgICAgIEBtZWRpYShtYXgtd2lkdGg6MzYwcHgpey5zbG90LWFjdGlvbnN7Z3JpZC10ZW1wbGF0ZS1jb2x1bW5zOm1pbm1heCgwLDFmcil9LnNsb3QtYWN0aW9ucyAucmVtb3ZlLXNsb3R7Z3Jp",
      "ZC1jb2x1bW46MX0uc2xvdC10aW1le2ZvbnQtc2l6ZToxNnB4fX0KICAgICAgLnJlbW92ZS1zbG90e3dpZHRoOjI4cHg7bWluLXdpZHRoOjI4cHg7aGVpZ2h0OjI4cHg7cGFkZGluZzowIWltcG9ydGFudDtmb250LXNpemU6MTlweCFpbXBvcnRhbnQ7bGluZS1oZWlnaHQ6MX0KICAgICAgLmFsdGVybmF0aXZlLWJ0bntmbGV4Om5vbmU7Zm9udC1zaXplOjExcHg7cGFkZGluZzo3cHg7Ym9yZGVyOjFweCBzb2xpZCAjZGFiOGM2O2JvcmRlci1yYWRpdXM6NnB4O2JhY2tncm91bmQ6d2hpdGU7Y29sb3I6I2E1MjM1Mn0KICAgICAgLmFsdGVybmF0aXZlLW9wdGlvbnN7bGlzdC1zdHlsZTpub25lO21hcmdpbjo4cHggMDtwYWRkaW5nOjhweDtib3JkZXI6MXB4IHNvbGlkICNlOGQ1ZGQ7Ym9yZGVyLXJhZGl1czo3cHg7YmFja2dyb3VuZDojZmZmNmY5fQogICAgICAuYWx0ZXJuYXRpdmUtY2hvaWNle3dpZHRoOjEwMCU7dGV4dC1hbGlnbjpsZWZ0O2JvcmRlcjowO2JhY2tncm91bmQ6dHJhbnNwYXJlbnQ7cGFkZGluZzo3cHg7Y29sb3I6I2E1MjM1Mjtmb250LXNpemU6MTJweH0KICAgICAgI3BhdGllbnQtb3B0aW9uc3ttYXJnaW46MTBweCAwO3BhZGRpbmc6MTBweDtib3JkZXI6MXB4IHNvbGlkICNlMmU1ZTM7Ym9yZGVyLXJhZGl1czo4cHg7YmFja2dyb3VuZDojZjlmYWY5fQogICAgICAjcGF0aWVudC13ZWVrZGF5c3tkaXNwbGF5OmZsZXg7Z2FwOjZweDtmbGV4LXdyYXA6d3JhcDttYXJnaW46MTBweCAwfSNwYXRpZW50LXdlZWtkYXlzIGxhYmVse2Rpc3BsYXk6",
      "ZmxleDthbGlnbi1pdGVtczpjZW50ZXI7Z2FwOjRweDttYXJnaW46MDtmb250LXNpemU6MTJweDtwYWRkaW5nOjZweDtiYWNrZ3JvdW5kOndoaXRlO2JvcmRlci1yYWRpdXM6NXB4fQogICAgICAjcGF0aWVudC13ZWVrZGF5cyBpbnB1dHt3aWR0aDphdXRvO21hcmdpbjowfS5wYXRpZW50LXRpbWVze2Rpc3BsYXk6ZmxleDtnYXA6MTBweH0ucGF0aWVudC10aW1lcz5kaXZ7ZmxleDoxO21pbi13aWR0aDowfQogICAgPC9zdHlsZT48ZGl2IGlkPSJ3aWRnZXQiPjxkaXYgaWQ9InRpbGUtcm93Ij48YnV0dG9uIGlkPSJ0b2dnbGUiIHRpdGxlPSJLbGlrbnV0w61tIG90ZXbFmWV0ZSBuZWJvIHphdsWZZXRlOyB0YcW+ZW7DrW0gcMWZZXN1bmV0ZSBjZWzDvSBwYW5lbCI+Vm9sbsOpIHRlcm3DrW55PC9idXR0b24+PGJ1dHRvbiBpZD0idGhlcmFwaXN0cy10b2dnbGUiIHR5cGU9ImJ1dHRvbiIgYXJpYS1leHBhbmRlZD0iZmFsc2UiIGFyaWEtY29udHJvbHM9InRoZXJhcGlzdHMtcGFuZWwiPlpvYnJheml0IHRlcmFwZXV0eTwvYnV0dG9uPjwvZGl2PgogICAgPHNlY3Rpb24gaWQ9InRoZXJhcGlzdHMtcGFuZWwiIGhpZGRlbiBhcmlhLWxhYmVsPSJab2JyYXplbsOtIHRlcmFwZXV0xa8iPjxzdHJvbmc+Wm9icmF6aXQgdGVyYXBldXR5PC9zdHJvbmc+CiAgICAgIDxidXR0b24gaWQ9InRoZXJhcGlzdHMtbm93IiB0eXBlPSJidXR0b24iPlByw6F2xJsgcHJhY3Vqw608L2J1dHRvbj48YnV0dG9uIGlkPSJ0aGVyYXBpc3RzLXRvZGF5IiB0eXBlPSJidXR0b24iPkRuZXMg",
      "cHJhY3Vqw608L2J1dHRvbj48YnV0dG9uIGlkPSJ0aGVyYXBpc3RzLWFsbCIgdHlwZT0iYnV0dG9uIj5ab2JyYXppdCB2xaFlY2hueSB0ZXJhcGV1dHk8L2J1dHRvbj48YnV0dG9uIGlkPSJ0aGVyYXBpc3RzLW5vbmUiIHR5cGU9ImJ1dHRvbiI+U2tyw710IHbFoWVjaG55IHRlcmFwZXV0eTwvYnV0dG9uPgogICAgICA8cCBjbGFzcz0ibXV0ZWQiPlByYWN1amUgcG91emUgcyB0ZXJhcGV1dHkgcG92b2xlbsO9bWkgdiBOYXN0YXZlbsOtIEZ5emlvbisuIERuZXMgcHJhY3Vqw606IHbFoWVjaG55IHVkw6Fsb3N0aSBixJtoZW0gZG5lxaFrYSB2xI1ldG7EmyBtaW51bMO9Y2ggYSBidWRvdWPDrWNoLCBwxZllc8SNYXPFryBpIHZvbG5hOyBwxZllcG5lIGthbGVuZMOhxZkgbmEgZG5lxaFlay4gUHLDoXbEmyBwcmFjdWrDrTogc2t1dGXEjW7DvSBkbmXFoW7DrSDEjWFzIHYgUHJhemUuIFphaHJudWplIHRlcmFwZXV0eSB2IHByYWNvdm7DrSBkb2LEmyBiZXogdm9sbmEgYSB0ZXJhcGV1dHkgcyBwcsOhdsSbIHByb2LDrWhhasOtY8OtIG7DoXbFoXTEm3ZvdSDEjWkgamlub3UgdWTDoWxvc3TDrSBpIG1pbW8gcm96dnJoLiBTYW1vdG7DqSB2b2xubyBuZWJvIHDFmWVzdMOhdmthIHNlIHphIHByw6FjaSBuZXBvxI3DrXTDoS4gVm9sYmEgbmFocmFkw60gYWt0dcOhbG7DrSB2w71ixJtyIHNsb3VwY8WvLjwvcD48cCBpZD0idGhlcmFwaXN0cy1tZXNzYWdlIiBjbGFzcz0ibXV0ZWQiIHJvbGU9InN0YXR1cyI+PC9wPjxkZXRhaWxzIGlkPSJ0aGVyYXBpc3RzLWRpYWdu",
      "b3N0aWNzIiBoaWRkZW4+PHN1bW1hcnk+UHJvxI0gc2UgdGVyYXBldXQgem9icmF6dWplIG5lYm8gbmV6b2JyYXp1amU/PC9zdW1tYXJ5PjxwIGlkPSJ0aGVyYXBpc3RzLWNoZWNrLXRpbWUiIGNsYXNzPSJtdXRlZCI+PC9wPjx1bCBpZD0idGhlcmFwaXN0cy1yZWFzb25zIj48L3VsPjwvZGV0YWlscz48L3NlY3Rpb24+CiAgICA8c2VjdGlvbiBpZD0icGFuZWwiIGhpZGRlbj48ZGl2IGlkPSJoZWFkaW5nIiB0aXRsZT0iUMWZZXRhxb5lbsOtbSBwxZllc3VuZXRlIG9rbm8iPjxoMj5Wb2xuw6kgdGVybcOtbnkgPHNtYWxsIHN0eWxlPSJmb250LXNpemU6MTFweDtjb2xvcjojNzc3Ij5GeXppb24rICR7UExVU19WRVJTSU9OfTwvc21hbGw+PC9oMj48YnV0dG9uIGlkPSJjbG9zZSIgYXJpYS1sYWJlbD0iWmF2xZnDrXQiPsOXPC9idXR0b24+PC9kaXY+CiAgICAgIDxwIGlkPSJ3b3JrLXNjb3BlLW5vdGUiIGNsYXNzPSJtdXRlZCI+PC9wPgogICAgICA8YnV0dG9uIGlkPSJzZXR0aW5ncy10b2dnbGUiIHR5cGU9ImJ1dHRvbiIgYXJpYS1leHBhbmRlZD0iZmFsc2UiPk5hc3RhdmVuw60gRnl6aW9uKzwvYnV0dG9uPgogICAgICA8ZGl2IGlkPSJzZXR0aW5ncyIgaGlkZGVuPgogICAgICA8ZGV0YWlscyBvcGVuPjxzdW1tYXJ5Pk1vZHVseTwvc3VtbWFyeT48ZGl2IGNsYXNzPSJwbHVzLXN3aXRjaGVzIj48bGFiZWw+PGlucHV0IGlkPSJwbHVzLW5lYXJlc3RWaXNpdCIgdHlwZT0iY2hlY2tib3giPkF1dG9tYXRpY2t5IHp2w71yYXpuaXQgbmVqYmxpxb7FocOtIG7D",
      "oXbFoXTEm3Z1IGtsaWVudGE8L2xhYmVsPjxsYWJlbD48aW5wdXQgaWQ9InBsdXMtdm91Y2hlckNvdW50ZXIiIHR5cGU9ImNoZWNrYm94Ij5Qb8SNw610YWRsbyBkbsOtIG9kIHZ5c3RhdmVuw60gRlQgcG91a2F6dSB2IG5vdsOpIG7DoXbFoXTEm3bEmzwvbGFiZWw+PGxhYmVsPjxpbnB1dCBpZD0icGx1cy10aGVyYXBpc3RBdXRvSGlkZSIgdHlwZT0iY2hlY2tib3giPlNrcsO9dmF0IHRsYcSNw610a28gWm9icmF6aXQgdGVyYXBldXR5IGRvIG5hamV0w60gbXnFocOtPC9sYWJlbD48bGFiZWw+PGlucHV0IGlkPSJwbHVzLWNhbGVuZGFyV2Vla0xhYmVsIiB0eXBlPSJjaGVja2JveCI+TGljaMO9IC8gc3Vkw70gdMO9ZGVuIHUgZGF0YSB2IGthbGVuZMOhxZlpPC9sYWJlbD48bGFiZWw+PGlucHV0IGlkPSJwbHVzLWJvb2tpbmdNb2R1bGUiIHR5cGU9ImNoZWNrYm94Ij5PYmplZG7DoW7DrSB6IGthcnR5IGtsaWVudGE8L2xhYmVsPjxsYWJlbD48aW5wdXQgaWQ9InBsdXMtc2hvd1ByZXBhcmF0aW9uTWVzc2FnZXMiIHR5cGU9ImNoZWNrYm94Ij5ab2JyYXpvdmF0IGhsw6HFoWt5IHDFmcOtcHJhdnkgbsOhdsWhdMSbdnk8L2xhYmVsPjxsYWJlbD48aW5wdXQgaWQ9InBsdXMtdGhlcmFwaXN0c01vZHVsZSIgdHlwZT0iY2hlY2tib3giPlpvYnJheml0IHRlcmFwZXV0eTwvbGFiZWw+PGxhYmVsPjxpbnB1dCBpZD0icGx1cy1zZXJpZXNNb2R1bGUiIHR5cGU9ImNoZWNrYm94Ij5OYXBsw6Fub3ZhdCBzw6lyaWkgdGVybcOtbsWvPC9sYWJlbD48bGFiZWw+PGlucHV0",
      "IGlkPSJwbHVzLWluY2x1ZGVPdmVydGltZSIgdHlwZT0iY2hlY2tib3giPlphaHJub3V0IG5lcHJhdmlkZWxub3UgcHJhY292bsOtIGRvYnUgKHDFmWVzxI1hcyk8L2xhYmVsPjxsYWJlbD48aW5wdXQgaWQ9InBsdXMtYmxvY2tCb3JvdmFueSIgdHlwZT0iY2hlY2tib3giPlphYmxva292YXQgUHJhY3VqZSB2IEJvcm92YW5lY2g8L2xhYmVsPjxsYWJlbD48aW5wdXQgaWQ9InBsdXMtYmxvY2tUcyIgdHlwZT0iY2hlY2tib3giPlphYmxva292YXQgUHJhY3VqZSB2IFRTPC9sYWJlbD48L2Rpdj48cCBjbGFzcz0ibXV0ZWQiPlPDqXJpZSBwxZlpZMOhIGRvIFZvbG7DvWNoIHRlcm3DrW7FryBwb8SNZXQgbsOhdsWhdMSbdiBhIHZvbGJ1IGplZG5vaG8gdGVyYXBldXRhLiBWeXBudXTDrSB6b2JyYXplbsOtIHRlcmFwZXV0xa8gbmV6bcSbbsOtIGFrdHXDoWxuw60gdsO9YsSbciBzbG91cGPFry48L3A+PC9kZXRhaWxzPgogICAgICA8ZGV0YWlscyBvcGVuPjxzdW1tYXJ5PlZ6aGxlZCBGeXppb251PC9zdW1tYXJ5PjxkaXYgY2xhc3M9InBsdXMtc3dpdGNoZXMiPgogICAgICAgIDxsYWJlbD48aW5wdXQgaWQ9InBsdXMtaGlkZU5hdGl2ZVZpc2l0QnV0dG9uIiB0eXBlPSJjaGVja2JveCI+U2tyw710IHDFr3ZvZG7DrSB0bGHEjcOtdGtvICsgTsOhdsWhdMSbdmE8L2xhYmVsPgogICAgICAgIDxsYWJlbD48aW5wdXQgaWQ9InBsdXMtY29udHJhc3QiIHR5cGU9ImNoZWNrYm94Ij5Ww71yYXpuxJtqxaHDrSB2b2xubzwvbGFiZWw+CiAgICAgICAgPGxhYmVsIGZvcj0i",
      "cGx1cy1vZmZDb2xvciI+QmFydmEgdm9sbmE8L2xhYmVsPjxpbnB1dCBpZD0icGx1cy1vZmZDb2xvciIgdHlwZT0iY29sb3IiPgogICAgICAgIDxsYWJlbD48aW5wdXQgaWQ9InBsdXMtaGlkZVBvcHVwIiB0eXBlPSJjaGVja2JveCI+U2tyw710IG7DoWhsZWQgcMWZaSBuYWpldMOtIG15xaHDrTwvbGFiZWw+CiAgICAgICAgPGxhYmVsPjxpbnB1dCBpZD0icGx1cy10aW1lTGFiZWxzIiB0eXBlPSJjaGVja2JveCI+xIxhc292w6kgcG9waXNreSB2IGthbGVuZMOhxZlpPC9sYWJlbD4KICAgICAgICA8bGFiZWw+PGlucHV0IGlkPSJwbHVzLWluc3VyYW5jZUNvZGVzIiB0eXBlPSJjaGVja2JveCI+xIzDrXNlbG7DqSBrw7NkeSBwb2ppxaHFpW92ZW4gdiBzZXpuYW11IGtsaWVudMWvPC9sYWJlbD4KICAgICAgICA8bGFiZWw+PGlucHV0IGlkPSJwbHVzLWhpZGVWaXNpdFN0YXR1cyIgdHlwZT0iY2hlY2tib3giPlNrcsO9dCBuYWLDrWRrdSBTdGF2IG7DoXbFoXTEm3Z5PC9sYWJlbD4KICAgICAgICA8bGFiZWw+PGlucHV0IGlkPSJwbHVzLWhhdGNoIiB0eXBlPSJjaGVja2JveCI+T2RsacWhaXQgxaFyYWZvdmFuw6kgdWTDoWxvc3RpPC9sYWJlbD4KICAgICAgICA8bGFiZWwgZm9yPSJwbHVzLWhhdGNoQ29sb3IiPkJhcnZhIMWhcmFmb3ZhbsO9Y2ggdWTDoWxvc3TDrTwvbGFiZWw+PGlucHV0IGlkPSJwbHVzLWhhdGNoQ29sb3IiIHR5cGU9ImNvbG9yIj4KICAgICAgICA8bGFiZWw+PGlucHV0IGlkPSJwbHVzLWNhc2hIaWdobGlnaHQiIHR5cGU9ImNoZWNrYm94",
      "Ij5CYXJldm7EmyBvZGxpxaFpdCB1ZMOhbG9zdGkgc2UgxaF0w610a2VtIEtFxaA8L2xhYmVsPgogICAgICAgIDxsYWJlbCBmb3I9InBsdXMtY2FzaENvbG9yIj5CYXJ2YSB1ZMOhbG9zdMOtIEtFxaA8L2xhYmVsPjxpbnB1dCBpZD0icGx1cy1jYXNoQ29sb3IiIHR5cGU9ImNvbG9yIj4KICAgICAgPC9kaXY+PC9kZXRhaWxzPgogICAgICA8ZGV0YWlscz48c3VtbWFyeT5Ww71jaG96w60gaGxlZMOhbsOtPC9zdW1tYXJ5PgogICAgICAgIDxsYWJlbCBmb3I9InBsdXMtZHVyYXRpb24iPkTDqWxrYSBuw6F2xaF0xJt2eTwvbGFiZWw+PHNlbGVjdCBpZD0icGx1cy1kdXJhdGlvbiI+PG9wdGlvbiB2YWx1ZT0iMTUiPjE1IG1pbjwvb3B0aW9uPjxvcHRpb24gdmFsdWU9IjMwIj4zMCBtaW48L29wdGlvbj48b3B0aW9uIHZhbHVlPSI0NSI+NDUgbWluPC9vcHRpb24+PG9wdGlvbiB2YWx1ZT0iNjAiPjEgaDwvb3B0aW9uPjwvc2VsZWN0PgogICAgICAgIDxsYWJlbCBmb3I9ImRheXMiPlJvenNhaCBwcm9obGVkw6F2w6Fuw60gKGthbGVuZMOhxZluw60gZG55KTwvbGFiZWw+PGlucHV0IGlkPSJkYXlzIiB0eXBlPSJudW1iZXIiIG1pbj0iMSIgbWF4PSIxODAiIHN0ZXA9IjEiIHZhbHVlPSI5MCI+CiAgICAgICAgPHAgY2xhc3M9Im11dGVkIj5DZWzDqSBwcm9obGVkw6F2YW7DqSBvYmRvYsOtIG9kIGRhdGEgSGxlZGF0IG9kLiBVcsSNdWplIGkgdG8sIGphayBkYWxla28gbW9ob3UgcG9rcmHEjW92YXQgc8OpcmllLiBNYXhpbXVtIDE4MCBkbsOtLjwvcD4KICAgICAg",
      "PC9kZXRhaWxzPgogICAgICA8ZGV0YWlscz48c3VtbWFyeT5QxZllbm9zIG5hIGppbsO9IHBvxI3DrXRhxI08L3N1bW1hcnk+PHAgY2xhc3M9Im11dGVkIj5OYSBub3bDqW0gcG/EjcOtdGHEjWkgbmFpbnN0YWx1anRlIEZ5emlvbisgYSBwb3TDqSBpbXBvcnR1anRlIG5hc3RhdmVuw60uIEltcG9ydCBuYWhyYXp1amUgemRlasWhw60gbmFzdGF2ZW7DrS48L3A+CiAgICAgICAgPGJ1dHRvbiBpZD0icGx1cy1leHBvcnQiIHR5cGU9ImJ1dHRvbiI+RXhwb3J0IG5hc3RhdmVuw608L2J1dHRvbj48YnV0dG9uIGlkPSJwbHVzLWltcG9ydCIgdHlwZT0iYnV0dG9uIj5JbXBvcnQgbmFzdGF2ZW7DrTwvYnV0dG9uPgogICAgICAgIDxpbnB1dCBpZD0icGx1cy1maWxlIiB0eXBlPSJmaWxlIiBhY2NlcHQ9Ii5qc29uLGFwcGxpY2F0aW9uL2pzb24iIGhpZGRlbj4KICAgICAgICA8YnV0dG9uIGlkPSJwbHVzLXJlc2V0LXBvc2l0aW9uIiB0eXBlPSJidXR0b24iPlZyw6F0aXQgcG9sb2h1IHBhbmVsdTwvYnV0dG9uPgogICAgICAgIDxwPjxhIGhyZWY9Imh0dHBzOi8vcmF3LmdpdGh1YnVzZXJjb250ZW50LmNvbS9icnVoYWVkd2luL0Z5emlvbl91cHJhdnkvbWFpbi9meXppb24taGVscGVyLnVzZXIuanMiIHRhcmdldD0iX2JsYW5rIiByZWw9Im5vb3BlbmVyIG5vcmVmZXJyZXIiPkluc3RhbGHEjW7DrSBvZGtheiBGeXppb24rPC9hPjwvcD4KICAgICAgPC9kZXRhaWxzPjxwIGlkPSJwbHVzLW1lc3NhZ2UiIGNsYXNzPSJtdXRlZCIgYXJpYS1saXZlPSJwb2xpdGUiPjwv",
      "cD48ZGV0YWlscyBpZD0ic2VhcmNoLXRoZXJhcGlzdHMtc2V0dGluZ3MiPjxzdW1tYXJ5PlRlcmFwZXV0aSBkb3N0dXBuw60gcHJvIGhsZWTDoW7DrTwvc3VtbWFyeT48cCBjbGFzcz0ibXV0ZWQiPk9kxaFrcnRudXTDqSB0ZXJhcGV1dHkgc2tyeWppIHogbmFiw61ka3kgaSB6IHZvbGJ5IFbFoWljaG5pLiBOYXN0YXZlbsOtIHNlIHVrbMOhZMOhIHYgdG9tdG8gcHJvaGzDrcW+ZcSNaS48L3A+CiAgICAgICAgPGRpdiBpZD0ic2V0dGluZ3MtbGlzdCI+PC9kaXY+PGJ1dHRvbiBpZD0ic2V0dGluZ3MtcmVzZXQiIHR5cGU9ImJ1dHRvbiI+T2Jub3ZpdCB2xaFlY2hueSB0ZXJhcGV1dHk8L2J1dHRvbj48cCBpZD0ic2V0dGluZ3MtbWVzc2FnZSIgY2xhc3M9Im11dGVkIiBhcmlhLWxpdmU9InBvbGl0ZSI+PC9wPjwvZGV0YWlscz4KICAgICAgPHAgaWQ9InBsdXMtZ3VpZGUiPjxhIGhyZWY9Imh0dHBzOi8vZ2l0aHViLmNvbS9icnVoYWVkd2luL0Z5emlvbl91cHJhdnkvYmxvYi9tYWluL1JFQURNRS5tZCIgdGFyZ2V0PSJfYmxhbmsiIHJlbD0ibm9vcGVuZXIgbm9yZWZlcnJlciI+TsOhdm9kPC9hPjwvcD48L2Rpdj4KICAgICAgPHAgaWQ9InN0YXR1cyI+PC9wPjxsYWJlbCBmb3I9InRoZXJhcGlzdCI+VGVyYXBldXQgcHJvIGhsZWTDoW7DrTwvbGFiZWw+PHNlbGVjdCBpZD0idGhlcmFwaXN0Ij48L3NlbGVjdD48cCBjbGFzcz0ibXV0ZWQiPlBybyB2w71ixJtyIHbDrWNlIHRlcmFwZXV0xa8genZvbHRlIFbFoWljaG5pIGEgemHFoWtydG7Em3RlIHBvxb5hZG92",
      "YW7DqSB0ZXJhcGV1dHkgbsOtxb5lLiBWw71ixJtyIGZ1bmd1amUgaSBuYSBrYXJ0xJsga2xpZW50YS48L3A+CiAgICAgIDxkaXYgaWQ9InRoZXJhcGlzdC1zZWxlY3Rpb24iIGhpZGRlbj48cCBjbGFzcz0ibXV0ZWQiPlpydcWhdGUgemHFoWtydG51dMOtIHRlcmFwZXV0xa8sIGt0ZXLDqSBjaGNldGUgeiBobGVkw6Fuw60gdnluZWNoYXQuPC9wPgogICAgICAgIDxkaXYgaWQ9InNlbGVjdGlvbi1hY3Rpb25zIj48YnV0dG9uIGlkPSJzZWxlY3QtYWxsIiB0eXBlPSJidXR0b24iPlZ5YnJhdCB2xaFlY2hueTwvYnV0dG9uPjxidXR0b24gaWQ9InNlbGVjdC1ub25lIiB0eXBlPSJidXR0b24iPlpydcWhaXQgdsO9YsSbcjwvYnV0dG9uPjwvZGl2PgogICAgICAgIDxkaXYgaWQ9InRoZXJhcGlzdC1saXN0Ij48L2Rpdj48cCBpZD0ic2VsZWN0aW9uLWNvdW50IiBjbGFzcz0ibXV0ZWQiPjwvcD48L2Rpdj4KICAgICAgPGxhYmVsIGZvcj0iZHVyYXRpb24iPkTDqWxrYSBuw6F2xaF0xJt2eTwvbGFiZWw+PHNlbGVjdCBpZD0iZHVyYXRpb24iPjxvcHRpb24gdmFsdWU9IjE1Ij4xNSBtaW48L29wdGlvbj48b3B0aW9uIHZhbHVlPSIzMCIgc2VsZWN0ZWQ+MzAgbWluPC9vcHRpb24+PG9wdGlvbiB2YWx1ZT0iNDUiPjQ1IG1pbjwvb3B0aW9uPjxvcHRpb24gdmFsdWU9IjYwIj4xIGg8L29wdGlvbj48L3NlbGVjdD4KICAgICAgPGxhYmVsIGZvcj0iZnJvbSI+SGxlZGF0IG9kPC9sYWJlbD48aW5wdXQgaWQ9ImZyb20iIHR5cGU9ImRhdGUiPgogICAgICA8ZGV0YWlscyBp",
      "ZD0icGF0aWVudC1vcHRpb25zIj48c3VtbWFyeT5Nb8W+bm9zdGkgcGFjaWVudGE8L3N1bW1hcnk+PGRpdiBpZD0icGF0aWVudC13ZWVrZGF5cyI+PC9kaXY+PGRpdiBjbGFzcz0icGF0aWVudC10aW1lcyI+CiAgICAgICAgPGRpdj48bGFiZWwgZm9yPSJwYXRpZW50LWZyb20iPk5lamTFmcOtdmUgb2Q8L2xhYmVsPjxpbnB1dCBpZD0icGF0aWVudC1mcm9tIiB0eXBlPSJ0aW1lIj48L2Rpdj48ZGl2PjxsYWJlbCBmb3I9InBhdGllbnQtdG8iPk5lanBvemTEm2ppIGRvPC9sYWJlbD48aW5wdXQgaWQ9InBhdGllbnQtdG8iIHR5cGU9InRpbWUiPjwvZGl2PjwvZGl2PgogICAgICAgIDxwIGNsYXNzPSJtdXRlZCI+UHLDoXpkbsO9IMSNYXMgbmVvbWV6dWplIGRhbsO9IG9rcmFqIGRuZS4gQ2Vsw6EgbsOhdsWhdMSbdmEgc2UgbXVzw60gdmVqw610IGRvIHp2b2xlbsO9Y2ggaG9kaW4gdiBQcmF6ZS4gUGxhdMOtIHBybyB0ZXJtw61ueSwgc8OpcmllIGkgYWx0ZXJuYXRpdnkuIFBvIG9ibm92ZW7DrSBzdHLDoW5reSBwb3XFvmlqdGUgT2Jub3ZpdCBwb3NsZWRuw60gbmFzdGF2ZW7DoSBkYXRhIHBybyBuYcSNdGVuw60gcMWZZWRjaG96w61obyB6YWTDoW7DrS48L3A+PC9kZXRhaWxzPgogICAgICA8ZGl2IGNsYXNzPSJwbHVzLXN3aXRjaGVzIj48bGFiZWw+PGlucHV0IGlkPSJmaXJzdC13aXRoaW40MCIgdHlwZT0iY2hlY2tib3giPlBydm7DrSBuw6F2xaF0xJt2YSBkbyA0MCBkbsOtPC9sYWJlbD48L2Rpdj4KICAgICAgPGxhYmVsIGZvcj0idm91Y2hlci1pc3N1",
      "ZWQiPlZ5c3RhdmVuw60gRlQgcG91a2F6dTwvbGFiZWw+PGlucHV0IGlkPSJ2b3VjaGVyLWlzc3VlZCIgdHlwZT0iZGF0ZSIgYXJpYS1kZXNjcmliZWRieT0idm91Y2hlci1ub3RlIj4KICAgICAgPHAgaWQ9InZvdWNoZXItbm90ZSIgY2xhc3M9Im11dGVkIj5QxZlpIHphcG51dMOpbSBsaW1pdHUgdnliZXJ0ZSBkYXR1bSB2eXN0YXZlbsOtIEZUIHBvdWthenUuIFBydm7DrSBuw6F2xaF0xJt2YSBuZWpwb3pkxJtqaSA0MCBrYWxlbmTDocWZbsOtY2ggZG7DrSBvZCB0b2hvdG8gZGF0YSwgdsSNZXRuxJsgcG9zbGVkbsOtaG8gZG5lLiBEYWzFocOtIHRlcm3DrW55IHPDqXJpZSBtb2hvdSBiw710IHBvemTEm2ppLCB2IG5hc3RhdmVuw6ltIHJvenNhaHUgaGxlZMOhbsOtLjwvcD48cCBpZD0ic2VhcmNoLXJhbmdlLW5vdGUiIGNsYXNzPSJtdXRlZCI+PC9wPgogICAgICA8ZGl2IGlkPSJzZXJpZXMtZmllbGRzIiBoaWRkZW4+PGxhYmVsIGZvcj0ic2VyaWVzLWNvdW50Ij5Qb8SNZXQgdGVybcOtbsWvPC9sYWJlbD48aW5wdXQgaWQ9InNlcmllcy1jb3VudCIgdHlwZT0ibnVtYmVyIiBtaW49IjEiIG1heD0iMzAiIHN0ZXA9IjEiIHZhbHVlPSI1Ij4KICAgICAgICA8bGFiZWw+PGlucHV0IGlkPSJzZXJpZXMtc2luZ2xlIiB0eXBlPSJjaGVja2JveCIgY2hlY2tlZD5Qb3V6ZSB1IGplZG5vaG8gdGVyYXBldXRhPC9sYWJlbD4KICAgICAgICA8cCBjbGFzcz0ibXV0ZWQiPk5lamJsacW+xaHDrSBkb3N0dXBuw6kgdGVybcOtbnksIG1lemkgbsOhdsWhdMSbdmFtaSBh",
      "bGVzcG/FiCBqZWRlbiBjZWzDvSB2b2xuw70gZGVuLjwvcD48cCBjbGFzcz0ibXV0ZWQiPkJleiBhdXRvbWF0aWNrw6kgcmV6ZXJ2YWNlLiBQcm8ga29tYmlub3bDoW7DrSB0ZXJhcGV1dMWvIHZ5YmVydGUgdiBwb2xpIFRlcmFwZXV0IG1vxb5ub3N0IFbFoWljaG5pLiBIb2RpbmEgbsOhdsWhdMSbdiBzZSBtxa/FvmUgbGnFoWl0LjwvcD48L2Rpdj4KICAgICAgPGJ1dHRvbiBpZD0icmVzdG9yZS1zZWFyY2giIHR5cGU9ImJ1dHRvbiI+T2Jub3ZpdCBwb3NsZWRuw60gbmFzdGF2ZW7DoSBkYXRhPC9idXR0b24+CiAgICAgIDxidXR0b24gaWQ9InNlYXJjaCI+TmHEjcOtc3Qgb2Jkb2LDrSBhIG5hasOtdCB0ZXJtw61ueTwvYnV0dG9uPjxidXR0b24gaWQ9ImNhbmNlbCIgaGlkZGVuPlpydcWhaXQgaGxlZMOhbsOtPC9idXR0b24+CiAgICAgIDxwIGlkPSJtZXNzYWdlIiBhcmlhLWxpdmU9InBvbGl0ZSI+PC9wPjxwIGlkPSJzbmFwc2hvdCIgYXJpYS1saXZlPSJwb2xpdGUiPjwvcD48cCBpZD0ibmF2aWdhdGlvbiIgYXJpYS1saXZlPSJwb2xpdGUiPjwvcD48dWwgaWQ9InJlc3VsdHMiPjwvdWw+PGRpdiBpZD0iYWN0aXZpdHkiIHJvbGU9InByb2dyZXNzYmFyIiBhcmlhLWxhYmVsPSJGeXppb24rIHByYWN1amUiIGFyaWEtaGlkZGVuPSJ0cnVlIj48c3Bhbj48L3NwYW4+PC9kaXY+CiAgICAgIDxwIGNsYXNzPSJtdXRlZCI+VsO9c2xlZGt5IHBsYXTDrSBwcm8gbmHEjXRlbsOhIGRhdGEuIFDFmWVkIHJlemVydmFjw60gb2Jub3Z0ZSBrYWxlbmTDocWZIGEgcHJv",
      "dmXEj3RlIGhsZWTDoW7DrSB6bm92dS4gS29uZcSNbm91IGRvc3R1cG5vc3Qgb3bEm8WZdWplIEZ5emlvbiBwxZlpIHVsb8W+ZW7DrS48L3A+CiAgICA8L3NlY3Rpb24+PC9kaXY+YDsKICAgIGNvbnN0IGRvY2tIb3N0PWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2RpdicpOwogICAgZG9jdW1lbnQuZG9jdW1lbnRFbGVtZW50LmFwcGVuZChkb2NrSG9zdCk7CiAgICBjb25zdCBkb2NrUm9vdD1kb2NrSG9zdC5hdHRhY2hTaGFkb3coe21vZGU6J29wZW4nfSk7CiAgICBjb25zdCBkb2NrU3R5bGU9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnc3R5bGUnKTsKICAgIGRvY2tTdHlsZS50ZXh0Q29udGVudD1yb290LnF1ZXJ5U2VsZWN0b3IoJ3N0eWxlJykudGV4dENvbnRlbnQrYAogICAgICAjdGhlcmFwaXN0cy1kb2Nre3Bvc2l0aW9uOmZpeGVkO3otaW5kZXg6MjE0NzQ4MzY0NTtkaXNwbGF5OmZsZXg7ZmxleC1kaXJlY3Rpb246Y29sdW1uO2FsaWduLWl0ZW1zOmZsZXgtc3RhcnQ7Z2FwOjhweH0KICAgICAgI3RoZXJhcGlzdHMtZG9ja3tvcGFjaXR5OjE7dHJhbnNpdGlvbjpvcGFjaXR5IC4xOHMgZWFzZX0KICAgICAgQG1lZGlhKGhvdmVyOmhvdmVyKSBhbmQgKHBvaW50ZXI6ZmluZSl7CiAgICAgICAgI3RoZXJhcGlzdHMtZG9ja1tkYXRhLWF1dG8taGlkZT0idHJ1ZSJdOm5vdCg6aG92ZXIpOm5vdCg6Zm9jdXMtd2l0aGluKTpub3QoOmhhcygjdGhlcmFwaXN0cy10b2dnbGVbYXJpYS1leHBhbmRlZD0idHJ1ZSJdKSl7b3BhY2l0eTowO3RyYW5zaXRpb24tZGVs",
      "YXk6LjM1c30KICAgICAgfQogICAgICBAbWVkaWEocHJlZmVycy1yZWR1Y2VkLW1vdGlvbjpyZWR1Y2UpeyN0aGVyYXBpc3RzLWRvY2t7dHJhbnNpdGlvbjpub25lIWltcG9ydGFudH19CiAgICAgICN0aGVyYXBpc3RzLXRvZ2dsZXt3aWR0aDphdXRvO21heC13aWR0aDoxMDAlO21pbi1oZWlnaHQ6MjhweDtwYWRkaW5nOjVweCA5cHg7Zm9udC1zaXplOjEycHg7bGluZS1oZWlnaHQ6MThweDtib3JkZXItcmFkaXVzOjVweDtib3gtc2hhZG93Om5vbmV9CiAgICAgICN0aGVyYXBpc3RzLXBhbmVse21heC1oZWlnaHQ6bWluKDU1dmgsY2FsYygxMDB2aCAtIDEwMHB4KSk7bWFyZ2luOjA7cGFkZGluZzoxMHB4O2JvcmRlci1yYWRpdXM6OHB4O2ZvbnQtc2l6ZToxMnB4fQogICAgICAjdGhlcmFwaXN0cy1wYW5lbCBidXR0b257cGFkZGluZzo3cHggOHB4O21hcmdpbi10b3A6NXB4O2JvcmRlci1yYWRpdXM6NXB4fQogICAgICAjdGhlcmFwaXN0cy1wYW5lbD5zdHJvbmcsI3RoZXJhcGlzdHMtcGFuZWw+cCwjdGhlcmFwaXN0cy1wYW5lbD5kZXRhaWxze2Rpc3BsYXk6bm9uZSFpbXBvcnRhbnR9CiAgICAgICN0aGVyYXBpc3RzLXBhbmVsIGJ1dHRvbjpmaXJzdC1vZi10eXBle21hcmdpbi10b3A6MH0KICAgICAgI3RoZXJhcGlzdHMtcGFuZWwgcHttYXJnaW46N3B4IDB9CiAgICAgICN0aGVyYXBpc3RzLXBhbmVsIGxpe3BhZGRpbmc6NnB4IDB9CiAgICBgOwogICAgY29uc3QgZG9jaz1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdkaXYnKTtkb2NrLmlkPSd0aGVyYXBp",
      "c3RzLWRvY2snO2RvY2suZGF0YXNldC5hdXRvSGlkZT0ndHJ1ZSc7ZG9jay5oaWRkZW49dHJ1ZTsKICAgIGRvY2suYXBwZW5kKHJvb3QuZ2V0RWxlbWVudEJ5SWQoJ3RoZXJhcGlzdHMtdG9nZ2xlJykpO2RvY2suYXBwZW5kKHJvb3QuZ2V0RWxlbWVudEJ5SWQoJ3RoZXJhcGlzdHMtcGFuZWwnKSk7CiAgICBkb2NrUm9vdC5hcHBlbmQoZG9ja1N0eWxlKTtkb2NrUm9vdC5hcHBlbmQoZG9jayk7CiAgICBjb25zdCBzZXR0aW5nc0hvc3Q9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnZGl2Jyk7CiAgICBkb2N1bWVudC5kb2N1bWVudEVsZW1lbnQuYXBwZW5kKHNldHRpbmdzSG9zdCk7CiAgICBjb25zdCBzZXR0aW5nc1Jvb3Q9c2V0dGluZ3NIb3N0LmF0dGFjaFNoYWRvdyh7bW9kZTonb3Blbid9KSxzZXR0aW5nc1N0eWxlPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3N0eWxlJyk7CiAgICBzZXR0aW5nc1N0eWxlLnRleHRDb250ZW50PXJvb3QucXVlcnlTZWxlY3Rvcignc3R5bGUnKS50ZXh0Q29udGVudCtgCiAgICAgICNzZXR0aW5ncy1kb2Nre3Bvc2l0aW9uOmZpeGVkO3otaW5kZXg6MjE0NzQ4MzY0NztkaXNwbGF5OmZsZXg7ZmxleC1kaXJlY3Rpb246Y29sdW1uO2FsaWduLWl0ZW1zOmZsZXgtc3RhcnQ7Z2FwOjhweH0KICAgICAgI3NldHRpbmdzLXRvZ2dsZXttYXJnaW46MDt3aWR0aDozMnB4O2hlaWdodDozMnB4O3BhZGRpbmc6MDtib3JkZXI6MDtib3JkZXItcmFkaXVzOjhweDtiYWNrZ3JvdW5kOiNlZDQzNzQ7Y29sb3I6d2hpdGU7Zm9udC1zaXplOjI3",
      "cHg7bGluZS1oZWlnaHQ6MTtib3gtc2hhZG93OjAgMnB4IDhweCAjMDAwMn0KICAgICAgI3NldHRpbmdze21hcmdpbjowO3BhZGRpbmc6MTZweDt3aWR0aDptaW4oNDIwcHgsY2FsYygxMDB2dyAtIDE2cHgpKTttYXgtaGVpZ2h0OmNhbGMoMTAwdmggLSA2NXB4KTtvdmVyZmxvdzphdXRvO2JhY2tncm91bmQ6d2hpdGU7Ym9yZGVyLXJhZGl1czoxMnB4O2JveC1zaGFkb3c6MCA4cHggMzJweCAjMDAwM30KICAgICAgI3NldHRpbmdzLWhlYWRlcntkaXNwbGF5OmZsZXg7YWxpZ24taXRlbXM6Y2VudGVyO2p1c3RpZnktY29udGVudDpzcGFjZS1iZXR3ZWVuO2dhcDoxMHB4O21hcmdpbi1ib3R0b206OHB4fQogICAgICAjc2V0dGluZ3MtaGVhZGVyIGgye21hcmdpbjowO2ZvbnQtc2l6ZToxOHB4fSNzZXR0aW5ncy1oZWFkZXIgYnV0dG9ue2JvcmRlcjowO2JhY2tncm91bmQ6bm9uZTtmb250LXNpemU6MjJweDtwYWRkaW5nOjAgNXB4fQogICAgYDsKICAgIGNvbnN0IHNldHRpbmdzRG9jaz1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdkaXYnKTtzZXR0aW5nc0RvY2suaWQ9J3NldHRpbmdzLWRvY2snOwogICAgY29uc3Qgc2V0dGluZ3NUb2dnbGU9cm9vdC5nZXRFbGVtZW50QnlJZCgnc2V0dGluZ3MtdG9nZ2xlJyk7CiAgICBzZXR0aW5nc1RvZ2dsZS5yZXBsYWNlQ2hpbGRyZW4oKTsKICAgIGNvbnN0IHBsdXNTeW1ib2w9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnc3BhbicpO3BsdXNTeW1ib2wudGV4dENvbnRlbnQ9JysnOwogICAgY29uc3QgdmVyc2lvbkJhZGdl",
      "PWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3NtYWxsJyk7dmVyc2lvbkJhZGdlLnRleHRDb250ZW50PVBMVVNfVkVSU0lPTjt2ZXJzaW9uQmFkZ2UuaWQ9J3NldHRpbmdzLXZlcnNpb24nO3ZlcnNpb25CYWRnZS5zdHlsZS5jc3NUZXh0PSdkaXNwbGF5OmlubGluZS1ibG9jazttYXJnaW4tbGVmdDo4cHg7Zm9udDo1MDAgMTJweC8xLjQgQXJpYWwsc2Fucy1zZXJpZjtjb2xvcjojNzc3O3doaXRlLXNwYWNlOm5vd3JhcCc7CiAgICBzZXR0aW5nc1RvZ2dsZS5hcHBlbmQocGx1c1N5bWJvbCk7c2V0dGluZ3NUb2dnbGUuZGF0YXNldC5meXppb25WZXJzaW9uPVBMVVNfVkVSU0lPTjsKICAgIHNldHRpbmdzVG9nZ2xlLnN0eWxlLmNzc1RleHQ9J2Rpc3BsYXk6ZmxleDthbGlnbi1pdGVtczpjZW50ZXI7anVzdGlmeS1jb250ZW50OmNlbnRlcjt3aWR0aDozMnB4O2hlaWdodDozMnB4O2ZvbnQtc2l6ZToyN3B4O2xpbmUtaGVpZ2h0OjEnOwogICAgc2V0dGluZ3NUb2dnbGUudGl0bGU9J05hc3RhdmVuw60gRnl6aW9uKyDCtyAnK1BMVVNfVkVSU0lPTjsKICAgIHNldHRpbmdzVG9nZ2xlLnNldEF0dHJpYnV0ZSgnYXJpYS1sYWJlbCcsJ090ZXbFmcOtdCBuYXN0YXZlbsOtIEZ5emlvbisgJytQTFVTX1ZFUlNJT04pO3NldHRpbmdzVG9nZ2xlLnNldEF0dHJpYnV0ZSgnYXJpYS1jb250cm9scycsJ3NldHRpbmdzJyk7CiAgICBjb25zdCBzZXR0aW5nc0JvZHk9cm9vdC5nZXRFbGVtZW50QnlJZCgnc2V0dGluZ3MnKTsKICAgIGNvbnN0IHNldHRpbmdzSGVhZGVyPWRvY3Vt",
      "ZW50LmNyZWF0ZUVsZW1lbnQoJ2RpdicpO3NldHRpbmdzSGVhZGVyLmlkPSdzZXR0aW5ncy1oZWFkZXInOwogICAgY29uc3Qgc2V0dGluZ3NUaXRsZT1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdoMicpO3NldHRpbmdzVGl0bGUudGV4dENvbnRlbnQ9J05hc3RhdmVuw60gRnl6aW9uKyc7c2V0dGluZ3NUaXRsZS5hcHBlbmQodmVyc2lvbkJhZGdlKTsKICAgIGNvbnN0IHNldHRpbmdzQ2xvc2U9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnYnV0dG9uJyk7c2V0dGluZ3NDbG9zZS5pZD0nc2V0dGluZ3MtY2xvc2UnO3NldHRpbmdzQ2xvc2UudHlwZT0nYnV0dG9uJztzZXR0aW5nc0Nsb3NlLnRleHRDb250ZW50PSfDlyc7c2V0dGluZ3NDbG9zZS5zZXRBdHRyaWJ1dGUoJ2FyaWEtbGFiZWwnLCdaYXbFmcOtdCBuYXN0YXZlbsOtIEZ5emlvbisnKTsKICAgIHNldHRpbmdzSGVhZGVyLmFwcGVuZChzZXR0aW5nc1RpdGxlKTtzZXR0aW5nc0hlYWRlci5hcHBlbmQoc2V0dGluZ3NDbG9zZSk7c2V0dGluZ3NCb2R5LnByZXBlbmQoc2V0dGluZ3NIZWFkZXIpOwogICAgc2V0dGluZ3NEb2NrLmFwcGVuZChzZXR0aW5nc1RvZ2dsZSk7c2V0dGluZ3NEb2NrLmFwcGVuZChzZXR0aW5nc0JvZHkpO3NldHRpbmdzUm9vdC5hcHBlbmQoc2V0dGluZ3NTdHlsZSk7c2V0dGluZ3NSb290LmFwcGVuZChzZXR0aW5nc0RvY2spOwogICAgY29uc3QgZWwgPSBpZCA9PiByb290LmdldEVsZW1lbnRCeUlkKGlkKXx8ZG9ja1Jvb3QuZ2V0RWxlbWVudEJ5SWQoaWQpfHxzZXR0aW5nc1Jvb3Qu",
      "Z2V0RWxlbWVudEJ5SWQoaWQpOwogICAgY29uc3QgcGF0aWVudERheXM9bmV3IE1hcCgpOwogICAgZm9yKGNvbnN0IFtkYXksdGV4dF1vZiBbWzEsJ1BvJ10sWzIsJ8OadCddLFszLCdTdCddLFs0LCfEjHQnXSxbNSwnUMOhJ11dKXsKICAgICAgY29uc3QgbGFiZWw9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnbGFiZWwnKSxpbnB1dD1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdpbnB1dCcpLGNhcHRpb249ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnc3BhbicpOwogICAgICBpbnB1dC50eXBlPSdjaGVja2JveCc7aW5wdXQuY2hlY2tlZD10cnVlO2NhcHRpb24udGV4dENvbnRlbnQ9dGV4dDtpbnB1dC5zZXRBdHRyaWJ1dGUoJ2FyaWEtbGFiZWwnLGBNb8W+bm9zdGkgcGFjaWVudGE6ICR7dGV4dH1gKTsKICAgICAgbGFiZWwuYXBwZW5kKGlucHV0KTtsYWJlbC5hcHBlbmQoY2FwdGlvbik7ZWwoJ3BhdGllbnQtd2Vla2RheXMnKS5hcHBlbmQobGFiZWwpO3BhdGllbnREYXlzLnNldChkYXksaW5wdXQpOwogICAgfQogICAgZnVuY3Rpb24gcmVhZFBhdGllbnRQcmVmZXJlbmNlcygpe3JldHVybiB2YWxpZGF0ZVBhdGllbnRQcmVmZXJlbmNlcyh7ZGF5czpbLi4ucGF0aWVudERheXNdLmZpbHRlcigoWyxpbnB1dF0pPT5pbnB1dC5jaGVja2VkKS5tYXAoKFtkYXldKT0+ZGF5KSxmcm9tOmVsKCdwYXRpZW50LWZyb20nKS52YWx1ZSx0bzplbCgncGF0aWVudC10bycpLnZhbHVlfSk7fQogICAgZnVuY3Rpb24gcG9zaXRpb25TZXR0aW5nc0RvY2soKXsKICAgICAgY29u",
      "c3QgbG9nb3M9Wy4uLmRvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGwoJ2ltZycpXS5maWx0ZXIoaW1hZ2U9PnsKICAgICAgICBjb25zdCBib3g9aW1hZ2UuZ2V0Qm91bmRpbmdDbGllbnRSZWN0KCk7CiAgICAgICAgcmV0dXJuIGltYWdlLmdldENsaWVudFJlY3RzKCkubGVuZ3RoJiZib3gubGVmdDwzMDAmJmJveC50b3A+PTAmJmJveC50b3A8MTgwJiZib3gud2lkdGg+PTcwJiZib3guaGVpZ2h0Pj0xNSYmL2Z5emlvbnxsb2dvL2kudGVzdChgJHtpbWFnZS5hbHR9ICR7aW1hZ2UuZ2V0QXR0cmlidXRlKCdzcmMnKXx8Jyd9YCk7CiAgICAgIH0pLnNvcnQoKGEsYik9PmEuZ2V0Qm91bmRpbmdDbGllbnRSZWN0KCkudG9wLWIuZ2V0Qm91bmRpbmdDbGllbnRSZWN0KCkudG9wKTsKICAgICAgY29uc3QgbG9nbz1sb2dvc1swXT8uZ2V0Qm91bmRpbmdDbGllbnRSZWN0KCk7CiAgICAgIGNvbnN0IGxlZnQ9TWF0aC5tYXgoOCxNYXRoLm1pbihsb2dvPy5sZWZ0Pz84LGlubmVyV2lkdGgtNjApKTsKICAgICAgY29uc3QgdG9wPU1hdGgubWF4KDQsTWF0aC5taW4obG9nbz9sb2dvLnRvcC0zODo4LGlubmVySGVpZ2h0LTUyKSk7CiAgICAgIHNldHRpbmdzRG9jay5zdHlsZS5sZWZ0PWxlZnQrJ3B4JztzZXR0aW5nc0RvY2suc3R5bGUudG9wPXRvcCsncHgnOwogICAgICBzZXR0aW5nc0JvZHkuc3R5bGUud2lkdGg9TWF0aC5tYXgoMTUwLE1hdGgubWluKDQyMCxpbm5lcldpZHRoLWxlZnQtOCkpKydweCc7CiAgICAgIHNldHRpbmdzQm9keS5zdHlsZS5tYXhIZWlnaHQ9TWF0",
      "aC5tYXgoMTAwLGlubmVySGVpZ2h0LXRvcC01MCkrJ3B4JzsKICAgIH0KICAgIHdpbmRvdy5hZGRFdmVudExpc3RlbmVyKCdyZXNpemUnLHBvc2l0aW9uU2V0dGluZ3NEb2NrKTt3aW5kb3cuYWRkRXZlbnRMaXN0ZW5lcignc2Nyb2xsJyxwb3NpdGlvblNldHRpbmdzRG9jayx0cnVlKTsKICAgIHBvc2l0aW9uU2V0dGluZ3NEb2NrKCk7CiAgICBsZXQgdGhlcmFwaXN0TW9kdWxlRW5hYmxlZD10cnVlOwogICAgZnVuY3Rpb24gcG9zaXRpb25UaGVyYXBpc3REb2NrKCl7CiAgICAgIGlmKCF0aGVyYXBpc3RNb2R1bGVFbmFibGVkKXsKICAgICAgICBkb2NrLmhpZGRlbj10cnVlO2RvY2tSb290LmdldEVsZW1lbnRCeUlkKCd0aGVyYXBpc3RzLXBhbmVsJykuaGlkZGVuPXRydWU7CiAgICAgICAgZG9ja1Jvb3QuZ2V0RWxlbWVudEJ5SWQoJ3RoZXJhcGlzdHMtdG9nZ2xlJykuc2V0QXR0cmlidXRlKCdhcmlhLWV4cGFuZGVkJywnZmFsc2UnKTtyZXR1cm47CiAgICAgIH0KICAgICAgY29uc3QgZmllbGRzPVsuLi5kb2N1bWVudC5xdWVyeVNlbGVjdG9yQWxsKCdsYWJlbC5xLXNlbGVjdC0tbXVsdGlwbGUnKV0uZmlsdGVyKGU9PmUuZ2V0Q2xpZW50UmVjdHMoKS5sZW5ndGgmJgogICAgICAgIC9eKHRlcmFwZXV0aXx0aGVyYXBpc3RzKVxiLy50ZXN0KG5vcm1hbGl6ZShlLnF1ZXJ5U2VsZWN0b3IoJy5xLWZpZWxkX19uYXRpdmUgLmVsbGlwc2lzJyk/LnRleHRDb250ZW50KSkpOwogICAgICBpZihmaWVsZHMubGVuZ3RoIT09MSl7ZG9jay5oaWRkZW49dHJ1ZTtyZXR1",
      "cm47fQogICAgICBjb25zdCBib3g9ZmllbGRzWzBdLmdldEJvdW5kaW5nQ2xpZW50UmVjdCgpOwogICAgICBpZihib3guYm90dG9tPDB8fGJveC5ib3R0b20+aW5uZXJIZWlnaHQtNDB8fGJveC5yaWdodDw9MHx8Ym94LmxlZnQ+PWlubmVyV2lkdGgpe2RvY2suaGlkZGVuPXRydWU7cmV0dXJuO30KICAgICAgZG9jay5oaWRkZW49ZmFsc2U7CiAgICAgIGNvbnN0IHdpZHRoPU1hdGgubWluKE1hdGgubWF4KDE4MCxib3gud2lkdGgpLGlubmVyV2lkdGgtMTYpOwogICAgICBjb25zdCBsZWZ0PU1hdGgubWF4KDgsTWF0aC5taW4oYm94LmxlZnQsaW5uZXJXaWR0aC13aWR0aC04KSk7CiAgICAgIGRvY2suc3R5bGUubGVmdD1sZWZ0KydweCc7ZG9jay5zdHlsZS50b3A9KGJveC5ib3R0b20rNikrJ3B4Jztkb2NrLnN0eWxlLndpZHRoPXdpZHRoKydweCc7CiAgICAgIGNvbnN0IG1lbnU9ZG9ja1Jvb3QuZ2V0RWxlbWVudEJ5SWQoJ3RoZXJhcGlzdHMtcGFuZWwnKTsKICAgICAgbWVudS5zdHlsZS53aWR0aD1NYXRoLm1pbigzMDAsaW5uZXJXaWR0aC1sZWZ0LTgpKydweCc7CiAgICAgIG1lbnUuc3R5bGUubWF4SGVpZ2h0PU1hdGgubWF4KDgwLGlubmVySGVpZ2h0LWJveC5ib3R0b20tNjIpKydweCc7CiAgICB9CiAgICB3aW5kb3cuYWRkRXZlbnRMaXN0ZW5lcigncmVzaXplJyxwb3NpdGlvblRoZXJhcGlzdERvY2spOwogICAgd2luZG93LmFkZEV2ZW50TGlzdGVuZXIoJ3Njcm9sbCcscG9zaXRpb25UaGVyYXBpc3REb2NrLHRydWUpOwogICAgY29uc3QgZG9ja09i",
      "c2VydmVyPW5ldyBSZXNpemVPYnNlcnZlcihwb3NpdGlvblRoZXJhcGlzdERvY2spOwogICAgZG9ja09ic2VydmVyLm9ic2VydmUoZG9jdW1lbnQuZG9jdW1lbnRFbGVtZW50KTsKICAgIHBvc2l0aW9uVGhlcmFwaXN0RG9jaygpOwogICAgZWwoJ2Zyb20nKS52YWx1ZSA9IHBhcnRzKERhdGUubm93KCkpLmRhdGU7CiAgICBsZXQgcHJldmlld1NlcXVlbmNlID0gMDsKICAgIGFzeW5jIGZ1bmN0aW9uIG9wZW5TbG90UHJldmlldyhzbG90LCByZXR1cm5Gb2N1cykgewogICAgICBjb25zdCBzZXF1ZW5jZSA9ICsrcHJldmlld1NlcXVlbmNlLCBwcmV2aW91c0ZvY3VzID0gcmV0dXJuRm9jdXMgfHwgcm9vdC5hY3RpdmVFbGVtZW50OwogICAgICBjb25zdCBvbGQgPSByb290LmdldEVsZW1lbnRCeUlkKCdzbG90LXByZXZpZXcnKTsgaWYob2xkKW9sZC5yZW1vdmUoKTsKICAgICAgY29uc3Qgb3ZlcmxheSA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2RpdicpOyBvdmVybGF5LmlkPSdzbG90LXByZXZpZXcnOwogICAgICBvdmVybGF5LnN0eWxlLmNzc1RleHQ9J3Bvc2l0aW9uOmZpeGVkO2luc2V0OjA7YmFja2dyb3VuZDojMDAwNjt6LWluZGV4OjIxNDc0ODM2NDc7ZGlzcGxheTpmbGV4O2FsaWduLWl0ZW1zOmNlbnRlcjtqdXN0aWZ5LWNvbnRlbnQ6Y2VudGVyO3BhZGRpbmc6MTJweCc7CiAgICAgIGNvbnN0IGRpYWxvZz1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdzZWN0aW9uJyk7ZGlhbG9nLnNldEF0dHJpYnV0ZSgncm9sZScsJ2RpYWxvZycpO2RpYWxvZy5z",
      "ZXRBdHRyaWJ1dGUoJ2FyaWEtbW9kYWwnLCd0cnVlJyk7ZGlhbG9nLnNldEF0dHJpYnV0ZSgnYXJpYS1sYWJlbCcsJ0tvbnRyb2xuw60gbsOhaGxlZCB0ZXJtw61udScpOwogICAgICBkaWFsb2cuc3R5bGUuY3NzVGV4dD0nYmFja2dyb3VuZDp3aGl0ZTtjb2xvcjojMjAzNzQzO2JvcmRlci1yYWRpdXM6MTJweDt3aWR0aDptaW4oNjUwcHgsOTV2dyk7bWF4LWhlaWdodDo5MnZoO292ZXJmbG93OmF1dG87cGFkZGluZzoyMHB4O2JveC1zaGFkb3c6MCAxMnB4IDUwcHggIzAwMDUnOwogICAgICBjb25zdCB0aXRsZT1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdoMicpO3RpdGxlLnRleHRDb250ZW50PSdLb250cm9sbsOtIG7DoWhsZWQgwrcgJytzbG90LnRpdGxlOwogICAgICBjb25zdCBjbG9zZT1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdidXR0b24nKTtjbG9zZS50eXBlPSdidXR0b24nO2Nsb3NlLnRleHRDb250ZW50PSdaYXbFmcOtdCBuw6FobGVkJzsKICAgICAgY29uc3Qgbm90ZT1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdwJyk7bm90ZS5zZXRBdHRyaWJ1dGUoJ3JvbGUnLCdzdGF0dXMnKTtub3RlLnRleHRDb250ZW50PSdOYcSNw610w6FtIGFrdHXDoWxuw60gcm96dnJoIGEgb2JzYXplbm9zdCBkbmXigKYnOwogICAgICBjb25zdCBjb250ZW50PWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2RpdicpOwogICAgICBjb25zdCBnbz1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdidXR0b24nKTtnby50eXBlPSdidXR0b24nO2dvLnRleHRDb250ZW50PSdPdGV2",
      "xZnDrXQgdiBrYWxlbmTDocWZaSc7Z28uZGlzYWJsZWQ9dHJ1ZTsKICAgICAgY29uc3QgaW5mbz1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdwJyk7aW5mby5zdHlsZS5mb250U2l6ZT0nMTJweCc7aW5mby50ZXh0Q29udGVudD0nUG91emUgb2JzYXplbm9zdCB2eWJyYW7DqWhvIHRlcmFwZXV0YS4gQmV6IGptZW4gcGFjaWVudMWvLiBLb2xpemUga2xpZW50YSB1IGppbsO9Y2ggdGVyYXBldXTFryBuZWpzb3Ugb3bEm8WZZW55LiBOw6FobGVkIG5pYyBuZXJlemVydnVqZSBhbmkgbmVwxZllZHZ5cGzFiHVqZSBrbGllbnRhLic7CiAgICAgIGRpYWxvZy5hcHBlbmQodGl0bGUsY2xvc2Usbm90ZSxjb250ZW50LGluZm8sZ28pO292ZXJsYXkuYXBwZW5kKGRpYWxvZyk7cm9vdC5hcHBlbmQob3ZlcmxheSk7CiAgICAgIGNvbnN0IGNvbnRyb2xsZXI9bmV3IEFib3J0Q29udHJvbGxlcigpO2xldCB0aW1lcj1udWxsOwogICAgICBjb25zdCBkaXNtaXNzPSgpPT57Y29udHJvbGxlci5hYm9ydCgpO2NsZWFySW50ZXJ2YWwodGltZXIpO292ZXJsYXkucmVtb3ZlKCk7aWYoc2VxdWVuY2U9PT1wcmV2aWV3U2VxdWVuY2UpcHJldmlld1NlcXVlbmNlKys7cHJldmlvdXNGb2N1cz8uZm9jdXMoKTt9OwogICAgICBjbG9zZS5vbmNsaWNrPWRpc21pc3M7b3ZlcmxheS5vbmNsaWNrPWU9PntpZihlLnRhcmdldD09PW92ZXJsYXkpZGlzbWlzcygpO307CiAgICAgIG92ZXJsYXkub25rZXlkb3duPWU9PntpZihlLmtleT09PSdFc2NhcGUnKXtlLnN0b3BQcm9wYWdhdGlvbigpO2Rp",
      "c21pc3MoKTt9aWYoZS5rZXk9PT0nVGFiJyl7Y29uc3QgYnV0dG9ucz1bY2xvc2UsLi4uKCFnby5kaXNhYmxlZD9bZ29dOltdKV07aWYoZS5zaGlmdEtleSYmcm9vdC5hY3RpdmVFbGVtZW50PT09YnV0dG9uc1swXSl7ZS5wcmV2ZW50RGVmYXVsdCgpO2J1dHRvbnMuYXQoLTEpLmZvY3VzKCk7fWVsc2UgaWYoIWUuc2hpZnRLZXkmJnJvb3QuYWN0aXZlRWxlbWVudD09PWJ1dHRvbnMuYXQoLTEpKXtlLnByZXZlbnREZWZhdWx0KCk7YnV0dG9uc1swXS5mb2N1cygpO319fTtjbG9zZS5mb2N1cygpOwogICAgICBjb25zdCB0aW1lb3V0PXNldFRpbWVvdXQoKCk9PmNvbnRyb2xsZXIuYWJvcnQoKSxUSU1FT1VUUy5wcmV2aWV3KTsKICAgICAgdHJ5IHsKICAgICAgICBpZighc3RhdGUudHJhbnNwb3J0KXRocm93IEVycm9yKCdOZWpwcnZlIG90ZXbFmWV0ZSBrYWxlbmTDocWZIEZ5emlvbnUgcHJvIG5hxI10ZW7DrSBwxZlpaGzDocWhZW7DrS4nKTsKICAgICAgICBjb25zdCBjaGFuZ2VzPXN0YXRlLmNoYW5nZXMsbG9hZGVkPURhdGUubm93KCksYXV0aD1zdGF0ZS50cmFuc3BvcnQsZGF0ZT1wYXJ0cyhzbG90LnN0YXJ0KS5kYXRlOwogICAgICAgIGNvbnN0IHJlc291cmNlcz1hcnJheU9mKGF3YWl0IHJlYWRBcGkoJ2h0dHBzOi8vYXBpLmZ5emlvbi5jei92MS9jYWxlbmRhci11c2Vycy9yZXNvdXJjZXMvJyxhdXRoLGNvbnRyb2xsZXIuc2lnbmFsKSk7CiAgICAgICAgY29uc3QgcmVzb3VyY2U9cmVzb3VyY2VzLmZpbmQocj0+ci5pZD09PXNsb3QucmVzb3VyY2VJ",
      "ZCk7aWYoIXJlc291cmNlKXRocm93IEVycm9yKCdUZXJhcGV1dCBqacW+IG5lbsOtIGRvc3R1cG7DvS4nKTsKICAgICAgICBjb25zdCB1cmw9bmV3IFVSTCgnaHR0cHM6Ly9hcGkuZnl6aW9uLmN6L3YxL2NhbGVuZGFyLXVzZXJzL2V2ZW50cy8nKTsKICAgICAgICB1cmwuc2VhcmNoUGFyYW1zLnNldCgnc3RhcnQnLG5ldyBEYXRlKGxvY2FsTXMoZGF0ZSwnMDA6MDA6MDAnKSkudG9JU09TdHJpbmcoKSk7dXJsLnNlYXJjaFBhcmFtcy5zZXQoJ2VuZCcsbmV3IERhdGUobG9jYWxNcyhuZXh0RGF5KGRhdGUpLCcwMDowMDowMCcpKS50b0lTT1N0cmluZygpKTt1cmwuc2VhcmNoUGFyYW1zLmFwcGVuZCgndXNlcl9pZHMnLHNsb3QucmVzb3VyY2VJZCk7CiAgICAgICAgY29uc3QgZXZlbnRzPWF2YWlsYWJpbGl0eU9ubHkoYXJyYXlPZihhd2FpdCByZWFkQXBpKHVybC5ocmVmLGF1dGgsY29udHJvbGxlci5zaWduYWwpKSk7CiAgICAgICAgaWYoc2VxdWVuY2UhPT1wcmV2aWV3U2VxdWVuY2V8fCFvdmVybGF5LmlzQ29ubmVjdGVkKXJldHVybjsKICAgICAgICBpZihjaGFuZ2VzIT09c3RhdGUuY2hhbmdlc3x8RGF0ZS5ub3coKS1sb2FkZWQ+PU1BWF9BR0UpdGhyb3cgRXJyb3IoJ0RhdGEgc2UgYsSbaGVtIG5hxI3DrXTDoW7DrSB6bcSbbmlsYS4gT3RldsWZZXRlIG7DoWhsZWQgem5vdnUuJyk7CiAgICAgICAgY29uc3QgbW9kZWw9cHJldmlld01vZGVsKHNsb3QscmVzb3VyY2UsZXZlbnRzLERhdGUubm93KCkscHJlZmVyZW5jZXMuaW5jbHVkZU92ZXJ0aW1lLHBy",
      "ZWZlcmVuY2VzKTsKICAgICAgICBub3RlLnRleHRDb250ZW50PWRhdGUrJyDCtyAnK3BhcnRzKHNsb3Quc3RhcnQpLnRpbWUuc2xpY2UoMCw1KSsn4oCTJytwYXJ0cyhzbG90LmVuZCkudGltZS5zbGljZSgwLDUpKycgwrcgJysobW9kZWwuZnJlZT8nVGVybcOtbiBqZSBwb2RsZSBha3R1w6FsbsOtY2ggZGF0IHZvbG7DvS4nOidUZXJtw61uIGppxb4gbmVuw60gZG9zdHVwbsO9IG5lYm8gamUgbWltbyBwcmFjb3Zuw60gcm96dnJoLicpOwogICAgICAgIG5vdGUuc3R5bGUuY29sb3I9bW9kZWwuZnJlZT8nIzE0NzM0Zic6JyNhZTMwMzAnOwogICAgICAgIGNvbnN0IGhvdXJzPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3AnKTtob3Vycy5zdHlsZS5jc3NUZXh0PSdwYWRkaW5nOjEwcHggMTJweDtib3JkZXI6MnB4IHNvbGlkICMxNzZiNTA7Ym9yZGVyLXJhZGl1czo2cHg7YmFja2dyb3VuZDojZWRmOGYxO2NvbG9yOiMxMjRkM2E7Zm9udC13ZWlnaHQ6NzAwJzsKICAgICAgICBjb25zdCBob3VyVGV4dD1tcz0+bXM9PT1tb2RlbC50bz8nMjQ6MDAnOnBhcnRzKG1zKS50aW1lLnNsaWNlKDAsNSk7CiAgICAgICAgaG91cnMudGV4dENvbnRlbnQ9J1ByYWNvdm7DrSBkb2JhIMK3ICcrc2xvdC50aXRsZSsnOiAnKyhtb2RlbC53b3JraW5nLmxlbmd0aD9tb2RlbC53b3JraW5nLm1hcChwZXJpb2Q9PmhvdXJUZXh0KHBlcmlvZC5zdGFydCkrJ+KAkycraG91clRleHQocGVyaW9kLmVuZCkpLmpvaW4oJyBhICcpOidWIHRlbnRvIGRlbiBuZW3DoSBwcmFjb3Zuw60gZG9i",
      "dS4nKTtjb250ZW50LmFwcGVuZChob3Vycyk7CiAgICAgICAgY29uc3QgbGVnZW5kPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3AnKTtsZWdlbmQuc3R5bGUuY3NzVGV4dD0nZm9udC1zaXplOjEycHg7Y29sb3I6IzQ3NTU2OSc7bGVnZW5kLnRleHRDb250ZW50PSdaZWxlbsOpIHBvemFkw606IHByYWNvdm7DrSBkb2JhIHBvZGxlIG5hc3RhdmVuw60gcMWZZXPEjWFzxa8uIMWgZWTDqSBwb3phZMOtOiBtaW1vIHByYWNvdm7DrSBkb2J1LiBNb2TFmWU6IG9ic2F6ZW5vLiBPcmFuxb5vdsSbOiBvYsSbZCwga3RlcsO9IGJsb2t1amUgaGxlZMOhbsOtLic7Y29udGVudC5hcHBlbmQobGVnZW5kKTsKICAgICAgICBjb25zdCBzY3JvbGxlcj1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdkaXYnKTtzY3JvbGxlci5zdHlsZS5jc3NUZXh0PSdoZWlnaHQ6MzYwcHg7b3ZlcmZsb3c6YXV0bztib3JkZXI6MXB4IHNvbGlkICNjYmRhZGM7Ym9yZGVyLXJhZGl1czo4cHg7bWFyZ2luOjEycHggMCc7CiAgICAgICAgY29uc3QgdGltZWxpbmU9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnZGl2Jyk7Y29uc3QgdG90YWw9KG1vZGVsLnRvLW1vZGVsLmZyb20pL01JTjt0aW1lbGluZS5zdHlsZS5jc3NUZXh0PSdwb3NpdGlvbjpyZWxhdGl2ZTtiYWNrZ3JvdW5kOiNlNWU3ZWI7bWFyZ2luLWxlZnQ6NTJweDtoZWlnaHQ6Jyt0b3RhbCsncHgnO3Njcm9sbGVyLmFwcGVuZCh0aW1lbGluZSk7Y29udGVudC5hcHBlbmQoc2Nyb2xsZXIpOwogICAgICAgIGZvcihjb25zdCBwZXJpb2Qgb2Yg",
      "bW9kZWwud29ya2luZyl7Y29uc3Qgc2hhZGU9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnZGl2Jyk7c2hhZGUuc3R5bGUuY3NzVGV4dD0ncG9zaXRpb246YWJzb2x1dGU7bGVmdDowO3JpZ2h0OjA7YmFja2dyb3VuZDojZWRmOGYxO3RvcDonKygocGVyaW9kLnN0YXJ0LW1vZGVsLmZyb20pL01JTikrJ3B4O2hlaWdodDonKygocGVyaW9kLmVuZC1wZXJpb2Quc3RhcnQpL01JTikrJ3B4Jzt0aW1lbGluZS5hcHBlbmQoc2hhZGUpO30KICAgICAgICBmb3IobGV0IHQ9bW9kZWwuZnJvbTt0PG1vZGVsLnRvO3QrPTMwKk1JTil7Y29uc3QgbGluZT1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdkaXYnKTtsaW5lLnN0eWxlLmNzc1RleHQ9J3Bvc2l0aW9uOmFic29sdXRlO2xlZnQ6MDtyaWdodDowO2JvcmRlci10b3A6MXB4IHNvbGlkICNlNGU5ZWI7dG9wOicrKCh0LW1vZGVsLmZyb20pL01JTikrJ3B4Jztjb25zdCBsYWJlbD1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdzcGFuJyk7bGFiZWwuc3R5bGUuY3NzVGV4dD0ncG9zaXRpb246YWJzb2x1dGU7bGVmdDotNDhweDt0b3A6MDtmb250LXNpemU6MTFweCc7bGFiZWwudGV4dENvbnRlbnQ9cGFydHModCkudGltZS5zbGljZSgwLDUpO2xpbmUuYXBwZW5kKGxhYmVsKTt0aW1lbGluZS5hcHBlbmQobGluZSk7fQogICAgICAgIGZ1bmN0aW9uIGJsb2NrKHN0YXJ0LGVuZCxsYWJlbCxjb2xvcixsZWZ0LHJpZ2h0KXtjb25zdCBiPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2RpdicpO2Iuc3R5bGUuY3NzVGV4dD0ncG9zaXRp",
      "b246YWJzb2x1dGU7b3ZlcmZsb3c6aGlkZGVuO2JvcmRlcjoxcHggc29saWQgIzU3N2I4Njtib3JkZXItcmFkaXVzOjRweDtwYWRkaW5nOjNweDtmb250LXNpemU6MTJweDt0b3A6JysoKHN0YXJ0LW1vZGVsLmZyb20pL01JTikrJ3B4O2hlaWdodDonKygoZW5kLXN0YXJ0KS9NSU4pKydweDtiYWNrZ3JvdW5kOicrY29sb3IrJztsZWZ0OicrbGVmdCsnO3JpZ2h0OicrcmlnaHQ7Yi50ZXh0Q29udGVudD1sYWJlbCsnICcrcGFydHMoc3RhcnQpLnRpbWUuc2xpY2UoMCw1KSsn4oCTJytwYXJ0cyhlbmQpLnRpbWUuc2xpY2UoMCw1KTt0aW1lbGluZS5hcHBlbmQoYik7fQogICAgICAgIGZvcihjb25zdCBldmVudCBvZiBtb2RlbC5idXN5KWJsb2NrKGV2ZW50LnN0YXJ0LGV2ZW50LmVuZCxldmVudC5pc0x1bmNoPydPYsSbZCc6J09ic2F6ZW5vJyxldmVudC5pc0x1bmNoPycjZmZlMGIyJzonI2RjZTlmMScsJzRweCcsJzQ4JScpOwogICAgICAgIGJsb2NrKHNsb3Quc3RhcnQsc2xvdC5lbmQsJ07DoXZyaCcsbW9kZWwuZnJlZT8nI2M4ZjRkYic6JyNmZmQyZDInLCc1NCUnLCc0cHgnKTtzY3JvbGxlci5zY3JvbGxUb3A9TWF0aC5tYXgoMCwoc2xvdC5zdGFydC1tb2RlbC5mcm9tKS9NSU4tMTAwKTsKICAgICAgICBmb3IoY29uc3QgcGVyaW9kIG9mIG1vZGVsLndvcmtpbmcpewogICAgICAgICAgZm9yKGNvbnN0IFt0aW1lLGxhYmVsLGlzU3RhcnRdIG9mIFtbcGVyaW9kLnN0YXJ0LCdaYcSNw6F0ZWsgcHJhY292bsOtIGRvYnknLHRydWVdLFtwZXJpb2QuZW5kLCdL",
      "b25lYyBwcmFjb3Zuw60gZG9ieScsZmFsc2VdXSl7CiAgICAgICAgICAgIGNvbnN0IGJvdW5kYXJ5PWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2RpdicpO2JvdW5kYXJ5LnN0eWxlLmNzc1RleHQ9J3Bvc2l0aW9uOmFic29sdXRlO2xlZnQ6MDtyaWdodDowO2JvcmRlci10b3A6M3B4IHNvbGlkICMxNzZiNTA7ei1pbmRleDozO3BvaW50ZXItZXZlbnRzOm5vbmU7dG9wOicrKCh0aW1lLW1vZGVsLmZyb20pL01JTikrJ3B4JzsKICAgICAgICAgICAgY29uc3QgY2FwdGlvbj1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdzcGFuJyk7Y2FwdGlvbi5zdHlsZS5jc3NUZXh0PSdwb3NpdGlvbjphYnNvbHV0ZTtyaWdodDoycHg7cGFkZGluZzoycHggNnB4O2JhY2tncm91bmQ6IzE3NmI1MDtjb2xvcjp3aGl0ZTtmb250LXNpemU6MTJweDtmb250LXdlaWdodDo3MDA7Ym9yZGVyLXJhZGl1czozcHg7JysoaXNTdGFydCYmdGltZT5tb2RlbC5mcm9tfHx0aW1lPT09bW9kZWwudG8/J2JvdHRvbTozcHgnOid0b3A6MXB4Jyk7CiAgICAgICAgICAgIGNhcHRpb24udGV4dENvbnRlbnQ9bGFiZWwrJyAnK2hvdXJUZXh0KHRpbWUpO2JvdW5kYXJ5LmFwcGVuZChjYXB0aW9uKTt0aW1lbGluZS5hcHBlbmQoYm91bmRhcnkpOwogICAgICAgICAgfQogICAgICAgIH0KICAgICAgICBnby5kaXNhYmxlZD0hbW9kZWwuZnJlZTsKICAgICAgICB0aW1lcj1zZXRJbnRlcnZhbCgoKT0+e2lmKGNoYW5nZXMhPT1zdGF0ZS5jaGFuZ2VzfHxEYXRlLm5vdygpLWxvYWRlZD49TUFYX0FHRSl7Z28u",
      "ZGlzYWJsZWQ9dHJ1ZTtub3RlLnN0eWxlLmNvbG9yPScjYWUzMDMwJztub3RlLnRleHRDb250ZW50PSdOw6FobGVkIGppxb4gbmVuw60gYWt0dcOhbG7DrS4gWmF2xZlldGUgamVqIGEgb3RldsWZZXRlIHpub3Z1Lic7Y2xlYXJJbnRlcnZhbCh0aW1lcik7fX0sNTAwKTsKICAgICAgICBnby5vbmNsaWNrPWFzeW5jKCk9PntpZihjaGFuZ2VzIT09c3RhdGUuY2hhbmdlc3x8RGF0ZS5ub3coKS1sb2FkZWQ+PU1BWF9BR0Upe2dvLmRpc2FibGVkPXRydWU7bm90ZS50ZXh0Q29udGVudD0nRGF0YSB6YXN0YXJhbGEuIE90ZXbFmWV0ZSBuw6FobGVkIHpub3Z1Lic7cmV0dXJuO31kaXNtaXNzKCk7bmF2aWdhdGluZz10cnVlO3JlbmRlcigpO3RyeXtlbCgnbmF2aWdhdGlvbicpLnRleHRDb250ZW50PWF3YWl0IG5hdmlnYXRlVG9TbG90KHNsb3Qsc2xvdC5yZXNvdXJjZUlkKTt9Y2F0Y2goZSl7ZWwoJ25hdmlnYXRpb24nKS50ZXh0Q29udGVudD1lLm1lc3NhZ2U7fWZpbmFsbHl7bmF2aWdhdGluZz1mYWxzZTtyZW5kZXIoKTt9fTsKICAgICAgfSBjYXRjaChlKXtpZihzZXF1ZW5jZT09PXByZXZpZXdTZXF1ZW5jZSYmb3ZlcmxheS5pc0Nvbm5lY3RlZClub3RlLnRleHRDb250ZW50PSdOw6FobGVkIG5lbHplIG92xJvFmWl0OiAnKyhjb250cm9sbGVyLnNpZ25hbC5hYm9ydGVkPydOYcSNw610w6Fuw60gYnlsbyB6cnXFoWVubyBuZWJvIHZ5cHLFoWVsIMSNYXMuJzplLm1lc3NhZ2UpO30KICAgICAgZmluYWxseXtjbGVhclRpbWVvdXQodGltZW91dCk7fQogICAgfQog",
      "ICAgY29uc3QgY2xlYXIgPSAoKSA9PiB7IGVsKCdyZXN1bHRzJykucmVwbGFjZUNoaWxkcmVuKCk7IGVsKCdtZXNzYWdlJykudGV4dENvbnRlbnQgPSAnJzsgZWwoJ3NuYXBzaG90JykudGV4dENvbnRlbnQgPSAnJzsgZWwoJ25hdmlnYXRpb24nKS50ZXh0Q29udGVudCA9ICcnOyB9OwogICAgbGV0IG5hdmlnYXRpbmcgPSBmYWxzZSwgcHJlcGFyYXRpb25Db250cm9sbGVyPW51bGw7CiAgICBjb25zdCBTRVRUSU5HU19LRVkgPSAnZnl6aW9uLWZyZWUtc2xvdHMtaGlkZGVuLXRoZXJhcGlzdHMtdjEnOwogICAgbGV0IHNldHRpbmdzRXJyb3IgPSAnJzsKICAgIGNvbnN0IHBlcm1hbmVudGx5SGlkZGVuID0gbmV3IFNldCgpOwogICAgdHJ5IHsKICAgICAgY29uc3Qgc3RvcmVkID0gSlNPTi5wYXJzZShsb2NhbFN0b3JhZ2UuZ2V0SXRlbShTRVRUSU5HU19LRVkpIHx8ICdbXScpOwogICAgICBpZiAoIUFycmF5LmlzQXJyYXkoc3RvcmVkKSB8fCBzdG9yZWQuc29tZShpZCA9PiB0eXBlb2YgaWQgIT09ICdzdHJpbmcnKSkgdGhyb3cgRXJyb3IoJ05lcGxhdG7DqSB1bG/FvmVuw6kgbmFzdGF2ZW7DrS4nKTsKICAgICAgZm9yIChjb25zdCBpZCBvZiBzdG9yZWQpIHBlcm1hbmVudGx5SGlkZGVuLmFkZChpZCk7CiAgICB9IGNhdGNoIChfKSB7IHNldHRpbmdzRXJyb3IgPSAnVWxvxb5lbsOpIG5hc3RhdmVuw60gbmVsemUgcMWZZcSNw61zdC4gWmtvbnRyb2x1anRlIHbDvWLEm3IgdGVyYXBldXTFry4nOyB9CiAgICBjb25zdCBzZXR0aW5nc0lucHV0cyA9IG5ldyBN",
      "YXAoKTsKICAgIGxldCBzZXR0aW5nc0tleSA9IG51bGw7CiAgICBmdW5jdGlvbiBzYXZlU2V0dGluZ3MoKSB7CiAgICAgIHRyeSB7CiAgICAgICAgbG9jYWxTdG9yYWdlLnNldEl0ZW0oU0VUVElOR1NfS0VZLCBKU09OLnN0cmluZ2lmeShbLi4ucGVybWFuZW50bHlIaWRkZW5dKSk7CiAgICAgICAgc2V0dGluZ3NFcnJvciA9ICdOYXN0YXZlbsOtIHVsb8W+ZW5vLic7CiAgICAgIH0gY2F0Y2ggKF8pIHsgc2V0dGluZ3NFcnJvciA9ICdQcm9obMOtxb5lxI0gbmVwb3ZvbGlsIHVsb8W+ZW7DrS4gVsO9YsSbciBwbGF0w60gamVuIGRvIG9ibm92ZW7DrSBzdHLDoW5reS4nOyB9CiAgICAgIGNsZWFyKCk7IHJlc3VsdExvYWRlZCA9IG51bGw7IHNlbGVjdGlvbktleSA9IG51bGw7IHJlbmRlcigpOwogICAgfQogICAgY29uc3QgU0VMRUNUSU9OX0tFWT0nZnl6aW9uLXBsdXMtdGhlcmFwaXN0LXNlbGVjdGlvbi12MSc7CiAgICBjb25zdCBleGNsdWRlZCA9IG5ldyBTZXQoKTsKICAgIGxldCByZW1lbWJlcmVkVGhlcmFwaXN0PSdfX2FsbF9fJzsKICAgIHRyeXsKICAgICAgY29uc3Qgc2F2ZWQ9SlNPTi5wYXJzZShsb2NhbFN0b3JhZ2UuZ2V0SXRlbShTRUxFQ1RJT05fS0VZKXx8J251bGwnKTsKICAgICAgaWYoc2F2ZWQmJkFycmF5LmlzQXJyYXkoc2F2ZWQuZXhjbHVkZWQpJiZzYXZlZC5leGNsdWRlZC5ldmVyeShpZD0+dHlwZW9mIGlkPT09J3N0cmluZycpJiZ0eXBlb2Ygc2F2ZWQuc2VsZWN0ZWQ9PT0nc3RyaW5nJyl7CiAgICAgICAgc2F2ZWQuZXhjbHVkZWQu",
      "Zm9yRWFjaChpZD0+ZXhjbHVkZWQuYWRkKGlkKSk7cmVtZW1iZXJlZFRoZXJhcGlzdD1zYXZlZC5zZWxlY3RlZDsKICAgICAgfQogICAgfWNhdGNoKF8pe30KICAgIGZ1bmN0aW9uIHNhdmVUaGVyYXBpc3RTZWxlY3Rpb24oKXsKICAgICAgcmVtZW1iZXJlZFRoZXJhcGlzdD1lbCgndGhlcmFwaXN0JykudmFsdWV8fHJlbWVtYmVyZWRUaGVyYXBpc3Q7CiAgICAgIHRyeXtsb2NhbFN0b3JhZ2Uuc2V0SXRlbShTRUxFQ1RJT05fS0VZLEpTT04uc3RyaW5naWZ5KHtzZWxlY3RlZDpyZW1lbWJlcmVkVGhlcmFwaXN0LGV4Y2x1ZGVkOlsuLi5leGNsdWRlZF19KSk7fQogICAgICBjYXRjaChfKXtlbCgnbmF2aWdhdGlvbicpLnRleHRDb250ZW50PSdWw71ixJtyIHRlcmFwZXV0xa8gbmVsemUgdWxvxb5pdC4gUHJvaGzDrcW+ZcSNIG5lcG92b2xpbCB6w6FwaXMuJzt9CiAgICB9CiAgICBjb25zdCBjaGVja2JveGVzID0gbmV3IE1hcCgpOwogICAgbGV0IHNlbGVjdGlvbktleSA9IG51bGw7CiAgICBsZXQgc2VhcmNoaW5nID0gZmFsc2UsIGNvbnRyb2xsZXIgPSBudWxsLCByZXN1bHRMb2FkZWQgPSBudWxsLCBwcm9ncmVzc1RleHQgPSAnJzsKICAgIGxldCByZXN1bHRDaGFuZ2VzID0gMDsKICAgIGxldCBwbHVzTWVzc2FnZT0nJzsKICAgIGxldCBwcmVmZXJlbmNlcz17Li4uUExVU19ERUZBVUxUU307CiAgICB0cnkgewogICAgICBjb25zdCBzdG9yZWQ9SlNPTi5wYXJzZShsb2NhbFN0b3JhZ2UuZ2V0SXRlbShQTFVTX0tFWSl8fCd7fScpOwogICAgICBpZighT2Jq",
      "ZWN0Lmhhc093bihzdG9yZWQsJ3JhbmdlRXhwYW5kZWQnKSYmc3RvcmVkLmRheXM9PT00MClzdG9yZWQuZGF5cz05MDsKICAgICAgcHJlZmVyZW5jZXM9dmFsaWRhdGVQcmVmZXJlbmNlcyhzdG9yZWQpOwogICAgfQogICAgY2F0Y2goXyl7cGx1c01lc3NhZ2U9J05hc3RhdmVuw60gRnl6aW9uKyBuZWx6ZSBwxZllxI3DrXN0OyBwb3XFvsOtdsOhbSB2w71jaG96w60gaG9kbm90eS4nO30KICAgIC8vIEplZG5vcsOhem92w70gbsOhdnJhdCBuYSBwxa92b2Ruw60gbcOtc3RvIHDFmWkgYWt0dWFsaXphY2k7IGRhbMWhw60gcnXEjW7DrSBwxZllc3VueSB6xa9zdMOhdmFqw60gbW/Fvm7DqS4KICAgIHRyeXsKICAgICAgaWYobG9jYWxTdG9yYWdlLmdldEl0ZW0oJ2Z5emlvbi1wbHVzLXBvc2l0aW9uLXJlc2V0LTEuOC4zJykhPT0nMScpewogICAgICAgIHByZWZlcmVuY2VzLnBvc2l0aW9uPW51bGw7CiAgICAgICAgbG9jYWxTdG9yYWdlLnNldEl0ZW0oUExVU19LRVksSlNPTi5zdHJpbmdpZnkocHJlZmVyZW5jZXMpKTsKICAgICAgICBsb2NhbFN0b3JhZ2Uuc2V0SXRlbSgnZnl6aW9uLXBsdXMtcG9zaXRpb24tcmVzZXQtMS44LjMnLCcxJyk7CiAgICAgIH0KICAgIH1jYXRjaChfKXtwcmVmZXJlbmNlcy5wb3NpdGlvbj1udWxsO30KICAgIGNvbnN0IGFwcGVhcmFuY2U9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnc3R5bGUnKTsKICAgIGFwcGVhcmFuY2UuaWQ9J2Z5emlvbi1wbHVzLWFwcGVhcmFuY2UnOwogICAgZG9jdW1lbnQuZG9jdW1lbnRFbGVtZW50LmFw",
      "cGVuZChhcHBlYXJhbmNlKTsKICAgIGluc3RhbGxOZWFyZXN0VmlzaXQoKCk9PnByZWZlcmVuY2VzKTsKICAgIGxldCBjYXNoUXVldWVkPWZhbHNlOwogICAgZnVuY3Rpb24gc2NoZWR1bGVDYXNoRXZlbnRzKCl7CiAgICAgIGlmKGNhc2hRdWV1ZWQpcmV0dXJuOwogICAgICBjYXNoUXVldWVkPXRydWU7CiAgICAgIHJlcXVlc3RBbmltYXRpb25GcmFtZSgoKT0+e2Nhc2hRdWV1ZWQ9ZmFsc2U7c3luY0Nhc2hFdmVudHMocHJlZmVyZW5jZXMpO3N5bmNJbnN1cmFuY2VDb2RlcyhwcmVmZXJlbmNlcyk7fSk7CiAgICB9CiAgICAvLyBPYnNlcnZlIGNvbnRlbnQgYW5kIHRhZyB0ZXh0OyBpZ25vcmUgb3VyIG93biBjbGFzcyBjaGFuZ2VzIHRvIGF2b2lkIGZlZWRiYWNrIGxvb3BzLgogICAgbmV3IE11dGF0aW9uT2JzZXJ2ZXIoc2NoZWR1bGVDYXNoRXZlbnRzKS5vYnNlcnZlKGRvY3VtZW50LmJvZHkse2NoaWxkTGlzdDp0cnVlLHN1YnRyZWU6dHJ1ZSxjaGFyYWN0ZXJEYXRhOnRydWV9KTsKICAgIGxldCBsYXN0QXBwZWFyYW5jZT0nJzsKICAgIGZ1bmN0aW9uIGFwcGx5QXBwZWFyYW5jZSgpewogICAgICBzY2hlZHVsZUNhc2hFdmVudHMoKTsKICAgICAgZG9jay5kYXRhc2V0LmF1dG9IaWRlPVN0cmluZyhwcmVmZXJlbmNlcy50aGVyYXBpc3RBdXRvSGlkZSk7CiAgICAgIGNvbnN0IGNzcz1tYWtlQXBwZWFyYW5jZShwcmVmZXJlbmNlcyxsb2NhdGlvbi5ocmVmKTsKICAgICAgaWYoY3NzIT09bGFzdEFwcGVhcmFuY2Upe2FwcGVhcmFuY2UudGV4dENvbnRlbnQ9",
      "Y3NzO2xhc3RBcHBlYXJhbmNlPWNzczt9CiAgICB9CiAgICBmdW5jdGlvbiBzeW5jUHJlZmVyZW5jZUNvbnRyb2xzKCl7CiAgICAgIGZvcihjb25zdCBrZXkgb2YgWyduZWFyZXN0VmlzaXQnLCd2b3VjaGVyQ291bnRlcicsJ3RoZXJhcGlzdEF1dG9IaWRlJywnY2FsZW5kYXJXZWVrTGFiZWwnLCdpbmNsdWRlT3ZlcnRpbWUnLCdibG9ja1RzJywnYmxvY2tCb3JvdmFueScsJ3Nlcmllc01vZHVsZScsJ3RoZXJhcGlzdHNNb2R1bGUnLCdib29raW5nTW9kdWxlJywnaGlkZU5hdGl2ZVZpc2l0QnV0dG9uJywnc2hvd1ByZXBhcmF0aW9uTWVzc2FnZXMnLCdjb250cmFzdCcsJ2hpZGVQb3B1cCcsJ3RpbWVMYWJlbHMnLCdoaWRlVmlzaXRTdGF0dXMnLCdpbnN1cmFuY2VDb2RlcycsJ2hhdGNoJywnY2FzaEhpZ2hsaWdodCddKSBlbCgncGx1cy0nK2tleSkuY2hlY2tlZD1wcmVmZXJlbmNlc1trZXldOwogICAgICBmb3IoY29uc3Qga2V5IG9mIFsnb2ZmQ29sb3InLCdoYXRjaENvbG9yJywnY2FzaENvbG9yJywnZHVyYXRpb24nLCdkYXlzJ10pIGVsKGtleT09PSdkYXlzJz8nZGF5cyc6J3BsdXMtJytrZXkpLnZhbHVlPVN0cmluZyhwcmVmZXJlbmNlc1trZXldKTsKICAgICAgZWwoJ2ZpcnN0LXdpdGhpbjQwJykuY2hlY2tlZD1wcmVmZXJlbmNlcy5maXJzdFdpdGhpbjQwOwogICAgICBlbCgnc2VyaWVzLWNvdW50JykudmFsdWU9U3RyaW5nKHByZWZlcmVuY2VzLnNlcmllc0NvdW50KTtlbCgnc2VyaWVzLXNpbmdsZScpLmNoZWNrZWQ9cHJlZmVyZW5jZXMuc2VyaWVz",
      "U2luZ2xlOwogICAgICB0aGVyYXBpc3RNb2R1bGVFbmFibGVkPXByZWZlcmVuY2VzLnRoZXJhcGlzdHNNb2R1bGU7cG9zaXRpb25UaGVyYXBpc3REb2NrKCk7CiAgICB9CiAgICBmdW5jdGlvbiBwZXJzaXN0UHJlZmVyZW5jZXMoKXsKICAgICAgdHJ5e2xvY2FsU3RvcmFnZS5zZXRJdGVtKFBMVVNfS0VZLEpTT04uc3RyaW5naWZ5KHByZWZlcmVuY2VzKSk7cGx1c01lc3NhZ2U9J05hc3RhdmVuw60gRnl6aW9uKyB1bG/FvmVuby4nO30KICAgICAgY2F0Y2goXyl7cGx1c01lc3NhZ2U9J05hc3RhdmVuw60gbmVsemUgdWxvxb5pdC4gWm3Em255IHBsYXTDrSBwb3V6ZSBkbyBvYm5vdmVuw60gc3Ryw6Fua3kuJzt9CiAgICAgIGVsKCdwbHVzLW1lc3NhZ2UnKS50ZXh0Q29udGVudD1wbHVzTWVzc2FnZTsKICAgICAgdGhlcmFwaXN0TW9kdWxlRW5hYmxlZD1wcmVmZXJlbmNlcy50aGVyYXBpc3RzTW9kdWxlO3Bvc2l0aW9uVGhlcmFwaXN0RG9jaygpOwogICAgICBhcHBseUFwcGVhcmFuY2UoKTsKICAgIH0KICAgIHN5bmNQcmVmZXJlbmNlQ29udHJvbHMoKTsKICAgIGVsKCdkdXJhdGlvbicpLnZhbHVlPVN0cmluZyhwcmVmZXJlbmNlcy5kdXJhdGlvbik7ZWwoJ2RheXMnKS52YWx1ZT1TdHJpbmcocHJlZmVyZW5jZXMuZGF5cyk7CiAgICBhcHBseUFwcGVhcmFuY2UoKTsKICAgIGZvcihjb25zdCBrZXkgb2YgWyduZWFyZXN0VmlzaXQnLCd2b3VjaGVyQ291bnRlcicsJ3RoZXJhcGlzdEF1dG9IaWRlJywnY2FsZW5kYXJXZWVrTGFiZWwnLCdpbmNsdWRlT3ZlcnRp",
      "bWUnLCdibG9ja1RzJywnYmxvY2tCb3JvdmFueScsJ3Nlcmllc01vZHVsZScsJ3RoZXJhcGlzdHNNb2R1bGUnLCdib29raW5nTW9kdWxlJywnaGlkZU5hdGl2ZVZpc2l0QnV0dG9uJywnc2hvd1ByZXBhcmF0aW9uTWVzc2FnZXMnLCdjb250cmFzdCcsJ2hpZGVQb3B1cCcsJ3RpbWVMYWJlbHMnLCdoaWRlVmlzaXRTdGF0dXMnLCdpbnN1cmFuY2VDb2RlcycsJ2hhdGNoJywnY2FzaEhpZ2hsaWdodCcsJ29mZkNvbG9yJywnaGF0Y2hDb2xvcicsJ2Nhc2hDb2xvcicsJ2R1cmF0aW9uJywnZGF5cyddKXsKICAgICAgZWwoa2V5PT09J2RheXMnPydkYXlzJzoncGx1cy0nK2tleSkub25jaGFuZ2U9KCk9PnsKICAgICAgICB0cnl7CiAgICAgICAgICBsZXQgdmFsdWU9ZWwoa2V5PT09J2RheXMnPydkYXlzJzoncGx1cy0nK2tleSkudmFsdWU7CiAgICAgICAgICBpZih0eXBlb2YgUExVU19ERUZBVUxUU1trZXldPT09J2Jvb2xlYW4nKXZhbHVlPWVsKCdwbHVzLScra2V5KS5jaGVja2VkOwogICAgICAgICAgaWYoa2V5PT09J2R1cmF0aW9uJ3x8a2V5PT09J2RheXMnKXZhbHVlPU51bWJlcih2YWx1ZSk7CiAgICAgICAgICBwcmVmZXJlbmNlcz12YWxpZGF0ZVByZWZlcmVuY2VzKHsuLi5wcmVmZXJlbmNlcyxba2V5XTp2YWx1ZX0pOwogICAgICAgICAgaWYoa2V5PT09J3Nlcmllc01vZHVsZSd8fGtleT09PSdpbmNsdWRlT3ZlcnRpbWUnfHxrZXk9PT0nYmxvY2tUcyd8fGtleT09PSdibG9ja0Jvcm92YW55Jyl7Y2xlYXIoKTtyZXN1bHRMb2FkZWQ9bnVsbDtyZW5kZXIo",
      "KTt9CiAgICAgICAgICBpZihrZXk9PT0nYm9va2luZ01vZHVsZSd8fGtleT09PSdoaWRlTmF0aXZlVmlzaXRCdXR0b24nKXtzeW5jUGF0aWVudFRpbGUoKTtyZW5kZXIoKTt9CiAgICAgICAgICBpZihrZXk9PT0nc2hvd1ByZXBhcmF0aW9uTWVzc2FnZXMnKXJlbmRlcigpOwogICAgICAgICAgaWYoa2V5PT09J3ZvdWNoZXJDb3VudGVyJylzeW5jVmlzaXRWb3VjaGVyQ291bnRlcigpOwogICAgICAgICAgaWYoa2V5PT09J2NhbGVuZGFyV2Vla0xhYmVsJylzeW5jQ2FsZW5kYXJXZWVrTGFiZWwoKTsKICAgICAgICAgIGlmKGtleT09PSdkdXJhdGlvbid8fGtleT09PSdkYXlzJyl7ZWwoa2V5KS52YWx1ZT1TdHJpbmcodmFsdWUpO2NsZWFyKCk7cmVzdWx0TG9hZGVkPW51bGw7fQogICAgICAgICAgcGVyc2lzdFByZWZlcmVuY2VzKCk7CiAgICAgICAgfWNhdGNoKGUpe2VsKCdwbHVzLW1lc3NhZ2UnKS50ZXh0Q29udGVudD1lLm1lc3NhZ2U7c3luY1ByZWZlcmVuY2VDb250cm9scygpO30KICAgICAgfTsKICAgIH0KICAgIGVsKCdwbHVzLWV4cG9ydCcpLm9uY2xpY2s9KCk9PnsKICAgICAgY29uc3QgYm9keT17YXBwOidGeXppb24rJyxzY2hlbWE6MSx2ZXJzaW9uOlBMVVNfVkVSU0lPTixzZXR0aW5nczpwcmVmZXJlbmNlcyxoaWRkZW5UaGVyYXBpc3RJZHM6Wy4uLnBlcm1hbmVudGx5SGlkZGVuXX07CiAgICAgIGNvbnN0IHVybD1VUkwuY3JlYXRlT2JqZWN0VVJMKG5ldyBCbG9iKFtKU09OLnN0cmluZ2lmeShib2R5LG51bGwsMildLHt0eXBlOidhcHBsaWNh",
      "dGlvbi9qc29uJ30pKTsKICAgICAgY29uc3QgbGluaz1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdhJyk7bGluay5ocmVmPXVybDtsaW5rLmRvd25sb2FkPSdmeXppb24tcGx1cy1uYXN0YXZlbmkuanNvbic7CiAgICAgIHJvb3QuYXBwZW5kKGxpbmspO2xpbmsuY2xpY2soKTtsaW5rLnJlbW92ZSgpO3NldFRpbWVvdXQoKCk9PlVSTC5yZXZva2VPYmplY3RVUkwodXJsKSwxMDAwKTsKICAgICAgZWwoJ3BsdXMtbWVzc2FnZScpLnRleHRDb250ZW50PSdFeHBvcnQgb2JzYWh1amUgbmFzdGF2ZW7DrSBhIElEIHNrcnl0w71jaCB0ZXJhcGV1dMWvLCBuaWtvbGl2IMO6ZGFqZSBwYWNpZW50xa8uJzsKICAgIH07CiAgICBhc3luYyBmdW5jdGlvbiBpbXBvcnRQcmVmZXJlbmNlcyhib2R5KXsKICAgICAgaWYoc2VhcmNoaW5nfHxuYXZpZ2F0aW5nKXRocm93IEVycm9yKCdOZWpwcnZlIGRva29uxI1ldGUgaGxlZMOhbsOtIG5lYm8gcMWZZWNob2QgbmEgdGVybcOtbi4nKTsKICAgICAgY29uc3QgYnVuZGxlPXZhbGlkYXRlQnVuZGxlKGJvZHkpOwogICAgICBjb25zdCBiZWZvcmVDb25maWc9bG9jYWxTdG9yYWdlLmdldEl0ZW0oUExVU19LRVkpLGJlZm9yZUhpZGRlbj1sb2NhbFN0b3JhZ2UuZ2V0SXRlbShTRVRUSU5HU19LRVkpOwogICAgICB0cnl7CiAgICAgICAgbG9jYWxTdG9yYWdlLnNldEl0ZW0oUExVU19LRVksSlNPTi5zdHJpbmdpZnkoYnVuZGxlLnNldHRpbmdzKSk7CiAgICAgICAgbG9jYWxTdG9yYWdlLnNldEl0ZW0oU0VUVElOR1NfS0VZLEpTT04uc3Ry",
      "aW5naWZ5KGJ1bmRsZS5oaWRkZW5UaGVyYXBpc3RJZHMpKTsKICAgICAgfWNhdGNoKGUpewogICAgICAgIHRyeXtpZihiZWZvcmVDb25maWc9PT1udWxsKWxvY2FsU3RvcmFnZS5yZW1vdmVJdGVtKFBMVVNfS0VZKTtlbHNlIGxvY2FsU3RvcmFnZS5zZXRJdGVtKFBMVVNfS0VZLGJlZm9yZUNvbmZpZyk7CiAgICAgICAgICBpZihiZWZvcmVIaWRkZW49PT1udWxsKWxvY2FsU3RvcmFnZS5yZW1vdmVJdGVtKFNFVFRJTkdTX0tFWSk7ZWxzZSBsb2NhbFN0b3JhZ2Uuc2V0SXRlbShTRVRUSU5HU19LRVksYmVmb3JlSGlkZGVuKTt9Y2F0Y2goXyl7fQogICAgICAgIHRocm93IEVycm9yKCdJbXBvcnQgc2UgbmVwb2RhxZlpbG8gdWxvxb5pdC4gWmtvbnRyb2x1anRlIGRvc3R1cG5vc3Qgw7psb8W+acWhdMSbIHByb2hsw63FvmXEjWUuJyk7CiAgICAgIH0KICAgICAgcHJlZmVyZW5jZXM9YnVuZGxlLnNldHRpbmdzO3Blcm1hbmVudGx5SGlkZGVuLmNsZWFyKCk7ZXhjbHVkZWQuY2xlYXIoKTtzYXZlVGhlcmFwaXN0U2VsZWN0aW9uKCk7CiAgICAgIGZvcihjb25zdCBpZCBvZiBidW5kbGUuaGlkZGVuVGhlcmFwaXN0SWRzKXBlcm1hbmVudGx5SGlkZGVuLmFkZChpZCk7CiAgICAgIHNldHRpbmdzS2V5PW51bGw7c2VsZWN0aW9uS2V5PW51bGw7Y2xlYXIoKTtyZXN1bHRMb2FkZWQ9bnVsbDsKICAgICAgc3luY1ByZWZlcmVuY2VDb250cm9scygpO2VsKCdkdXJhdGlvbicpLnZhbHVlPVN0cmluZyhwcmVmZXJlbmNlcy5kdXJhdGlvbik7ZWwoJ2RheXMnKS52YWx1ZT1T",
      "dHJpbmcocHJlZmVyZW5jZXMuZGF5cyk7CiAgICAgIHJlc3RvcmVQb3NpdGlvbigpO2FwcGx5QXBwZWFyYW5jZSgpO3JlbmRlcigpOwogICAgICBlbCgncGx1cy1tZXNzYWdlJykudGV4dENvbnRlbnQ9J05hc3RhdmVuw60gYnlsbyBpbXBvcnRvdsOhbm8uIFDFmWVkY2hvesOtIG5hc3RhdmVuw60gYnlsbyBuYWhyYXplbm8uJzsKICAgIH0KICAgIGVsKCdwbHVzLWltcG9ydCcpLm9uY2xpY2s9KCk9PmVsKCdwbHVzLWZpbGUnKS5jbGljaygpOwogICAgZWwoJ3BsdXMtZmlsZScpLm9uY2hhbmdlPWFzeW5jKCk9PnsKICAgICAgdHJ5ewogICAgICAgIGNvbnN0IGZpbGU9ZWwoJ3BsdXMtZmlsZScpLmZpbGVzWzBdO2lmKCFmaWxlKXJldHVybjsKICAgICAgICBpZihmaWxlLnNpemU+NjU1MzYpdGhyb3cgRXJyb3IoJ1NvdWJvciBuYXN0YXZlbsOtIGplIHDFmcOtbGnFoSB2ZWxrw70gKG1heGltdW0gNjQga0IpLicpOwogICAgICAgIGF3YWl0IGltcG9ydFByZWZlcmVuY2VzKEpTT04ucGFyc2UoYXdhaXQgZmlsZS50ZXh0KCkpKTsKICAgICAgfWNhdGNoKGUpe2VsKCdwbHVzLW1lc3NhZ2UnKS50ZXh0Q29udGVudD1gSW1wb3J0IHNlIG5lemRhxZlpbDogJHtlLm1lc3NhZ2V9YDt9CiAgICAgIGZpbmFsbHl7ZWwoJ3BsdXMtZmlsZScpLnZhbHVlPScnO30KICAgIH07CiAgICBmdW5jdGlvbiByZXN0b3JlUG9zaXRpb24oKXsKICAgICAgaWYoIXByZWZlcmVuY2VzLnBvc2l0aW9uKXsKICAgICAgICBlbCgnd2lkZ2V0Jykuc3R5bGUubGVmdD0nMjBweCc7ZWwoJ3dp",
      "ZGdldCcpLnN0eWxlLnRvcD0nYXV0byc7ZWwoJ3dpZGdldCcpLnN0eWxlLmJvdHRvbT0nMjBweCc7CiAgICAgICAga2VlcEluc2lkZShlbCgnd2lkZ2V0JykpO3JldHVybjsKICAgICAgfQogICAgICBlbCgnd2lkZ2V0Jykuc3R5bGUubGVmdD1wcmVmZXJlbmNlcy5wb3NpdGlvbi54KydweCc7ZWwoJ3dpZGdldCcpLnN0eWxlLnRvcD1wcmVmZXJlbmNlcy5wb3NpdGlvbi55KydweCc7ZWwoJ3dpZGdldCcpLnN0eWxlLmJvdHRvbT0nYXV0byc7CiAgICAgIGtlZXBJbnNpZGUoZWwoJ3dpZGdldCcpKTsKICAgIH0KICAgIHJlc3RvcmVQb3NpdGlvbigpOwogICAgZWwoJ3BsdXMtcmVzZXQtcG9zaXRpb24nKS5vbmNsaWNrPSgpPT57CiAgICAgIHByZWZlcmVuY2VzLnBvc2l0aW9uPW51bGw7ZWwoJ3dpZGdldCcpLnN0eWxlLmxlZnQ9JzIwcHgnO2VsKCd3aWRnZXQnKS5zdHlsZS50b3A9J2F1dG8nO2VsKCd3aWRnZXQnKS5zdHlsZS5ib3R0b209JzIwcHgnOwogICAgICBrZWVwSW5zaWRlKGVsKCd3aWRnZXQnKSk7cGVyc2lzdFByZWZlcmVuY2VzKCk7CiAgICB9OwoKICAgIHJlbmRlciA9ICgpID0+IHsKICAgICAgc3luY0NhbGVuZGFyV2Vla0xhYmVsKCk7CiAgICAgIGNvbnN0IGJ1c3k9c2VhcmNoaW5nfHxuYXZpZ2F0aW5nfHxzdGF0ZS5wZW5kaW5nLnNpemU+MDsKICAgICAgZWwoJ2FjdGl2aXR5JykuZGF0YXNldC5hY3RpdmU9U3RyaW5nKGJ1c3kpOwogICAgICBlbCgnYWN0aXZpdHknKS5zZXRBdHRyaWJ1dGUoJ2FyaWEtaGlkZGVuJyxTdHJpbmcoIWJ1c3kp",
      "KTsKICAgICAgZWwoJ2FjdGl2aXR5Jykuc2V0QXR0cmlidXRlKCdhcmlhLXZhbHVldGV4dCcsc2VhcmNoaW5nP3Byb2dyZXNzVGV4dDpuYXZpZ2F0aW5nPydGeXppb24rIHByYWN1amXigKYnOnN0YXRlLnBlbmRpbmcuc2l6ZT8nS2FsZW5kw6HFmSBuYcSNw610w6EgZGF0YeKApic6J1DFmWlwcmF2ZW5vJyk7CiAgICAgIGZvcihjb25zdCBpbnB1dCBvZiBwYXRpZW50RGF5cy52YWx1ZXMoKSlpbnB1dC5kaXNhYmxlZD1zZWFyY2hpbmd8fG5hdmlnYXRpbmc7CiAgICAgIGVsKCdwYXRpZW50LWZyb20nKS5kaXNhYmxlZD1zZWFyY2hpbmd8fG5hdmlnYXRpbmc7ZWwoJ3BhdGllbnQtdG8nKS5kaXNhYmxlZD1zZWFyY2hpbmd8fG5hdmlnYXRpbmc7CiAgICAgIHBvc2l0aW9uU2V0dGluZ3NEb2NrKCk7CiAgICAgIHBvc2l0aW9uVGhlcmFwaXN0RG9jaygpOwogICAgICBhcHBseUFwcGVhcmFuY2UoKTsKICAgICAgZm9yKGNvbnN0IGlkIG9mIFsndGhlcmFwaXN0cy1ub3cnLCd0aGVyYXBpc3RzLXRvZGF5JywndGhlcmFwaXN0cy1hbGwnLCd0aGVyYXBpc3RzLW5vbmUnXSllbChpZCkuZGlzYWJsZWQ9c2VhcmNoaW5nfHxuYXZpZ2F0aW5nOwogICAgICBlbCgncGx1cy1pbXBvcnQnKS5kaXNhYmxlZD1zZWFyY2hpbmd8fG5hdmlnYXRpbmc7CiAgICAgIGZvcihjb25zdCBrIG9mIFsnbmVhcmVzdFZpc2l0Jywndm91Y2hlckNvdW50ZXInLCd0aGVyYXBpc3RBdXRvSGlkZScsJ2NhbGVuZGFyV2Vla0xhYmVsJywnaW5jbHVkZU92ZXJ0aW1lJywnYmxvY2tUcycsJ2Jsb2Nr",
      "Qm9yb3ZhbnknLCdzZXJpZXNNb2R1bGUnLCd0aGVyYXBpc3RzTW9kdWxlJywnYm9va2luZ01vZHVsZScsJ2hpZGVOYXRpdmVWaXNpdEJ1dHRvbicsJ3Nob3dQcmVwYXJhdGlvbk1lc3NhZ2VzJywnY29udHJhc3QnLCdoaWRlUG9wdXAnLCd0aW1lTGFiZWxzJywnaGlkZVZpc2l0U3RhdHVzJywnaW5zdXJhbmNlQ29kZXMnLCdoYXRjaCcsJ2Nhc2hIaWdobGlnaHQnLCdvZmZDb2xvcicsJ2hhdGNoQ29sb3InLCdjYXNoQ29sb3InLCdkdXJhdGlvbicsJ2RheXMnXSllbChrPT09J2RheXMnPydkYXlzJzoncGx1cy0nK2spLmRpc2FibGVkPXNlYXJjaGluZ3x8bmF2aWdhdGluZzsKICAgICAgZWwoJ2ZpcnN0LXdpdGhpbjQwJykuZGlzYWJsZWQ9c2VhcmNoaW5nfHxuYXZpZ2F0aW5nOwogICAgICBlbCgncmVzdG9yZS1zZWFyY2gnKS5kaXNhYmxlZD1zZWFyY2hpbmd8fG5hdmlnYXRpbmc7CiAgICAgIGVsKCd2b3VjaGVyLWlzc3VlZCcpLmRpc2FibGVkPXNlYXJjaGluZ3x8bmF2aWdhdGluZzsKICAgICAgZWwoJ3NlYXJjaC1yYW5nZS1ub3RlJykudGV4dENvbnRlbnQ9YFJvenNhaCBobGVkw6Fuw606ICR7cHJlZmVyZW5jZXMuZGF5c30ga2FsZW5kw6HFmW7DrWNoIGRuw60uIFptxJtuw610ZSBwxZllcyArIOKGkiBWw71jaG96w60gaGxlZMOhbsOtLmA7CiAgICAgIGVsKCd3b3JrLXNjb3BlLW5vdGUnKS50ZXh0Q29udGVudD0ocHJlZmVyZW5jZXMuaW5jbHVkZU92ZXJ0aW1lPydUw71kZW5uw60gcm96dnJoIHbEjWV0bsSbIG5lcHJhdmlkZWxuw6kgcHJhY292bsOt",
      "IGRvYnkgKHDFmWVzxI1hc8WvKS4nOidQb3V6ZSBwcmF2aWRlbG7DvSB0w71kZW5uw60gcm96dnJoOyBwxZllc8SNYXN5IGpzb3UgdnlwbnV0w6kuJykrJyBQcmFoYS4gWmHEjcOhdGt5IHBvIDE1IG1pbnV0w6FjaC4gTmljIHNlIGF1dG9tYXRpY2t5IG5lcmV6ZXJ2dWplLic7CiAgICAgIGhvc3QuY2xhc3NMaXN0LnRvZ2dsZSgnYm9va2luZy1kaXNhYmxlZCcsIXByZWZlcmVuY2VzLmJvb2tpbmdNb2R1bGUpOwogICAgICBob3N0LmNsYXNzTGlzdC50b2dnbGUoJ25vLWJvb2tpbmctY29udGV4dCcsIXBhdGllbnRDYXJkS2V5KGxvY2F0aW9uLnBhdGhuYW1lKSk7CiAgICAgIGVsKCd0b2dnbGUnKS5oaWRkZW49IS9eXC9jYWxlbmRhcig/OlwvfCQpLy50ZXN0KGxvY2F0aW9uLnBhdGhuYW1lKTsKICAgICAgZWwoJ3RpbGUtcm93JykuaGlkZGVuPWVsKCd0b2dnbGUnKS5oaWRkZW47CiAgICAgIGNvbnN0IHByZXBhcmF0aW9uU3RhdHVzPWRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdmeXppb24tcGx1cy1wcmVwYXJhdGlvbi1zdGF0dXMnKTsKICAgICAgaWYocHJlcGFyYXRpb25TdGF0dXMmJiFwcmVmZXJlbmNlcy5zaG93UHJlcGFyYXRpb25NZXNzYWdlcyYmcHJlcGFyYXRpb25TdGF0dXMuZGF0YXNldC5vdXRjb21lIT09J3RydWUnKXByZXBhcmF0aW9uU3RhdHVzLnJlbW92ZSgpOwogICAgICBpZighcHJlZmVyZW5jZXMuc2hvd1ByZXBhcmF0aW9uTWVzc2FnZXMmJmVsKCduYXZpZ2F0aW9uJykuZGF0YXNldC5wcmVwYXJhdGlvbj09PSd0cnVlJyYmZWwoJ25h",
      "dmlnYXRpb24nKS5kYXRhc2V0Lm91dGNvbWUhPT0ndHJ1ZScpZWwoJ25hdmlnYXRpb24nKS50ZXh0Q29udGVudD0nJzsKICAgICAgZWwoJ3Nlcmllcy1maWVsZHMnKS5oaWRkZW49IXByZWZlcmVuY2VzLnNlcmllc01vZHVsZTsKICAgICAgZWwoJ3Nlcmllcy1jb3VudCcpLmRpc2FibGVkPXNlYXJjaGluZ3x8bmF2aWdhdGluZztlbCgnc2VyaWVzLXNpbmdsZScpLmRpc2FibGVkPXNlYXJjaGluZ3x8bmF2aWdhdGluZzsKICAgICAgZWwoJ3NlYXJjaCcpLnRleHRDb250ZW50PSdOYWrDrXQgdGVybcOtbnknOwogICAgICBpZiAoc2VhcmNoaW5nICYmIHJlc3VsdENoYW5nZXMgIT09IHN0YXRlLmNoYW5nZXMpIGNvbnRyb2xsZXI/LmFib3J0KCk7CiAgICAgIGNvbnN0IHNlbGVjdGVkID0gZWwoJ3RoZXJhcGlzdCcpLnZhbHVlfHxyZW1lbWJlcmVkVGhlcmFwaXN0OwogICAgICBjb25zdCBhbGxSZXNvdXJjZXMgPSBzdGF0ZS5yZXNvdXJjZXMgfHwgW107CiAgICAgIGNvbnN0IG9wdGlvbnMgPSBhbGxSZXNvdXJjZXMuZmlsdGVyKHIgPT4gIXBlcm1hbmVudGx5SGlkZGVuLmhhcyhyLmlkKSk7CiAgICAgIGNvbnN0IG5ld1NldHRpbmdzS2V5ID0gYWxsUmVzb3VyY2VzLm1hcChyID0+IGAke3IuaWR9OiR7ci50aXRsZX1gKS5qb2luKCd8Jyk7CiAgICAgIGlmIChzdGF0ZS5yZXNvdXJjZXMgJiYgbmV3U2V0dGluZ3NLZXkgIT09IHNldHRpbmdzS2V5KSB7CiAgICAgICAgc2V0dGluZ3NJbnB1dHMuY2xlYXIoKTsgZWwoJ3NldHRpbmdzLWxpc3QnKS5yZXBsYWNlQ2hp",
      "bGRyZW4oKTsKICAgICAgICBmb3IgKGNvbnN0IHIgb2YgYWxsUmVzb3VyY2VzKSB7CiAgICAgICAgICBjb25zdCBsYWJlbCA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2xhYmVsJyksIGlucHV0ID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnaW5wdXQnKSwgbmFtZSA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3NwYW4nKTsKICAgICAgICAgIGlucHV0LnR5cGUgPSAnY2hlY2tib3gnOyBpbnB1dC5jaGVja2VkID0gIXBlcm1hbmVudGx5SGlkZGVuLmhhcyhyLmlkKTsgbmFtZS50ZXh0Q29udGVudCA9IHIudGl0bGU7CiAgICAgICAgICBpbnB1dC5vbmNoYW5nZSA9ICgpID0+IHsgaWYgKGlucHV0LmNoZWNrZWQpIHBlcm1hbmVudGx5SGlkZGVuLmRlbGV0ZShyLmlkKTsgZWxzZSBwZXJtYW5lbnRseUhpZGRlbi5hZGQoci5pZCk7IHNhdmVTZXR0aW5ncygpOyB9OwogICAgICAgICAgbGFiZWwuYXBwZW5kKGlucHV0KTsgbGFiZWwuYXBwZW5kKG5hbWUpOyBlbCgnc2V0dGluZ3MtbGlzdCcpLmFwcGVuZChsYWJlbCk7IHNldHRpbmdzSW5wdXRzLnNldChyLmlkLCBpbnB1dCk7CiAgICAgICAgfQogICAgICAgIHNldHRpbmdzS2V5ID0gbmV3U2V0dGluZ3NLZXk7CiAgICAgIH0KICAgICAgZm9yIChjb25zdCBpbnB1dCBvZiBzZXR0aW5nc0lucHV0cy52YWx1ZXMoKSkgaW5wdXQuZGlzYWJsZWQgPSBzZWFyY2hpbmcgfHwgbmF2aWdhdGluZzsKICAgICAgZWwoJ3NldHRpbmdzLXJlc2V0JykuZGlzYWJsZWQgPSBzZWFyY2hpbmcgfHwgbmF2aWdhdGluZzsKICAg",
      "ICAgZWwoJ3NldHRpbmdzLW1lc3NhZ2UnKS50ZXh0Q29udGVudCA9IHNldHRpbmdzRXJyb3IgfHwgKGFsbFJlc291cmNlcy5sZW5ndGggPyAnWm3Em255IHNlIHVrbMOhZGFqw60gYXV0b21hdGlja3kuJyA6ICdOZWpwcnZlIG90ZXbFmWV0ZSBrYWxlbmTDocWZIHBybyBuYcSNdGVuw60gdGVyYXBldXTFry4nKTsKICAgICAgY29uc3QgbmV3U2VsZWN0aW9uS2V5ID0gb3B0aW9ucy5tYXAociA9PiBgJHtyLmlkfToke3IudGl0bGV9YCkuam9pbignfCcpOwogICAgICBpZiAoIXNlYXJjaGluZyAmJiAhbmF2aWdhdGluZyAmJiBzdGF0ZS5yZXNvdXJjZXMgJiYgbmV3U2VsZWN0aW9uS2V5ICE9PSBzZWxlY3Rpb25LZXkpIHsKICAgICAgICBjaGVja2JveGVzLmNsZWFyKCk7IGVsKCd0aGVyYXBpc3QtbGlzdCcpLnJlcGxhY2VDaGlsZHJlbigpOwogICAgICAgIGZvciAoY29uc3QgciBvZiBvcHRpb25zKSB7CiAgICAgICAgICBjb25zdCBsYWJlbCA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2xhYmVsJyksIGlucHV0ID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnaW5wdXQnKSwgbmFtZSA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3NwYW4nKTsKICAgICAgICAgIGlucHV0LnR5cGUgPSAnY2hlY2tib3gnOyBpbnB1dC5jaGVja2VkID0gIWV4Y2x1ZGVkLmhhcyhyLmlkKTsgbmFtZS50ZXh0Q29udGVudCA9IHIudGl0bGU7CiAgICAgICAgICBpbnB1dC5vbmNoYW5nZSA9ICgpID0+IHsKICAgICAgICAgICAgaWYgKGlucHV0LmNoZWNrZWQpIGV4Y2x1ZGVkLmRl",
      "bGV0ZShyLmlkKTsgZWxzZSBleGNsdWRlZC5hZGQoci5pZCk7CiAgICAgICAgICAgIHNhdmVUaGVyYXBpc3RTZWxlY3Rpb24oKTsKICAgICAgICAgICAgY2xlYXIoKTsgcmVzdWx0TG9hZGVkID0gbnVsbDsgcmVuZGVyKCk7CiAgICAgICAgICB9OwogICAgICAgICAgbGFiZWwuYXBwZW5kKGlucHV0KTsgbGFiZWwuYXBwZW5kKG5hbWUpOyBlbCgndGhlcmFwaXN0LWxpc3QnKS5hcHBlbmQobGFiZWwpOyBjaGVja2JveGVzLnNldChyLmlkLCBpbnB1dCk7CiAgICAgICAgfQogICAgICAgIHNlbGVjdGlvbktleSA9IG5ld1NlbGVjdGlvbktleTsKICAgICAgfQogICAgICBpZiAoIXNlYXJjaGluZyAmJiBzdGF0ZS5yZXNvdXJjZXMgJiYgZWwoJ3RoZXJhcGlzdCcpLmRhdGFzZXQuaWRzICE9PSBvcHRpb25zLm1hcChyID0+IHIuaWQpLmpvaW4oJywnKSkgewogICAgICAgIGNvbnN0IGFsbCA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ29wdGlvbicpOyBhbGwudmFsdWUgPSAnX19hbGxfXyc7IGFsbC50ZXh0Q29udGVudCA9ICdWxaFpY2huaSc7CiAgICAgICAgZWwoJ3RoZXJhcGlzdCcpLnJlcGxhY2VDaGlsZHJlbiguLi5vcHRpb25zLm1hcChyID0+IHsgY29uc3QgbyA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ29wdGlvbicpOyBvLnZhbHVlID0gci5pZDsgby50ZXh0Q29udGVudCA9IHIudGl0bGU7IHJldHVybiBvOyB9KSwgYWxsKTsKICAgICAgICBlbCgndGhlcmFwaXN0JykuZGF0YXNldC5pZHMgPSBvcHRpb25zLm1hcChyID0+IHIuaWQpLmpvaW4oJywn",
      "KTsKICAgICAgICBpZiAoc2VsZWN0ZWQgPT09ICdfX2FsbF9fJyB8fCBvcHRpb25zLnNvbWUociA9PiByLmlkID09PSBzZWxlY3RlZCkpIGVsKCd0aGVyYXBpc3QnKS52YWx1ZSA9IHNlbGVjdGVkOwogICAgICB9CiAgICAgIGNvbnN0IHJlYWR5ID0gISFzdGF0ZS5yZXNvdXJjZXMgJiYgISFzdGF0ZS50cmFuc3BvcnQgJiYgIXN0YXRlLnBlbmRpbmcuc2l6ZTsKICAgICAgY29uc3QgYWxsTW9kZSA9IGVsKCd0aGVyYXBpc3QnKS52YWx1ZSA9PT0gJ19fYWxsX18nOwogICAgICBjb25zdCBpbmNsdWRlZENvdW50ID0gb3B0aW9ucy5maWx0ZXIociA9PiAhZXhjbHVkZWQuaGFzKHIuaWQpKS5sZW5ndGg7CiAgICAgIGVsKCd0aGVyYXBpc3Qtc2VsZWN0aW9uJykuaGlkZGVuID0gIWFsbE1vZGU7CiAgICAgIGVsKCdzZWxlY3Rpb24tY291bnQnKS50ZXh0Q29udGVudCA9IGBWeWJyw6FubyAke2luY2x1ZGVkQ291bnR9IHogJHtvcHRpb25zLmxlbmd0aH0gdGVyYXBldXTFry5gOwogICAgICBmb3IgKGNvbnN0IGlucHV0IG9mIGNoZWNrYm94ZXMudmFsdWVzKCkpIGlucHV0LmRpc2FibGVkID0gc2VhcmNoaW5nIHx8IG5hdmlnYXRpbmc7CiAgICAgIGVsKCdzZWxlY3QtYWxsJykuZGlzYWJsZWQgPSBzZWFyY2hpbmcgfHwgbmF2aWdhdGluZzsKICAgICAgZWwoJ3NlbGVjdC1ub25lJykuZGlzYWJsZWQgPSBzZWFyY2hpbmcgfHwgbmF2aWdhdGluZzsKICAgICAgZWwoJ3NlYXJjaCcpLmRpc2FibGVkID0gc2VhcmNoaW5nIHx8IG5hdmlnYXRpbmcgfHwgIXJlYWR5IHx8",
      "ICFvcHRpb25zLmxlbmd0aCB8fCBhbGxNb2RlICYmICFpbmNsdWRlZENvdW50OwogICAgICBmb3IgKGNvbnN0IGlkIG9mIFsndGhlcmFwaXN0JywgJ2R1cmF0aW9uJywgJ2Zyb20nLCAnZGF5cyddKSBlbChpZCkuZGlzYWJsZWQgPSBzZWFyY2hpbmcgfHwgbmF2aWdhdGluZzsKICAgICAgZWwoJ2NhbmNlbCcpLmhpZGRlbiA9ICFzZWFyY2hpbmcmJiFwcmVwYXJhdGlvbkNvbnRyb2xsZXI7CiAgICAgIGVsKCdzdGF0dXMnKS50ZXh0Q29udGVudCA9IHNlYXJjaGluZyA/IHByb2dyZXNzVGV4dCA6IHN0YXRlLnBlbmRpbmcuc2l6ZSA/ICdLYWxlbmTDocWZIG5hxI3DrXTDoSBkYXRh4oCmJyA6IHN0YXRlLmVycm9yIHx8CiAgICAgICAgKCFyZWFkeSA/ICfEjGVrw6FtIG5hIHDFmWlobMOhxaFlbsO9IGthbGVuZMOhxZkuIE9ibm92dGUgRnl6aW9uIGEgem9icmF6dGUgdnlicmFuw6kgdGVyYXBldXR5LicgOgogICAgICAgICAgJ1DFmWlwcmF2ZW5vLiBIbGVkw6Fuw60gbmHEjXRlIHp2b2xlbsOpIG9iZG9iw60gcMWZw61tbyB6IEZ5emlvbnUsIG5lesOhdmlzbGUgbmEgem9icmF6ZW7DqW0gdMO9ZG51LicpOwogICAgICBpZiAocmVzdWx0TG9hZGVkICE9PSBudWxsICYmIERhdGUubm93KCkgLSByZXN1bHRMb2FkZWQgPj0gTUFYX0FHRSkgewogICAgICAgIGVsKCdzbmFwc2hvdCcpLnRleHRDb250ZW50ID0gJ1bDvXNsZWRreSB6xa9zdMOhdmFqw60gem9icmF6ZW7DqSwgYWxlIGpzb3Ugc3RhcsWhw60gbmXFviAyIG1pbnV0eS4gUMWZZWQgcmV6ZXJ2YWPDrSBz",
      "cHVzxaV0ZSBub3bDqSBobGVkw6Fuw60uJzsKICAgICAgfSBlbHNlIGlmIChyZXN1bHRMb2FkZWQgIT09IG51bGwpIGVsKCdzbmFwc2hvdCcpLnRleHRDb250ZW50ID0gcmVzdWx0Q2hhbmdlcyAhPT0gc3RhdGUuY2hhbmdlcyA/CiAgICAgICAgJ1ZlIEZ5emlvbnUgcHJvYsSbaGxhIHptxJtuYS4gWm9icmF6ZW7DqSB2w71zbGVka3kgcG9uZWNow6F2w6FtOyBwxZllZCByZXplcnZhY8OtIGplIHpub3Z1IG92xJvFmXRlIGhsZWTDoW7DrW0uJyA6CiAgICAgICAgJ1bDvXNsZWRreSBqc291IHogcG9zbGVkbsOtaG8gaGxlZMOhbsOtLiBQcm9jaMOhemVuw60ga2FsZW5kw6HFmWUgamUgbmVzbWHFvmUuJzsKICAgIH07CiAgICBmdW5jdGlvbiBrZWVwSW5zaWRlKGVsZW1lbnQpIHsKICAgICAgaWYgKGVsZW1lbnQuaGlkZGVuKSByZXR1cm47CiAgICAgIGlmKGVsZW1lbnQ9PT1lbCgnd2lkZ2V0JykmJiFwcmVmZXJlbmNlcy5wb3NpdGlvbiYmZWxlbWVudC5zdHlsZS5ib3R0b20hPT0nYXV0bycpewogICAgICAgIGVsZW1lbnQuc3R5bGUubGVmdD1NYXRoLm1pbigyMCxNYXRoLm1heCgwLGlubmVyV2lkdGgtZWxlbWVudC5nZXRCb3VuZGluZ0NsaWVudFJlY3QoKS53aWR0aCkpKydweCc7CiAgICAgICAgZWxlbWVudC5zdHlsZS50b3A9J2F1dG8nO2VsZW1lbnQuc3R5bGUuYm90dG9tPScyMHB4JztyZXR1cm47CiAgICAgIH0KICAgICAgY29uc3QgYm94ID0gZWxlbWVudC5nZXRCb3VuZGluZ0NsaWVudFJlY3QoKTsKICAgICAgZWxlbWVudC5zdHlsZS5sZWZ0ID0g",
      "YCR7TWF0aC5tYXgoMCwgTWF0aC5taW4oYm94LmxlZnQsIGlubmVyV2lkdGggLSBib3gud2lkdGgpKX1weGA7CiAgICAgIGVsZW1lbnQuc3R5bGUudG9wID0gYCR7TWF0aC5tYXgoMCwgTWF0aC5taW4oYm94LnRvcCwgaW5uZXJIZWlnaHQgLSBNYXRoLm1pbihib3guaGVpZ2h0LCBpbm5lckhlaWdodCkpKX1weGA7CiAgICAgIGVsZW1lbnQuc3R5bGUuYm90dG9tID0gJ2F1dG8nOwogICAgfQogICAgZnVuY3Rpb24gc3luY0NhbGVuZGFyV2Vla0xhYmVsKCl7CiAgICAgIGNvbnN0IGV4aXN0aW5nPVsuLi5kb2N1bWVudC5xdWVyeVNlbGVjdG9yQWxsKCdbZGF0YS1meXppb24td2Vlay1sYWJlbF0sI2Z5emlvbi1wbHVzLWNhbGVuZGFyLXdlZWsnKV07CiAgICAgIGlmKCFwcmVmZXJlbmNlcy5jYWxlbmRhcldlZWtMYWJlbCl7ZXhpc3RpbmcuZm9yRWFjaChsYWJlbD0+bGFiZWwucmVtb3ZlKCkpO3JldHVybjt9CiAgICAgIGlmKCEvXlwvY2FsZW5kYXIoPzpcL3wkKS8udGVzdChsb2NhdGlvbi5wYXRobmFtZSkpe2V4aXN0aW5nLmZvckVhY2gobGFiZWw9PmxhYmVsLnJlbW92ZSgpKTtyZXR1cm47fQogICAgICBjb25zdCB2aXNpYmxlPWU9PmUuZ2V0Q2xpZW50UmVjdHMoKS5sZW5ndGg+MDsKICAgICAgbGV0IGhlYWRlcnM9Wy4uLmRvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGwoJy5kYXktaGVhZGVyX19kYXRlJyldLmZpbHRlcih2aXNpYmxlKTsKICAgICAgaWYoIWhlYWRlcnMubGVuZ3RoKWhlYWRlcnM9Wy4uLmRvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGwoJy5m",
      "Yy1jb2wtaGVhZGVyLWNlbGxbZGF0YS1kYXRlXSAuZmMtY29sLWhlYWRlci1jZWxsLWN1c2hpb24nKV0uZmlsdGVyKHZpc2libGUpOwogICAgICBjb25zdCBkYXRlcz1bLi4uZG9jdW1lbnQucXVlcnlTZWxlY3RvckFsbCgnLmZjLXRpbWVncmlkLWNvbFtkYXRhLWRhdGVdLC5mYy1jb2wtaGVhZGVyLWNlbGxbZGF0YS1kYXRlXSwuZmMtZGF5Z3JpZC1kYXlbZGF0YS1kYXRlXScpXS5maWx0ZXIodmlzaWJsZSkubWFwKGU9PmUuZGF0YXNldC5kYXRlKTsKICAgICAgY29uc3QgdXNlZD1uZXcgU2V0KCk7CiAgICAgIGZvcihjb25zdCBoZWFkZXIgb2YgaGVhZGVycyl7CiAgICAgICAgY29uc3Qgb2xkPWV4aXN0aW5nLmZpbmQobGFiZWw9PmxhYmVsLnBhcmVudEVsZW1lbnQ9PT1oZWFkZXIpOwogICAgICAgIGNvbnN0IG93bkRhdGU9aGVhZGVyLmNsb3Nlc3QoJ1tkYXRhLWRhdGVdJyk/LmRhdGFzZXQuZGF0ZTsKICAgICAgICBjb25zdCBjb3B5PWhlYWRlci5jbG9uZU5vZGUodHJ1ZSk7Y29weS5xdWVyeVNlbGVjdG9yQWxsKCdbZGF0YS1meXppb24td2Vlay1sYWJlbF0sI2Z5emlvbi1wbHVzLWNhbGVuZGFyLXdlZWsnKS5mb3JFYWNoKGxhYmVsPT5sYWJlbC5yZW1vdmUoKSk7CiAgICAgICAgY29uc3QgbWF0Y2g9LyhcZHsxLDJ9KVwuXHMqKFxkezEsMn0pXC4vLmV4ZWMoY29weS50ZXh0Q29udGVudCk7CiAgICAgICAgY29uc3QgbWF0Y2hlZD1tYXRjaD9kYXRlcy5maWx0ZXIoZGF0ZT0+TnVtYmVyKGRhdGUuc2xpY2UoOCwxMCkpPT09TnVtYmVyKG1hdGNoWzFd",
      "KSYmTnVtYmVyKGRhdGUuc2xpY2UoNSw3KSk9PT1OdW1iZXIobWF0Y2hbMl0pKTpbXTsKICAgICAgICBjb25zdCB0ZXh0PWNhbGVuZGFyV2Vla0xhYmVsKG93bkRhdGU/W293bkRhdGVdOm1hdGNoZWQubGVuZ3RoP21hdGNoZWQ6aGVhZGVycy5sZW5ndGg9PT0xP2RhdGVzOltdKTsKICAgICAgICBpZighdGV4dCljb250aW51ZTsKICAgICAgICBjb25zdCBsYWJlbD1vbGR8fGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3NwYW4nKTsKICAgICAgICBsYWJlbC5kYXRhc2V0LmZ5emlvbldlZWtMYWJlbD0ndHJ1ZSc7CiAgICAgICAgbGFiZWwuc3R5bGUuY3NzVGV4dD0nZGlzcGxheTppbmxpbmUtYmxvY2s7bWFyZ2luLWxlZnQ6MTJweDtmb250LXNpemU6MTNweDtmb250LXdlaWdodDo2MDA7d2hpdGUtc3BhY2U6bm93cmFwO3ZlcnRpY2FsLWFsaWduOm1pZGRsZTtjb2xvcjojODQyMzQ0JzsKICAgICAgICBsYWJlbC50aXRsZT0nTGljaG9zdCBhIHN1ZG9zdCBwb2RsZSBJU08gxI3DrXNsYSB0w71kbmUuIFTDvWRlbiB6YcSNw61uw6EgcG9uZMSbbMOtbS4nOwogICAgICAgIGlmKGxhYmVsLnRleHRDb250ZW50IT09dGV4dClsYWJlbC50ZXh0Q29udGVudD10ZXh0OwogICAgICAgIGlmKGxhYmVsLnBhcmVudEVsZW1lbnQhPT1oZWFkZXIpaGVhZGVyLmFwcGVuZChsYWJlbCk7CiAgICAgICAgdXNlZC5hZGQobGFiZWwpOwogICAgICB9CiAgICAgIGV4aXN0aW5nLmZpbHRlcihsYWJlbD0+IXVzZWQuaGFzKGxhYmVsKSkuZm9yRWFjaChsYWJlbD0+bGFiZWwucmVtb3Zl",
      "KCkpOwogICAgfQogICAgY29uc3QgdG9nZ2xlID0gKCkgPT4geyBlbCgncGFuZWwnKS5oaWRkZW4gPSAhZWwoJ3BhbmVsJykuaGlkZGVuOyBrZWVwSW5zaWRlKGVsKCd3aWRnZXQnKSk7IHJlbmRlcigpOyB9OwogICAgZWwoJ3RvZ2dsZScpLm9uY2xpY2sgPSB0b2dnbGU7IGVsKCdjbG9zZScpLm9uY2xpY2sgPSB0b2dnbGU7CiAgICAvLyBEbGHFvmRpY2UgcG91xb7DrXbDoSBwb3V6ZSByb3pwb3puYW5vdSBjZXN0dSBkZXRhaWx1LCBuZcSNdGUgam3DqW5hIGFuaSB6ZHJhdm90bsOtIMO6ZGFqZS4KICAgIGNvbnN0IGNhcmRUaWxlSG9zdD1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdkaXYnKTtjYXJkVGlsZUhvc3QuaWQ9J2Z5emlvbi1wbHVzLXBhdGllbnQtdGlsZSc7CiAgICBjb25zdCB0aWxlUm9vdD1jYXJkVGlsZUhvc3QuYXR0YWNoU2hhZG93KHttb2RlOidvcGVuJ30pOwogICAgdGlsZVJvb3QuaW5uZXJIVE1MPWA8c3R5bGU+CiAgICAgIDpob3N0e2Rpc3BsYXk6YmxvY2s7Zm9udC1mYW1pbHk6QXJpYWwsc2Fucy1zZXJpZjttYXgtd2lkdGg6MTAwJX0KICAgICAgYnV0dG9ue2JveC1zaXppbmc6Ym9yZGVyLWJveDt3aWR0aDoxMDAlO21pbi1oZWlnaHQ6NDRweDtkaXNwbGF5OmZsZXg7YWxpZ24taXRlbXM6Y2VudGVyO2p1c3RpZnktY29udGVudDpjZW50ZXI7Z2FwOjEwcHg7cGFkZGluZzo4cHggMTNweDtib3JkZXI6MXB4IHNvbGlkICNlOGI1YzU7Ym9yZGVyLXJhZGl1czoxMHB4O2JhY2tncm91bmQ6bGluZWFyLWdyYWRpZW50KDEyMGRlZywjZmZm",
      "N2ZhLCNmY2VhZjApO2NvbG9yOiM4NDIzNDQ7Zm9udDo3MDAgMTNweC8yMHB4IEFyaWFsLHNhbnMtc2VyaWY7Y3Vyc29yOnBvaW50ZXI7Ym94LXNoYWRvdzowIDJweCA1cHggIzg0MjM0NDBjLGluc2V0IDAgMXB4IDAgI2ZmZmZmZjt0cmFuc2l0aW9uOmJhY2tncm91bmQgLjE2cyBlYXNlLGJvcmRlci1jb2xvciAuMTZzIGVhc2UsYm94LXNoYWRvdyAuMTZzIGVhc2UsdHJhbnNmb3JtIC4xNnMgZWFzZX0KICAgICAgYnV0dG9uOmhvdmVye2JhY2tncm91bmQ6bGluZWFyLWdyYWRpZW50KDEyMGRlZywjZmZmMGY1LCNmOWRjZTcpO2JvcmRlci1jb2xvcjojZDc3YzliO2JveC1zaGFkb3c6MCA0cHggMTBweCAjODQyMzQ0MWE7dHJhbnNmb3JtOnRyYW5zbGF0ZVkoLTFweCl9CiAgICAgIGJ1dHRvbjphY3RpdmV7dHJhbnNmb3JtOnRyYW5zbGF0ZVkoMCk7Ym94LXNoYWRvdzowIDFweCAzcHggIzg0MjM0NDE2fQogICAgICBidXR0b246Zm9jdXMtdmlzaWJsZXtvdXRsaW5lOjNweCBzb2xpZCAjYTUyMzUyO291dGxpbmUtb2Zmc2V0OjNweH0KICAgICAgLmljb257ZGlzcGxheTpmbGV4O2FsaWduLWl0ZW1zOmNlbnRlcjtqdXN0aWZ5LWNvbnRlbnQ6Y2VudGVyO2ZsZXg6MCAwIDI4cHg7d2lkdGg6MjhweDtoZWlnaHQ6MjhweDtib3JkZXItcmFkaXVzOjhweDtiYWNrZ3JvdW5kOiNhNTIzNTI7Y29sb3I6d2hpdGU7Ym94LXNoYWRvdzowIDJweCA0cHggIzg0MjM0NDIwfQogICAgICAuaWNvbiBzdmd7d2lkdGg6MTdweDtoZWlnaHQ6MTdweDtkaXNwbGF5OmJsb2NrfQog",
      "ICAgICAuYXJyb3d7Zm9udC1zaXplOjE3cHg7Zm9udC13ZWlnaHQ6NDAwO2NvbG9yOiNhNTIzNTI7bGluZS1oZWlnaHQ6MTt0cmFuc2l0aW9uOnRyYW5zZm9ybSAuMTZzIGVhc2V9CiAgICAgIGJ1dHRvbjpob3ZlciAuYXJyb3d7dHJhbnNmb3JtOnRyYW5zbGF0ZVgoMnB4KX0KICAgICAgQG1lZGlhKHByZWZlcnMtcmVkdWNlZC1tb3Rpb246cmVkdWNlKXtidXR0b24sLmFycm93e3RyYW5zaXRpb246bm9uZX1idXR0b246aG92ZXIsYnV0dG9uOmFjdGl2ZSxidXR0b246aG92ZXIgLmFycm93e3RyYW5zZm9ybTpub25lfX0KICAgICAgQG1lZGlhKGZvcmNlZC1jb2xvcnM6YWN0aXZlKXtidXR0b257Ym9yZGVyLWNvbG9yOkJ1dHRvblRleHQ7YmFja2dyb3VuZDpCdXR0b25GYWNlO2NvbG9yOkJ1dHRvblRleHR9Lmljb24sLmFycm93e2JhY2tncm91bmQ6QnV0dG9uRmFjZTtjb2xvcjpCdXR0b25UZXh0fX0KICAgIDwvc3R5bGU+PGJ1dHRvbiB0eXBlPSJidXR0b24iIHRpdGxlPSJWb2xuw6kgdGVybcOtbnksIHPDqXJpZSBhIGtvbnRyb2xuw60gbsOhaGxlZCBrYWxlbmTDocWZZSI+PHNwYW4gY2xhc3M9Imljb24iIGFyaWEtaGlkZGVuPSJ0cnVlIj48c3ZnIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0ibm9uZSIgc3Ryb2tlPSJjdXJyZW50Q29sb3IiIHN0cm9rZS13aWR0aD0iMS44IiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiPjxyZWN0IHg9IjMiIHk9IjUiIHdpZHRoPSIxOCIgaGVpZ2h0PSIxNiIgcng9IjMiLz48cGF0",
      "aCBkPSJNNyAzdjRtMTAtNHY0TTMgMTBoMThtLTEzIDUgMyAzIDUtNSIvPjwvc3ZnPjwvc3Bhbj48c3Bhbj5OYWrDrXQgdGVybcOtbjwvc3Bhbj48c3BhbiBjbGFzcz0iYXJyb3ciIGFyaWEtaGlkZGVuPSJ0cnVlIj7ihpI8L3NwYW4+PC9idXR0b24+YDsKICAgIGxldCBjYXJkQnV0dG9uU3RhY2s9bnVsbDsKICAgIGZ1bmN0aW9uIGRldGFjaENhcmRUaWxlKCl7CiAgICAgIGNhcmRUaWxlSG9zdC5yZW1vdmUoKTsKICAgICAgaWYoY2FyZEJ1dHRvblN0YWNrKXsKICAgICAgICBjb25zdCBwYXJlbnQ9Y2FyZEJ1dHRvblN0YWNrLnBhcmVudE5vZGU7CiAgICAgICAgaWYocGFyZW50KXt3aGlsZShjYXJkQnV0dG9uU3RhY2suZmlyc3RDaGlsZClwYXJlbnQuaW5zZXJ0QmVmb3JlKGNhcmRCdXR0b25TdGFjay5maXJzdENoaWxkLGNhcmRCdXR0b25TdGFjayk7Y2FyZEJ1dHRvblN0YWNrLnJlbW92ZSgpO30KICAgICAgICBjYXJkQnV0dG9uU3RhY2s9bnVsbDsKICAgICAgfQogICAgfQoKICAgIGNvbnN0IGNhcmRDb250ZXh0PWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3AnKTtjYXJkQ29udGV4dC5zdHlsZS5jc3NUZXh0PSdwYWRkaW5nOjEwcHg7YmFja2dyb3VuZDojZWRmOGY2O2JvcmRlci1yYWRpdXM6N3B4O2ZvbnQtc2l6ZToxMnB4JztjYXJkQ29udGV4dC5oaWRkZW49dHJ1ZTsKICAgIGVsKCdoZWFkaW5nJykuYWZ0ZXIoY2FyZENvbnRleHQpOwogICAgbGV0IGFjdGl2ZUNhcmRQYXRoPW51bGwsIGJvb2tpbmdQYXRpZW50SWQ9bnVsbCwgdm91Y2hlclBhdGll",
      "bnRJZD1udWxsOwogICAgY29uc3Qgdm91Y2hlckNvdW50ZXJzPW5ldyBXZWFrTWFwKCk7bGV0IHZvdWNoZXJDb3VudGVyU2VxdWVuY2U9MDsKICAgIGZ1bmN0aW9uIHN5bmNWaXNpdFZvdWNoZXJDb3VudGVyKCl7CiAgICAgIGlmKCFwcmVmZXJlbmNlcy52b3VjaGVyQ291bnRlcil7ZG9jdW1lbnQucXVlcnlTZWxlY3RvckFsbCgnW2RhdGEtZnl6aW9uLXZvdWNoZXItY291bnRlcl0nKS5mb3JFYWNoKGJveD0+Ym94LnJlbW92ZSgpKTtyZXR1cm47fQogICAgICBsZXQgZm9ybTt0cnl7Zm9ybT12aXNpdEZvcm0oKTt9Y2F0Y2goXyl7cmV0dXJuO30KICAgICAgaWYoIWZvcm0pcmV0dXJuOwogICAgICBjb25zdCBncm91cD1mb3JtLnF1ZXJ5U2VsZWN0b3IoJy5kYXRlLXRpbWVfX2lucHV0LWdyb3VwJyksZGF0ZUlucHV0PWdyb3VwPy5xdWVyeVNlbGVjdG9yKCdpbnB1dC5xLWZpZWxkX19uYXRpdmUnKTsKICAgICAgaWYoIWRhdGVJbnB1dClyZXR1cm47CiAgICAgIGxldCBmaWVsZElkPW51bGw7dHJ5e2ZpZWxkSWQ9dmlzaXRQYXRpZW50SWQoZm9ybSk7fWNhdGNoKF8pe3JldHVybjt9CiAgICAgIGNvbnN0IHJvdXRlSWQ9cGF0aWVudENhcmRLZXkobG9jYXRpb24ucGF0aG5hbWUpLHF1ZXJ5SWQ9bmV3IFVSTFNlYXJjaFBhcmFtcyhsb2NhdGlvbi5zZWFyY2gpLmdldCgncGF0aWVudElkJyk7CiAgICAgIGNvbnN0IGlkcz1bZmllbGRJZCxyb3V0ZUlkLHF1ZXJ5SWRdLmZpbHRlcihCb29sZWFuKTtsZXQga2V5PWlkcy5sZW5ndGgmJm5ldyBTZXQoaWRzKS5zaXpl",
      "PT09MT9pZHNbMF06bnVsbDsKICAgICAgbGV0IGNsaWVudE5hbWU9Jyc7dHJ5e2NsaWVudE5hbWU9dmlzaXRGaWVsZChmb3JtLCdLbGllbnQnKS5xdWVyeVNlbGVjdG9yKCcucS1maWVsZF9fbmF0aXZlIC5lbGxpcHNpcycpPy50ZXh0Q29udGVudC50cmltKCl8fCcnO31jYXRjaChfKXt9CiAgICAgIGxldCBjb3VudGVyPXZvdWNoZXJDb3VudGVycy5nZXQoZm9ybSk7CiAgICAgIGlmKGNvdW50ZXI/LmNsaWVudE5hbWUmJmNsaWVudE5hbWUmJmNvdW50ZXIuY2xpZW50TmFtZSE9PWNsaWVudE5hbWUmJiFmaWVsZElkKWNvdW50ZXIudW52ZXJpZmllZEtleT1rZXk7CiAgICAgIGlmKGNvdW50ZXI/LnVudmVyaWZpZWRLZXkmJmNvdW50ZXIudW52ZXJpZmllZEtleT09PWtleSYmIWZpZWxkSWQpa2V5PW51bGw7CiAgICAgIGNvbnN0IHNpZ25hdHVyZT0oa2V5fHwndW5rbm93bicpKyd8JytjbGllbnROYW1lOwogICAgICBpZighY291bnRlcil7CiAgICAgICAgY29uc3QgYm94PWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3NlY3Rpb24nKTtib3guZGF0YXNldC5meXppb25Wb3VjaGVyQ291bnRlcj0ndHJ1ZSc7Ym94LnN0eWxlLmNzc1RleHQ9J2Rpc3BsYXk6YmxvY2s7cG9zaXRpb246c3RhdGljO2JveC1zaXppbmc6Ym9yZGVyLWJveDtmbGV4OjAgMCBhdXRvO2FsaWduLXNlbGY6c3RyZXRjaDtncmlkLWNvbHVtbjoxIC8gLTE7d2lkdGg6MTAwJTttaW4td2lkdGg6MDttYXgtd2lkdGg6MTAwJTttYXJnaW46OHB4IDAgMTRweDtwYWRkaW5nOjEycHg7Ym9yZGVyOjFw",
      "eCBzb2xpZCAjYjVkNGM3O2JvcmRlci1yYWRpdXM6OHB4O2JhY2tncm91bmQ6I2YxZmFmNjtjbGVhcjpib3RoO292ZXJmbG93LXdyYXA6YW55d2hlcmUnOwogICAgICAgIGNvbnN0IGxhYmVsPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2xhYmVsJyk7bGFiZWwudGV4dENvbnRlbnQ9J1Z5c3RhdmVuw60gRlQgcG91a2F6dSc7bGFiZWwuaHRtbEZvcj0nZnl6aW9uLXZpc2l0LXZvdWNoZXItaXNzdWVkLScrKCsrdm91Y2hlckNvdW50ZXJTZXF1ZW5jZSk7bGFiZWwuc3R5bGUuY3NzVGV4dD0nZGlzcGxheTpibG9jaztmb250LXNpemU6MTNweDttYXJnaW4tYm90dG9tOjVweCc7CiAgICAgICAgY29uc3QgaW5wdXQ9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnaW5wdXQnKTtpbnB1dC50eXBlPSdkYXRlJztpbnB1dC5pZD1sYWJlbC5odG1sRm9yO2lucHV0LnN0eWxlLmNzc1RleHQ9J3BhZGRpbmc6N3B4O2JvcmRlcjoxcHggc29saWQgI2I1YzVjZTtib3JkZXItcmFkaXVzOjVweDtiYWNrZ3JvdW5kOndoaXRlO2NvbG9yOiMyMDM3NDMnOwogICAgICAgIGNvbnN0IG91dHB1dD1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdwJyk7b3V0cHV0LnNldEF0dHJpYnV0ZSgncm9sZScsJ3N0YXR1cycpO291dHB1dC5zZXRBdHRyaWJ1dGUoJ2FyaWEtbGl2ZScsJ3BvbGl0ZScpO291dHB1dC5zdHlsZS5jc3NUZXh0PSdtYXJnaW46OHB4IDAgMDtmb250LXNpemU6MTRweDtmb250LXdlaWdodDo2MDAnOwogICAgICAgIGNvbnN0IGhpbnQ9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgn",
      "cCcpO2hpbnQudGV4dENvbnRlbnQ9J0xpbWl0IDQwIGRuw60gc2Ugdnp0YWh1amUgbmEgcHJ2bsOtIG7DoXbFoXTEm3Z1LiBVIGRhbMWhw61jaCBuw6F2xaF0xJt2IHPDqXJpZSBtxa/FvmUgYsO9dCBwb8SNZXQgZG7DrSB2ecWhxaHDrS4nO2hpbnQuc3R5bGUuY3NzVGV4dD0nZm9udC1zaXplOjEycHg7bWFyZ2luOjZweCAwIDA7Y29sb3I6IzQ3NTU2OSc7CiAgICAgICAgYm94LmFwcGVuZChsYWJlbCxpbnB1dCxvdXRwdXQsaGludCk7Y291bnRlcj17Ym94LGlucHV0LG91dHB1dCxzaWduYXR1cmU6bnVsbCxrZXk6bnVsbH07dm91Y2hlckNvdW50ZXJzLnNldChmb3JtLGNvdW50ZXIpOwogICAgICAgIGlucHV0LmFkZEV2ZW50TGlzdGVuZXIoJ2lucHV0JywoKT0+ewogICAgICAgICAgaWYoY291bnRlci5rZXkpe2VsKCd2b3VjaGVyLWlzc3VlZCcpLnZhbHVlPWlucHV0LnZhbHVlO3ZvdWNoZXJQYXRpZW50SWQ9Y291bnRlci5rZXk7cmVtZW1iZXJTZWFyY2hEcmFmdCgpO30KICAgICAgICAgIHN5bmNWaXNpdFZvdWNoZXJDb3VudGVyKCk7CiAgICAgICAgfSk7CiAgICAgICAgZm9ybS5hZGRFdmVudExpc3RlbmVyKCdpbnB1dCcsc3luY1Zpc2l0Vm91Y2hlckNvdW50ZXIpO2Zvcm0uYWRkRXZlbnRMaXN0ZW5lcignY2hhbmdlJyxzeW5jVmlzaXRWb3VjaGVyQ291bnRlcik7CiAgICAgIH0KICAgICAgaWYoY2xpZW50TmFtZSljb3VudGVyLmNsaWVudE5hbWU9Y2xpZW50TmFtZTsKICAgICAgY29uc3QgZGF0ZVJvdz1ncm91cC5jbG9zZXN0KCcuZGF0ZS10aW1l",
      "JyksYW5jaG9yPWRhdGVSb3cmJmZvcm0uY29udGFpbnMoZGF0ZVJvdyk/ZGF0ZVJvdzpncm91cDsKICAgICAgaWYoY291bnRlci5ib3gucHJldmlvdXNFbGVtZW50U2libGluZyE9PWFuY2hvcilhbmNob3IuYWZ0ZXIoY291bnRlci5ib3gpOwogICAgICBpZihjb3VudGVyLnNpZ25hdHVyZSE9PXNpZ25hdHVyZSl7CiAgICAgICAgY291bnRlci5zaWduYXR1cmU9c2lnbmF0dXJlO2NvdW50ZXIua2V5PWtleTtjb3VudGVyLmlucHV0LnZhbHVlPScnOwogICAgICAgIGlmKGtleSYma2V5PT09dm91Y2hlclBhdGllbnRJZCljb3VudGVyLmlucHV0LnZhbHVlPWVsKCd2b3VjaGVyLWlzc3VlZCcpLnZhbHVlOwogICAgICAgIGVsc2UgaWYoa2V5KXRyeXtjb25zdCBzYXZlZD1KU09OLnBhcnNlKHNlc3Npb25TdG9yYWdlLmdldEl0ZW0oJ2Z5emlvbi1wbHVzLXNlYXJjaC1kcmFmdC12MTonK2tleSl8fCdudWxsJyk7aWYoc2F2ZWQ/LnNjaGVtYT09PTEmJnZvdWNoZXJWaXNpdFN0YXR1cyhzYXZlZC52b3VjaGVyLHNhdmVkLnZvdWNoZXIpLmtpbmQ9PT0nb2snKWNvdW50ZXIuaW5wdXQudmFsdWU9c2F2ZWQudm91Y2hlcjt9Y2F0Y2goXyl7fQogICAgICB9CiAgICAgIGlmKGtleSYma2V5PT09dm91Y2hlclBhdGllbnRJZCl7CiAgICAgICAgaWYoY291bnRlci5sYXN0UGFuZWxWYWx1ZSE9PWVsKCd2b3VjaGVyLWlzc3VlZCcpLnZhbHVlKWNvdW50ZXIuaW5wdXQudmFsdWU9ZWwoJ3ZvdWNoZXItaXNzdWVkJykudmFsdWU7CiAgICAgICAgY291bnRlci5sYXN0UGFuZWxW",
      "YWx1ZT1lbCgndm91Y2hlci1pc3N1ZWQnKS52YWx1ZTsKICAgICAgfWVsc2UgY291bnRlci5sYXN0UGFuZWxWYWx1ZT1udWxsOwogICAgICBjb25zdCByZXN1bHQ9dm91Y2hlclZpc2l0U3RhdHVzKGNvdW50ZXIuaW5wdXQudmFsdWUsZGF0ZUlucHV0LnZhbHVlKSx3YXJuaW5nPVsnbGF0ZScsJ2JlZm9yZScsJ2ludmFsaWQnXS5pbmNsdWRlcyhyZXN1bHQua2luZCk7CiAgICAgIGNvdW50ZXIuYm94LmRhdGFzZXQuc3RhdHVzPXJlc3VsdC5raW5kO2NvdW50ZXIuYm94LnN0eWxlLmJhY2tncm91bmQ9d2FybmluZz8nI2ZmZjBlZSc6JyNmMWZhZjYnO2NvdW50ZXIuYm94LnN0eWxlLmJvcmRlckNvbG9yPXdhcm5pbmc/JyNjMzQ2MzInOicjYjVkNGM3JzsKICAgICAgY291bnRlci5vdXRwdXQuc3R5bGUuY29sb3I9d2FybmluZz8nI2E0MjMxOCc6JyMxNzZiNTAnO2lmKGNvdW50ZXIub3V0cHV0LnRleHRDb250ZW50IT09cmVzdWx0LnRleHQpY291bnRlci5vdXRwdXQudGV4dENvbnRlbnQ9cmVzdWx0LnRleHQ7CiAgICB9CiAgICB0aWxlUm9vdC5xdWVyeVNlbGVjdG9yKCdidXR0b24nKS5vbmNsaWNrPSgpPT57CiAgICAgIGNvbnN0IGtleT1wYXRpZW50Q2FyZEtleShsb2NhdGlvbi5wYXRobmFtZSk7aWYoIWtleSlyZXR1cm47CiAgICAgIGlmKHZvdWNoZXJQYXRpZW50SWQhPT1rZXkpe2VsKCd2b3VjaGVyLWlzc3VlZCcpLnZhbHVlPScnO2NsZWFyKCk7cmVzdWx0TG9hZGVkPW51bGw7fQogICAgICB2b3VjaGVyUGF0aWVudElkPWtleTsKICAgICAgYWN0aXZl",
      "Q2FyZFBhdGg9bG9jYXRpb24ucGF0aG5hbWU7Ym9va2luZ1BhdGllbnRJZD1rZXk7CiAgICAgIGNhcmRDb250ZXh0LnRleHRDb250ZW50PSdPdGV2xZllbm8geiBrYXJ0eSBrbGllbnRhIMSNLiAnK2tleSsnLiBWeWJlcnRlIHRlcm3DrW4gYSBrbGlrbsSbdGUgbmEgUMWZaXByYXZpdCBuw6F2xaF0xJt2dS4gRnl6aW9uKyBvdGV2xZllICsgTsOhdsWhdMSbdmEsIHBvxI1rw6EgbmEga2xpZW50YSBhIGRvcGxuw60gw7pkYWplIHRlcm3DrW51Lic7CiAgICAgIGNhcmRDb250ZXh0LmhpZGRlbj1mYWxzZTtlbCgncGFuZWwnKS5oaWRkZW49ZmFsc2U7a2VlcEluc2lkZShlbCgnd2lkZ2V0JykpO3JlbmRlcigpOwogICAgICBpZighc3RhdGUudHJhbnNwb3J0KWVsKCduYXZpZ2F0aW9uJykudGV4dENvbnRlbnQ9J1BybyBuYcSNdGVuw60gZG9zdHVwbm9zdGkgbmVqcHJ2ZSBvdGV2xZlldGUgYsSbxb5uw70ga2FsZW5kw6HFmSBGeXppb251LiBQb3TDqSBzZSB2cmHFpXRlIG5hIGthcnR1IGtsaWVudGEuJzsKICAgICAgZWwoJ2Nsb3NlJykuZm9jdXMoKTsKICAgIH07CiAgICBjb25zdCBuYXRpdmVWaXNpdFNlYXJjaEJ1dHRvbnM9bmV3IE1hcCgpOwogICAgZnVuY3Rpb24gc3luY05hdGl2ZVZpc2l0U2VhcmNoKCl7CiAgICAgIGxldCBmb3JtOwogICAgICB0cnl7Zm9ybT12aXNpdEZvcm0oKTt9Y2F0Y2goXyl7cmV0dXJuO30KICAgICAgY29uc3QgdGFyZ2V0cz1uZXcgU2V0KGZvcm0/Wy4uLmZvcm0ucXVlcnlTZWxlY3RvckFsbCgnYnV0dG9uLGFbcm9sZT0iYnV0",
      "dG9uIl0sYS5xLWJ0bicpXQogICAgICAgIC5maWx0ZXIoYnV0dG9uPT5uZXdWaXNpdEJ1dHRvblRleHQoYnV0dG9uKT09PSduYWppdCB0ZXJtaW4nKTpbXSk7CiAgICAgIGZvcihjb25zdCBbYnV0dG9uLHByZXZpb3VzXSBvZiBuYXRpdmVWaXNpdFNlYXJjaEJ1dHRvbnMpewogICAgICAgIGlmKHRhcmdldHMuaGFzKGJ1dHRvbikpY29udGludWU7CiAgICAgICAgaWYocHJldmlvdXMudmFsdWUpYnV0dG9uLnN0eWxlLnNldFByb3BlcnR5KCdkaXNwbGF5JyxwcmV2aW91cy52YWx1ZSxwcmV2aW91cy5wcmlvcml0eSk7CiAgICAgICAgZWxzZSBidXR0b24uc3R5bGUucmVtb3ZlUHJvcGVydHkoJ2Rpc3BsYXknKTsKICAgICAgICBuYXRpdmVWaXNpdFNlYXJjaEJ1dHRvbnMuZGVsZXRlKGJ1dHRvbik7CiAgICAgIH0KICAgICAgZm9yKGNvbnN0IGJ1dHRvbiBvZiB0YXJnZXRzKXsKICAgICAgICBpZighbmF0aXZlVmlzaXRTZWFyY2hCdXR0b25zLmhhcyhidXR0b24pKW5hdGl2ZVZpc2l0U2VhcmNoQnV0dG9ucy5zZXQoYnV0dG9uLHsKICAgICAgICAgIHZhbHVlOmJ1dHRvbi5zdHlsZS5nZXRQcm9wZXJ0eVZhbHVlKCdkaXNwbGF5JykscHJpb3JpdHk6YnV0dG9uLnN0eWxlLmdldFByb3BlcnR5UHJpb3JpdHkoJ2Rpc3BsYXknKQogICAgICAgIH0pOwogICAgICAgIGJ1dHRvbi5zdHlsZS5zZXRQcm9wZXJ0eSgnZGlzcGxheScsJ25vbmUnLCdpbXBvcnRhbnQnKTsKICAgICAgfQogICAgfQogICAgY29uc3QgaGlkZGVuTmF0aXZlVmlzaXRCdXR0b25zPW5ldyBNYXAo",
      "KTsKICAgIGZ1bmN0aW9uIHN5bmNOYXRpdmVWaXNpdEJ1dHRvbigpewogICAgICBjb25zdCBvbkNhcmQ9ISFwYXRpZW50Q2FyZEtleShsb2NhdGlvbi5wYXRobmFtZSkmJiEvXC9uZXdcLz8kLy50ZXN0KGxvY2F0aW9uLnBhdGhuYW1lKTsKICAgICAgY29uc3QgdGFyZ2V0cz1uZXcgU2V0KHByZWZlcmVuY2VzLmhpZGVOYXRpdmVWaXNpdEJ1dHRvbiYmb25DYXJkP1suLi5kb2N1bWVudC5xdWVyeVNlbGVjdG9yQWxsKCdidXR0b24sYScpXS5maWx0ZXIoYnV0dG9uPT4KICAgICAgICAodmlzaXRWaXNpYmxlKGJ1dHRvbil8fGhpZGRlbk5hdGl2ZVZpc2l0QnV0dG9ucy5oYXMoYnV0dG9uKSkmJiFidXR0b24uY2xvc2VzdCgnZm9ybSxbcm9sZT0iZGlhbG9nIl0sLnEtZGlhbG9nJykmJgogICAgICAgIFsnbm92YSBuYXZzdGV2YScsJ25hdnN0ZXZhJ10uaW5jbHVkZXMobmV3VmlzaXRCdXR0b25UZXh0KGJ1dHRvbikpKTpbXSk7CiAgICAgIGZvcihjb25zdCBbYnV0dG9uLHByZXZpb3VzXSBvZiBoaWRkZW5OYXRpdmVWaXNpdEJ1dHRvbnMpewogICAgICAgIGlmKHRhcmdldHMuaGFzKGJ1dHRvbikpY29udGludWU7CiAgICAgICAgaWYocHJldmlvdXMudmFsdWUpYnV0dG9uLnN0eWxlLnNldFByb3BlcnR5KCdkaXNwbGF5JyxwcmV2aW91cy52YWx1ZSxwcmV2aW91cy5wcmlvcml0eSk7CiAgICAgICAgZWxzZSBidXR0b24uc3R5bGUucmVtb3ZlUHJvcGVydHkoJ2Rpc3BsYXknKTsKICAgICAgICBidXR0b24ucmVtb3ZlQXR0cmlidXRlKCdkYXRhLWZ5emlvbi1wbHVz",
      "LWhpZGRlbi1uZXctdmlzaXQnKTtoaWRkZW5OYXRpdmVWaXNpdEJ1dHRvbnMuZGVsZXRlKGJ1dHRvbik7CiAgICAgIH0KICAgICAgZm9yKGNvbnN0IGJ1dHRvbiBvZiB0YXJnZXRzKXsKICAgICAgICBpZighaGlkZGVuTmF0aXZlVmlzaXRCdXR0b25zLmhhcyhidXR0b24pKWhpZGRlbk5hdGl2ZVZpc2l0QnV0dG9ucy5zZXQoYnV0dG9uLHt2YWx1ZTpidXR0b24uc3R5bGUuZ2V0UHJvcGVydHlWYWx1ZSgnZGlzcGxheScpLHByaW9yaXR5OmJ1dHRvbi5zdHlsZS5nZXRQcm9wZXJ0eVByaW9yaXR5KCdkaXNwbGF5Jyl9KTsKICAgICAgICBidXR0b24uc2V0QXR0cmlidXRlKCdkYXRhLWZ5emlvbi1wbHVzLWhpZGRlbi1uZXctdmlzaXQnLCcnKTtidXR0b24uc3R5bGUuc2V0UHJvcGVydHkoJ2Rpc3BsYXknLCdub25lJywnaW1wb3J0YW50Jyk7CiAgICAgIH0KICAgIH0KICAgIGZ1bmN0aW9uIHN5bmNQYXRpZW50VGlsZSgpewogICAgICBzeW5jVmlzaXRWb3VjaGVyQ291bnRlcigpOwogICAgICBzeW5jTmF0aXZlVmlzaXRTZWFyY2goKTtzeW5jTmF0aXZlVmlzaXRCdXR0b24oKTsKICAgICAgaWYoIXByZWZlcmVuY2VzLmJvb2tpbmdNb2R1bGUpe2RldGFjaENhcmRUaWxlKCk7Ym9va2luZ1BhdGllbnRJZD1udWxsO2FjdGl2ZUNhcmRQYXRoPW51bGw7Y2FyZENvbnRleHQuaGlkZGVuPXRydWU7Y2FyZENvbnRleHQudGV4dENvbnRlbnQ9Jyc7cmV0dXJuO30KICAgICAgY29uc3Qga2V5PXBhdGllbnRDYXJkS2V5KGxvY2F0aW9uLnBhdGhuYW1lKTsKICAgICAgaWYo",
      "a2V5JiZ2b3VjaGVyUGF0aWVudElkJiZrZXkhPT12b3VjaGVyUGF0aWVudElkKXtlbCgndm91Y2hlci1pc3N1ZWQnKS52YWx1ZT0nJzt2b3VjaGVyUGF0aWVudElkPW51bGw7Y2xlYXIoKTtyZXN1bHRMb2FkZWQ9bnVsbDt9CiAgICAgIGlmKGtleSYmYm9va2luZ1BhdGllbnRJZCYma2V5IT09Ym9va2luZ1BhdGllbnRJZCl7Ym9va2luZ1BhdGllbnRJZD1udWxsO2FjdGl2ZUNhcmRQYXRoPW51bGw7Y2FyZENvbnRleHQuaGlkZGVuPXRydWU7Y2FyZENvbnRleHQudGV4dENvbnRlbnQ9Jyc7fQogICAgICBpZigha2V5KXtkZXRhY2hDYXJkVGlsZSgpO3JldHVybjt9CiAgICAgIGNvbnN0IGJ1dHRvbnM9Wy4uLmRvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGwoJ2J1dHRvbixhJyldLmZpbHRlcihidXR0b249Pih2aXNpdFZpc2libGUoYnV0dG9uKXx8YnV0dG9uLmhhc0F0dHJpYnV0ZSgnZGF0YS1meXppb24tcGx1cy1oaWRkZW4tbmV3LXZpc2l0JykpJiYKICAgICAgICAhYnV0dG9uLmNsb3Nlc3QoJ2Zvcm0sW3JvbGU9ImRpYWxvZyJdLC5xLWRpYWxvZycpJiZbJ25vdmEgbmF2c3RldmEnLCduYXZzdGV2YSddLmluY2x1ZGVzKG5ld1Zpc2l0QnV0dG9uVGV4dChidXR0b24pKSk7CiAgICAgIGlmKGJ1dHRvbnMubGVuZ3RoIT09MSl7ZGV0YWNoQ2FyZFRpbGUoKTtyZXR1cm47fQogICAgICBjb25zdCBhbmNob3I9YnV0dG9uc1swXTsKICAgICAgaWYoY2FyZEJ1dHRvblN0YWNrJiZhbmNob3IucGFyZW50RWxlbWVudD09PWNhcmRCdXR0b25TdGFjayl7CiAgICAgICAg",
      "aWYoY2FyZFRpbGVIb3N0LnBhcmVudEVsZW1lbnQhPT1jYXJkQnV0dG9uU3RhY2spY2FyZEJ1dHRvblN0YWNrLnByZXBlbmQoY2FyZFRpbGVIb3N0KTtyZXR1cm47CiAgICAgIH0KICAgICAgZGV0YWNoQ2FyZFRpbGUoKTsKICAgICAgY2FyZEJ1dHRvblN0YWNrPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2RpdicpO2NhcmRCdXR0b25TdGFjay5jbGFzc05hbWU9J2Z5emlvbi1wbHVzLXZpc2l0LXN0YWNrJzsKICAgICAgY2FyZEJ1dHRvblN0YWNrLnN0eWxlLmNzc1RleHQ9J2Rpc3BsYXk6aW5saW5lLWZsZXg7ZmxleC1kaXJlY3Rpb246Y29sdW1uO2FsaWduLWl0ZW1zOnN0cmV0Y2g7Z2FwOjZweDttYXgtd2lkdGg6MTAwJTt2ZXJ0aWNhbC1hbGlnbjp0b3AnOwogICAgICBhbmNob3IuYmVmb3JlKGNhcmRCdXR0b25TdGFjayk7Y2FyZEJ1dHRvblN0YWNrLmFwcGVuZChjYXJkVGlsZUhvc3QsYW5jaG9yKTsKCiAgICB9CiAgICBzeW5jUGF0aWVudFRpbGUoKTtzZXRJbnRlcnZhbChzeW5jUGF0aWVudFRpbGUsODAwKTsKCiAgICBmdW5jdGlvbiBkcmFnZ2FibGUoaGFuZGxlLCB0YXJnZXQpIHsKICAgICAgbGV0IGRyYWcgPSBudWxsLCBzdXBwcmVzcyA9IGZhbHNlOwogICAgICBoYW5kbGUuYWRkRXZlbnRMaXN0ZW5lcigncG9pbnRlcmRvd24nLCBlID0+IHsKICAgICAgICBpZiAoZS5idXR0b24gIT09IDAgfHwgZS50YXJnZXQuY2xvc2VzdCgnYnV0dG9uJykgJiYgZS50YXJnZXQgIT09IGhhbmRsZSkgcmV0dXJuOwogICAgICAgIGNvbnN0IGJveCA9IHRhcmdl",
      "dC5nZXRCb3VuZGluZ0NsaWVudFJlY3QoKTsKICAgICAgICBkcmFnID0geyBpZDogZS5wb2ludGVySWQsIHg6IGUuY2xpZW50WCwgeTogZS5jbGllbnRZLCBsZWZ0OiBib3gubGVmdCwgdG9wOiBib3gudG9wLCBtb3ZlZDogZmFsc2UgfTsKICAgICAgICBzdXBwcmVzcyA9IGZhbHNlOyBoYW5kbGUuc2V0UG9pbnRlckNhcHR1cmUoZS5wb2ludGVySWQpOwogICAgICB9KTsKICAgICAgaGFuZGxlLmFkZEV2ZW50TGlzdGVuZXIoJ3BvaW50ZXJtb3ZlJywgZSA9PiB7CiAgICAgICAgaWYgKCFkcmFnIHx8IGRyYWcuaWQgIT09IGUucG9pbnRlcklkKSByZXR1cm47CiAgICAgICAgY29uc3QgZHggPSBlLmNsaWVudFggLSBkcmFnLngsIGR5ID0gZS5jbGllbnRZIC0gZHJhZy55OwogICAgICAgIGlmIChNYXRoLmh5cG90KGR4LCBkeSkgPCA0ICYmICFkcmFnLm1vdmVkKSByZXR1cm47CiAgICAgICAgZHJhZy5tb3ZlZCA9IHRydWU7CiAgICAgICAgdGFyZ2V0LnN0eWxlLmxlZnQgPSBgJHtkcmFnLmxlZnQgKyBkeH1weGA7IHRhcmdldC5zdHlsZS50b3AgPSBgJHtkcmFnLnRvcCArIGR5fXB4YDsgdGFyZ2V0LnN0eWxlLmJvdHRvbSA9ICdhdXRvJzsKICAgICAgICBrZWVwSW5zaWRlKHRhcmdldCk7CiAgICAgIH0pOwogICAgICBjb25zdCBlbmQgPSBlID0+IHsKICAgICAgICBpZiAoIWRyYWcgfHwgZHJhZy5pZCAhPT0gZS5wb2ludGVySWQpIHJldHVybjsKICAgICAgICBzdXBwcmVzcyA9IGRyYWcubW92ZWQ7CiAgICAgICAgaWYoZHJhZy5tb3ZlZCl7Y29uc3QgYm94",
      "PXRhcmdldC5nZXRCb3VuZGluZ0NsaWVudFJlY3QoKTtwcmVmZXJlbmNlcy5wb3NpdGlvbj17eDpNYXRoLm1heCgwLGJveC5sZWZ0KSx5Ok1hdGgubWF4KDAsYm94LnRvcCl9O3BlcnNpc3RQcmVmZXJlbmNlcygpO30KICAgICAgICBkcmFnID0gbnVsbDsKICAgICAgICBpZiAoaGFuZGxlLmhhc1BvaW50ZXJDYXB0dXJlKGUucG9pbnRlcklkKSkgaGFuZGxlLnJlbGVhc2VQb2ludGVyQ2FwdHVyZShlLnBvaW50ZXJJZCk7CiAgICAgICAgc2V0VGltZW91dCgoKSA9PiB7IHN1cHByZXNzID0gZmFsc2U7IH0sIDApOwogICAgICB9OwogICAgICBoYW5kbGUuYWRkRXZlbnRMaXN0ZW5lcigncG9pbnRlcnVwJywgZW5kKTsgaGFuZGxlLmFkZEV2ZW50TGlzdGVuZXIoJ3BvaW50ZXJjYW5jZWwnLCBlbmQpOwogICAgICBoYW5kbGUuYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCBlID0+IHsgaWYgKHN1cHByZXNzKSB7IGUucHJldmVudERlZmF1bHQoKTsgZS5zdG9wSW1tZWRpYXRlUHJvcGFnYXRpb24oKTsgfSB9LCB0cnVlKTsKICAgIH0KICAgIGRyYWdnYWJsZShlbCgndG9nZ2xlJyksIGVsKCd3aWRnZXQnKSk7IGRyYWdnYWJsZShlbCgnaGVhZGluZycpLCBlbCgnd2lkZ2V0JykpOwogICAgd2luZG93LmFkZEV2ZW50TGlzdGVuZXIoJ3Jlc2l6ZScsICgpID0+IGtlZXBJbnNpZGUoZWwoJ3dpZGdldCcpKSk7CiAgICBmb3IgKGNvbnN0IGlkIG9mIFsndGhlcmFwaXN0JywgJ2R1cmF0aW9uJywgJ2Zyb20nLCAnZGF5cyddKSBlbChpZCkub25pbnB1dCA9ICgpID0+IHsg",
      "Y2xlYXIoKTsgcmVzdWx0TG9hZGVkID0gbnVsbDsgcmVuZGVyKCk7IH07CiAgICBlbCgndGhlcmFwaXN0Jykub25jaGFuZ2UgPSAoKSA9PiB7ZWwoJ3RoZXJhcGlzdCcpLm9uaW5wdXQoKTtzYXZlVGhlcmFwaXN0U2VsZWN0aW9uKCk7fTsKICAgIGZvcihjb25zdCBpbnB1dCBvZiBbLi4ucGF0aWVudERheXMudmFsdWVzKCksZWwoJ3BhdGllbnQtZnJvbScpLGVsKCdwYXRpZW50LXRvJyldKWlucHV0Lm9uY2hhbmdlPSgpPT57Y2xlYXIoKTtyZXN1bHRMb2FkZWQ9bnVsbDt9OwogICAgZWwoJ2ZpcnN0LXdpdGhpbjQwJykub25jaGFuZ2U9KCk9PnsKICAgICAgcHJlZmVyZW5jZXM9dmFsaWRhdGVQcmVmZXJlbmNlcyh7Li4ucHJlZmVyZW5jZXMsZmlyc3RXaXRoaW40MDplbCgnZmlyc3Qtd2l0aGluNDAnKS5jaGVja2VkfSk7CiAgICAgIGNsZWFyKCk7cmVzdWx0TG9hZGVkPW51bGw7cGVyc2lzdFByZWZlcmVuY2VzKCk7CiAgICB9OwogICAgZWwoJ3ZvdWNoZXItaXNzdWVkJykub25pbnB1dD0oKT0+e2NsZWFyKCk7cmVzdWx0TG9hZGVkPW51bGw7fTsKICAgIGVsKCdzZXJpZXMtY291bnQnKS5vbmlucHV0PSgpPT57Y2xlYXIoKTtyZXN1bHRMb2FkZWQ9bnVsbDt9OwogICAgZWwoJ3Nlcmllcy1jb3VudCcpLm9uY2hhbmdlPSgpPT57CiAgICAgIHRyeXtwcmVmZXJlbmNlcz12YWxpZGF0ZVByZWZlcmVuY2VzKHsuLi5wcmVmZXJlbmNlcyxzZXJpZXNDb3VudDpOdW1iZXIoZWwoJ3Nlcmllcy1jb3VudCcpLnZhbHVlKX0pO3BlcnNpc3RQcmVmZXJlbmNlcygpO30K",
      "ICAgICAgY2F0Y2goZSl7ZWwoJ21lc3NhZ2UnKS50ZXh0Q29udGVudD1lLm1lc3NhZ2U7fQogICAgfTsKICAgIGVsKCdzZXJpZXMtc2luZ2xlJykub25jaGFuZ2U9KCk9PnsKICAgICAgcHJlZmVyZW5jZXM9dmFsaWRhdGVQcmVmZXJlbmNlcyh7Li4ucHJlZmVyZW5jZXMsc2VyaWVzU2luZ2xlOmVsKCdzZXJpZXMtc2luZ2xlJykuY2hlY2tlZH0pOwogICAgICBjbGVhcigpO3Jlc3VsdExvYWRlZD1udWxsO3BlcnNpc3RQcmVmZXJlbmNlcygpOwogICAgfTsKICAgIGZ1bmN0aW9uIHNldEFsbFNlbGVjdGlvbihpbmNsdWRlKSB7CiAgICAgIGZvciAoY29uc3QgW2lkLCBpbnB1dF0gb2YgY2hlY2tib3hlcykgeyBpbnB1dC5jaGVja2VkID0gaW5jbHVkZTsgaWYgKGluY2x1ZGUpIGV4Y2x1ZGVkLmRlbGV0ZShpZCk7IGVsc2UgZXhjbHVkZWQuYWRkKGlkKTsgfQogICAgICBjbGVhcigpOyByZXN1bHRMb2FkZWQgPSBudWxsOyBzYXZlVGhlcmFwaXN0U2VsZWN0aW9uKCk7cmVuZGVyKCk7CiAgICB9CiAgICBlbCgnc2VsZWN0LWFsbCcpLm9uY2xpY2sgPSAoKSA9PiBzZXRBbGxTZWxlY3Rpb24odHJ1ZSk7CiAgICBlbCgnc2VsZWN0LW5vbmUnKS5vbmNsaWNrID0gKCkgPT4gc2V0QWxsU2VsZWN0aW9uKGZhbHNlKTsKICAgIGVsKCdzZXR0aW5ncy10b2dnbGUnKS5vbmNsaWNrID0gKCkgPT4gewogICAgICBlbCgnc2V0dGluZ3MnKS5oaWRkZW4gPSAhZWwoJ3NldHRpbmdzJykuaGlkZGVuOwogICAgICBlbCgnc2V0dGluZ3MtdG9nZ2xlJykuc2V0QXR0cmlidXRlKCdh",
      "cmlhLWV4cGFuZGVkJywgU3RyaW5nKCFlbCgnc2V0dGluZ3MnKS5oaWRkZW4pKTsKICAgICAgZWwoJ3NldHRpbmdzLXRvZ2dsZScpLnNldEF0dHJpYnV0ZSgnYXJpYS1sYWJlbCcsZWwoJ3NldHRpbmdzJykuaGlkZGVuPydPdGV2xZnDrXQgbmFzdGF2ZW7DrSBGeXppb24rJzonWmF2xZnDrXQgbmFzdGF2ZW7DrSBGeXppb24rJyk7CiAgICAgIHBvc2l0aW9uU2V0dGluZ3NEb2NrKCk7CiAgICB9OwogICAgZWwoJ3NldHRpbmdzLWNsb3NlJykub25jbGljaz0oKT0+ewogICAgICBlbCgnc2V0dGluZ3MnKS5oaWRkZW49dHJ1ZTtlbCgnc2V0dGluZ3MtdG9nZ2xlJykuc2V0QXR0cmlidXRlKCdhcmlhLWV4cGFuZGVkJywnZmFsc2UnKTtlbCgnc2V0dGluZ3MtdG9nZ2xlJykuc2V0QXR0cmlidXRlKCdhcmlhLWxhYmVsJywnT3RldsWZw610IG5hc3RhdmVuw60gRnl6aW9uKycpOwogICAgfTsKICAgIGVsKCdzZXR0aW5ncy1yZXNldCcpLm9uY2xpY2sgPSAoKSA9PiB7CiAgICAgIHBlcm1hbmVudGx5SGlkZGVuLmNsZWFyKCk7CiAgICAgIGZvciAoY29uc3QgaW5wdXQgb2Ygc2V0dGluZ3NJbnB1dHMudmFsdWVzKCkpIGlucHV0LmNoZWNrZWQgPSB0cnVlOwogICAgICBzYXZlU2V0dGluZ3MoKTsKICAgIH07CiAgICBlbCgndGhlcmFwaXN0cy10b2dnbGUnKS5vbmNsaWNrPSgpPT57CiAgICAgIGVsKCd0aGVyYXBpc3RzLXBhbmVsJykuaGlkZGVuPSFlbCgndGhlcmFwaXN0cy1wYW5lbCcpLmhpZGRlbjsKICAgICAgZWwoJ3RoZXJhcGlzdHMtdG9nZ2xlJykuc2V0QXR0",
      "cmlidXRlKCdhcmlhLWV4cGFuZGVkJyxTdHJpbmcoIWVsKCd0aGVyYXBpc3RzLXBhbmVsJykuaGlkZGVuKSk7CiAgICAgIHBvc2l0aW9uVGhlcmFwaXN0RG9jaygpOwogICAgfTsKICAgIGFzeW5jIGZ1bmN0aW9uIGNoYW5nZVRoZXJhcGlzdHMobW9kZSl7CiAgICAgIGlmKHNlYXJjaGluZ3x8bmF2aWdhdGluZylyZXR1cm47CiAgICAgIGlmKCFzdGF0ZS50cmFuc3BvcnQpe2VsKCd0aGVyYXBpc3RzLW1lc3NhZ2UnKS50ZXh0Q29udGVudD0nTmVqcHJ2ZSBvdGV2xZlldGUga2FsZW5kw6HFmSBhIHBvxI1rZWp0ZSBuYSBwxZlpaGzDocWhZW7DqSBuYcSNdGVuw60gZGF0Lic7cmV0dXJuO30KICAgICAgbmF2aWdhdGluZz10cnVlO3JlbmRlcigpOwogICAgICBjb25zdCBzbmFwc2hvdD1zdGF0ZS5jaGFuZ2VzLGFib3J0PW5ldyBBYm9ydENvbnRyb2xsZXIoKSx0aW1lb3V0PXNldFRpbWVvdXQoKCk9PmFib3J0LmFib3J0KCksVElNRU9VVFMuc2VhcmNoKTsKICAgICAgY29uc3QgY2hlY2s9KCk9PntpZihhYm9ydC5zaWduYWwuYWJvcnRlZHx8c25hcHNob3QhPT1zdGF0ZS5jaGFuZ2VzKXRocm93IEVycm9yKCdPcGVyYWNlIGJ5bGEgcMWZZXJ1xaFlbmEuIFprb250cm9sdWp0ZSBha3R1w6FsbsOtIHbDvWLEm3IgdGVyYXBldXTFry4nKTt9OwogICAgICBjb25zdCB0cmFuc3BvcnQ9e2hlYWRlcnM6bmV3IEhlYWRlcnMoc3RhdGUudHJhbnNwb3J0LmhlYWRlcnMpLGNyZWRlbnRpYWxzOnN0YXRlLnRyYW5zcG9ydC5jcmVkZW50aWFsc307CiAgICAgIGVsKCd0aGVy",
      "YXBpc3RzLWRpYWdub3N0aWNzJykuaGlkZGVuPXRydWU7ZWwoJ3RoZXJhcGlzdHMtcmVhc29ucycpLnJlcGxhY2VDaGlsZHJlbigpOwogICAgICBlbCgndGhlcmFwaXN0cy1tZXNzYWdlJykudGV4dENvbnRlbnQ9J05hxI3DrXTDoW0gYWt0dcOhbG7DrSB0ZXJhcGV1dHnigKYnOwogICAgICB0cnl7CiAgICAgICAgY29uc3QgcmVzb3VyY2VzPWFycmF5T2YoYXdhaXQgcmVhZEFwaSgnaHR0cHM6Ly9hcGkuZnl6aW9uLmN6L3YxL2NhbGVuZGFyLXVzZXJzL3Jlc291cmNlcy8nLHRyYW5zcG9ydCxhYm9ydC5zaWduYWwpKTsKICAgICAgICBjaGVjaygpOwogICAgICAgIGNvbnN0IGFsbG93ZWRSZXNvdXJjZXM9cmVzb3VyY2VzLmZpbHRlcihyPT4hcGVybWFuZW50bHlIaWRkZW4uaGFzKHIuaWQpKTsKICAgICAgICBsZXQgZGVzaXJlZD1tb2RlPT09J2FsbCc/YWxsb3dlZFJlc291cmNlcy5tYXAocj0+ci5pZCk6W107CiAgICAgICAgbGV0IHRvZGF5RGF0ZT1udWxsOwogICAgICAgIGlmKG1vZGU9PT0nbm93J3x8bW9kZT09PSd0b2RheScpewogICAgICAgICAgY29uc3Qgbm93PURhdGUubm93KCksZGF0ZT1wYXJ0cyhub3cpLmRhdGU7CiAgICAgICAgICB0b2RheURhdGU9ZGF0ZTsKICAgICAgICAgIGNvbnN0IHVybD1uZXcgVVJMKCdodHRwczovL2FwaS5meXppb24uY3ovdjEvY2FsZW5kYXItdXNlcnMvZXZlbnRzLycpOwogICAgICAgICAgdXJsLnNlYXJjaFBhcmFtcy5zZXQoJ3N0YXJ0JyxuZXcgRGF0ZShsb2NhbE1zKGRhdGUsJzAwOjAwOjAwJykpLnRvSVNP",
      "U3RyaW5nKCkpOwogICAgICAgICAgdXJsLnNlYXJjaFBhcmFtcy5zZXQoJ2VuZCcsbmV3IERhdGUobG9jYWxNcyhuZXh0RGF5KGRhdGUpLCcwMDowMDowMCcpKS50b0lTT1N0cmluZygpKTsKICAgICAgICAgIGZvcihjb25zdCByIG9mIGFsbG93ZWRSZXNvdXJjZXMpdXJsLnNlYXJjaFBhcmFtcy5hcHBlbmQoJ3VzZXJfaWRzJyxyLmlkKTsKICAgICAgICAgIGVsKCd0aGVyYXBpc3RzLW1lc3NhZ2UnKS50ZXh0Q29udGVudD1tb2RlPT09J3RvZGF5Jz8nT3bEm8WZdWppIHbFoWVjaG55IGRuZcWhbsOtIHVkw6Fsb3N0aeKApic6J092xJvFmXVqaSBwcmFjb3Zuw60gZG9idSwgdm9sbm8gYSBwcsOhdsSbIHByb2LDrWhhasOtY8OtIHVkw6Fsb3N0aeKApic7CiAgICAgICAgICBjb25zdCBldmVudHM9YWxsb3dlZFJlc291cmNlcy5sZW5ndGg/YXZhaWxhYmlsaXR5T25seShhcnJheU9mKGF3YWl0IHJlYWRBcGkodXJsLHRyYW5zcG9ydCxhYm9ydC5zaWduYWwpKSk6W107CiAgICAgICAgICBjaGVjaygpOwogICAgICAgICAgY29uc3QgY3VycmVudE5vdz1EYXRlLm5vdygpOwogICAgICAgICAgaWYocGFydHMoY3VycmVudE5vdykuZGF0ZSE9PWRhdGUpdGhyb3cgRXJyb3IoJ0LEm2hlbSBuYcSNw610w6Fuw60gc2Ugem3Em25pbCBkZW4uIFpvcGFrdWp0ZSB2w71ixJtyLicpOwogICAgICAgICAgY29uc3Qgc3RhdHVzZXM9cmVzb3VyY2VzLm1hcChyPT4oe3Jlc291cmNlOnIsLi4uKHBlcm1hbmVudGx5SGlkZGVuLmhhcyhyLmlkKT97d29ya2luZzpmYWxzZSxyZWFz",
      "b246J1Z5cG51dG8gdiBuYXN0YXZlbsOtIEZ5emlvbisuJ306bW9kZT09PSd0b2RheSc/dG9kYXlFdmVudFN0YXR1cyhyLGV2ZW50cyxjdXJyZW50Tm93KTp3b3JraW5nUmVzb3VyY2VTdGF0dXMocixldmVudHMsY3VycmVudE5vdyxwcmVmZXJlbmNlcykpfSkpOwogICAgICAgICAgZGVzaXJlZD1zdGF0dXNlcy5maWx0ZXIoaXRlbT0+aXRlbS53b3JraW5nKS5tYXAoaXRlbT0+aXRlbS5yZXNvdXJjZS5pZCk7CiAgICAgICAgICBlbCgndGhlcmFwaXN0cy1jaGVjay10aW1lJykudGV4dENvbnRlbnQ9J1Bvc291emVubyBwb2RsZSBza3V0ZcSNbsOpaG8gxI1hc3U6ICcrbmV3IEludGwuRGF0ZVRpbWVGb3JtYXQoJ2NzLUNaJyx7dGltZVpvbmU6Wk9ORSxkYXRlU3R5bGU6J3Nob3J0Jyx0aW1lU3R5bGU6J21lZGl1bSd9KS5mb3JtYXQoY3VycmVudE5vdykrJyAoUHJhaGEpLic7CiAgICAgICAgICBmb3IoY29uc3QgaXRlbSBvZiBzdGF0dXNlcyl7Y29uc3QgbGk9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnbGknKTtsaS50ZXh0Q29udGVudD1pdGVtLnJlc291cmNlLnRpdGxlKycg4oCUICcraXRlbS5yZWFzb247ZWwoJ3RoZXJhcGlzdHMtcmVhc29ucycpLmFwcGVuZChsaSk7fQogICAgICAgICAgZWwoJ3RoZXJhcGlzdHMtZGlhZ25vc3RpY3MnKS5oaWRkZW49ZmFsc2U7CiAgICAgICAgfQogICAgICAgIGNoZWNrKCk7CiAgICAgICAgaWYobW9kZT09PSd0b2RheScpewogICAgICAgICAgZWwoJ3RoZXJhcGlzdHMtbWVzc2FnZScpLnRleHRDb250ZW50PSdQxZll",
      "cMOtbsOhbSBrYWxlbmTDocWZIG5hIGRuZcWhZWvigKYnOwogICAgICAgICAgYXdhaXQgbmF2aWdhdGVDYWxlbmRhckRhdGUodG9kYXlEYXRlLGNoZWNrKTsKICAgICAgICAgIGlmKHBhcnRzKERhdGUubm93KCkpLmRhdGUhPT10b2RheURhdGUpdGhyb3cgRXJyb3IoJ0LEm2hlbSB2w71ixJtydSBzZSB6bcSbbmlsIGRlbi4gWm9wYWt1anRlIHbDvWLEm3IuJyk7CiAgICAgICAgfQogICAgICAgIGNvbnN0IGNvdW50PWF3YWl0IHNldFRoZXJhcGlzdFNlbGVjdGlvbihyZXNvdXJjZXMsZGVzaXJlZCxjaGVjayxuPT57ZWwoJ3RoZXJhcGlzdHMtbWVzc2FnZScpLnRleHRDb250ZW50PWBVcHJhdnVqaSB2w71ixJtyIHRlcmFwZXV0xa86ICR7bn0gem3Em27igKZgO30pOwogICAgICAgIGVsKCd0aGVyYXBpc3RzLW1lc3NhZ2UnKS50ZXh0Q29udGVudD1tb2RlPT09J25vdyc/YFByw6F2xJsgcHJhY3Vqw606IHZ5YnLDoW5vICR7Y291bnR9IHRlcmFwZXV0xa8gcG9kbGUgc2t1dGXEjW7DqWhvIGRuZcWhbsOtaG8gxI1hc3UuYDoKICAgICAgICAgIG1vZGU9PT0ndG9kYXknP2BEbmVzIHByYWN1asOtOiB2eWJyw6FubyAke2NvdW50fSB0ZXJhcGV1dMWvIHMgZG5lxaFuw61taSB1ZMOhbG9zdG1pLiBLYWxlbmTDocWZIHDFmWVzdW51dCBuYSBkbmXFoWVrLmA6CiAgICAgICAgICBtb2RlPT09J2FsbCc/YFZ5YnLDoW5pIHbFoWljaG5pIHBvdm9sZW7DrSB0ZXJhcGV1dGkgKCR7Y291bnR9KS5gOidWxaFpY2huaSB0ZXJhcGV1dGkganNvdSBza3J5dMOtLic7CiAgICAg",
      "IH1jYXRjaChlKXtlbCgndGhlcmFwaXN0cy1tZXNzYWdlJykudGV4dENvbnRlbnQ9YFbDvWLEm3Igc2UgbmVwb2RhxZlpbG8gZG9rb27EjWl0OiAke2UubWVzc2FnZX1gO30KICAgICAgZmluYWxseXtjbGVhclRpbWVvdXQodGltZW91dCk7bmF2aWdhdGluZz1mYWxzZTtyZW5kZXIoKTt9CiAgICB9CiAgICBmb3IoY29uc3QgbW9kZSBvZiBbJ25vdycsJ3RvZGF5JywnYWxsJywnbm9uZSddKWVsKCd0aGVyYXBpc3RzLScrbW9kZSkub25jbGljaz0oKT0+ewogICAgICBlbCgndGhlcmFwaXN0cy1wYW5lbCcpLmhpZGRlbj10cnVlOwogICAgICBlbCgndGhlcmFwaXN0cy10b2dnbGUnKS5zZXRBdHRyaWJ1dGUoJ2FyaWEtZXhwYW5kZWQnLCdmYWxzZScpOwogICAgICBlbCgndGhlcmFwaXN0cy10b2dnbGUnKS5mb2N1cygpOwogICAgICByZXR1cm4gY2hhbmdlVGhlcmFwaXN0cyhtb2RlKTsKICAgIH07CiAgICBlbCgnY2FuY2VsJykub25jbGljayA9ICgpID0+IHtjb250cm9sbGVyPy5hYm9ydCgpO3ByZXBhcmF0aW9uQ29udHJvbGxlcj8uYWJvcnQoKTt9OwogICAgLy8gRllaSU9OX05FQVJFU1RfRlJFRV9USUxFX1YxOiBpbmRlcGVuZGVudCBxdWljayBzZWFyY2gsIG5vIGNoYW5nZXMgdG8gbWFpbiBzZWFyY2ggc2V0dGluZ3MuCiAgICAoKCkgPT4gewogICAgICBjb25zdCByb3cgPSBlbCgndGlsZS1yb3cnKTsKICAgICAgaWYgKCFyb3cgfHwgIXJvdy5wYXJlbnRFbGVtZW50IHx8IHJvb3QuZ2V0RWxlbWVudEJ5SWQoJ3F1aWNrLW5lYXJlc3QtZnJlZScpKSBy",
      "ZXR1cm47CiAgICAgIGNvbnN0IHRpbGUgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KCdzZWN0aW9uJyk7IHRpbGUuaWQ9J3F1aWNrLW5lYXJlc3QtZnJlZSc7IHRpbGUuaGlkZGVuPXRydWU7CiAgICAgIHRpbGUuc3R5bGUuY3NzVGV4dD0nd2lkdGg6MjYwcHg7bWF4LXdpZHRoOmNhbGMoMTAwdncgLSAyNHB4KTtiYWNrZ3JvdW5kOiNmZmY7Y29sb3I6IzM0NDU0Yztib3JkZXI6MXB4IHNvbGlkICNlOGM1ZDE7Ym9yZGVyLXJhZGl1czoxMHB4O3BhZGRpbmc6MTBweDtib3gtc2hhZG93OjAgM3B4IDEycHggIzAwMDI7ZGlzcGxheTpncmlkO2dhcDo2cHg7JzsKICAgICAgY29uc3QgdGl0bGU9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnc3Ryb25nJyk7IHRpdGxlLnRleHRDb250ZW50PSdOZWpibGnFvsWhw60gdm9sbsO9IHRlcm3DrW4nOwogICAgICB0aXRsZS5zdHlsZS5jc3NUZXh0PSdmb250LXNpemU6MTNweDtmb250LXdlaWdodDo2MDA7JzsKICAgICAgY29uc3Qgc2VsZWN0PWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3NlbGVjdCcpOyBzZWxlY3Quc2V0QXR0cmlidXRlKCdhcmlhLWxhYmVsJywnVGVyYXBldXQgcHJvIG5lamJsacW+xaHDrSB2b2xuw70gdGVybcOtbicpOwogICAgICBzZWxlY3Quc3R5bGUuY3NzVGV4dD0nd2lkdGg6MTAwJTttYXJnaW46MDtwYWRkaW5nOjZweDtib3JkZXI6MXB4IHNvbGlkICNkZGQ7Ym9yZGVyLXJhZGl1czo2cHg7YmFja2dyb3VuZDp3aGl0ZTtjb2xvcjojMzQ0NTRjOyc7CiAgICAgIGNvbnN0IGJ1dHRvbj1kb2N1bWVu",
      "dC5jcmVhdGVFbGVtZW50KCdidXR0b24nKTsgYnV0dG9uLnR5cGU9J2J1dHRvbic7IGJ1dHRvbi50ZXh0Q29udGVudD0nTmFqw610IG5lamJsacW+xaHDrSB0ZXJtw61uJzsKICAgICAgYnV0dG9uLnN0eWxlLmNzc1RleHQ9J3dpZHRoOjEwMCU7bWFyZ2luOjA7cGFkZGluZzo4cHggNnB4O2JvcmRlcjowO2JvcmRlci1yYWRpdXM6N3B4O2JhY2tncm91bmQ6I2E1MjM1Mjtjb2xvcjp3aGl0ZTtmb250LXNpemU6MTNweDt3aGl0ZS1zcGFjZTpub3JtYWw7JzsKICAgICAgY29uc3Qgbm90ZT1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdzbWFsbCcpOyBub3RlLnNldEF0dHJpYnV0ZSgncm9sZScsJ3N0YXR1cycpOyBub3RlLnNldEF0dHJpYnV0ZSgnYXJpYS1saXZlJywncG9saXRlJyk7CiAgICAgIG5vdGUuc3R5bGUuY3NzVGV4dD0nY29sb3I6IzYwNmE3MDtmb250LXNpemU6MTFweDtsaW5lLWhlaWdodDoxLjM1Oyc7IG5vdGUudGV4dENvbnRlbnQ9J1NvdXZpc2zDvWNoIDMwIG1pbiDCtyBvZCBha3R1w6FsbsOtaG8gxI1hc3UnOwogICAgICBjb25zdCBjYW5jZWw9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnYnV0dG9uJyk7Y2FuY2VsLnR5cGU9J2J1dHRvbic7Y2FuY2VsLnRleHRDb250ZW50PSdacnXFoWl0IGhsZWTDoW7DrSc7Y2FuY2VsLmhpZGRlbj10cnVlOwogICAgICBjYW5jZWwuc3R5bGUuY3NzVGV4dD0ncGFkZGluZzo1cHg7Ym9yZGVyOjFweCBzb2xpZCAjZGRkO2JvcmRlci1yYWRpdXM6NnB4O2JhY2tncm91bmQ6d2hpdGU7Y29sb3I6IzM0NDU0Yzsn",
      "OwogICAgICB0aWxlLmFwcGVuZCh0aXRsZSxzZWxlY3QsYnV0dG9uLG5vdGUsY2FuY2VsKTsKICAgICAgaWYoZ2V0Q29tcHV0ZWRTdHlsZShyb3cucGFyZW50RWxlbWVudCkuZmxleERpcmVjdGlvbj09PSdjb2x1bW4tcmV2ZXJzZScpcm93LmJlZm9yZSh0aWxlKTtlbHNlIHJvdy5hZnRlcih0aWxlKTsKICAgICAgY29uc3Qga2V5PSdmeXppb24tcGx1cy1xdWljay1uZWFyZXN0LXRoZXJhcGlzdC12MSc7CiAgICAgIGxldCBjaG9zZW49JycsIHNpZ25hdHVyZT0nJywgZm91bmQ9bnVsbCwgZm91bmRBdD0wLCBmb3VuZENoYW5nZXM9bnVsbCwgZm91bmRPdmVydGltZT1udWxsLCBydW5uaW5nPWZhbHNlLCBhYm9ydD1udWxsOwogICAgICB0cnl7Y2hvc2VuPWxvY2FsU3RvcmFnZS5nZXRJdGVtKGtleSl8fCcnO31jYXRjaChfKXt9CiAgICAgIGNvbnN0IGRheUZtdD1uZXcgSW50bC5EYXRlVGltZUZvcm1hdCgnY3MtQ1onLHt0aW1lWm9uZTonRXVyb3BlL1ByYWd1ZScsd2Vla2RheTonc2hvcnQnLGRheTonbnVtZXJpYycsbW9udGg6J251bWVyaWMnLHllYXI6J251bWVyaWMnfSk7CiAgICAgIGNvbnN0IHRpbWVGbXQ9bmV3IEludGwuRGF0ZVRpbWVGb3JtYXQoJ2NzLUNaJyx7dGltZVpvbmU6J0V1cm9wZS9QcmFndWUnLGhvdXI6JzItZGlnaXQnLG1pbnV0ZTonMi1kaWdpdCd9KTsKICAgICAgY29uc3QgZm9ybWF0PXM9PmRheUZtdC5mb3JtYXQocy5zdGFydCkrJyDCtyAnK3RpbWVGbXQuZm9ybWF0KHMuc3RhcnQpKyfigJMnK3RpbWVGbXQuZm9ybWF0KHMuZW5k",
      "KTsKICAgICAgZnVuY3Rpb24gaW52YWxpZGF0ZShtZXNzYWdlKXtmb3VuZD1udWxsO2J1dHRvbi50ZXh0Q29udGVudD0nTmFqw610IG5lamJsacW+xaHDrSB0ZXJtw61uJztpZihtZXNzYWdlKW5vdGUudGV4dENvbnRlbnQ9bWVzc2FnZTt9CiAgICAgIGZ1bmN0aW9uIHN5bmMoKXsKICAgICAgICBjb25zdCB2aXNpYmxlPSFyb3cuaGlkZGVuJiYhZWwoJ3RvZ2dsZScpLmhpZGRlbiYmL15cL2NhbGVuZGFyKD86XC98JCkvLnRlc3QobG9jYXRpb24ucGF0aG5hbWUpOwogICAgICAgIHRpbGUuaGlkZGVuPSF2aXNpYmxlOyBpZighdmlzaWJsZSl7aWYocnVubmluZylhYm9ydD8uYWJvcnQoKTtyZXR1cm47fQogICAgICAgIGNvbnN0IGxpc3Q9KHN0YXRlLnJlc291cmNlc3x8W10pLmZpbHRlcihyPT5yLmlkJiYhcGVybWFuZW50bHlIaWRkZW4uaGFzKHIuaWQpKTsKICAgICAgICBjb25zdCBuZXh0PUpTT04uc3RyaW5naWZ5KGxpc3QubWFwKHI9PltyLmlkLHIudGl0bGVdKSk7CiAgICAgICAgaWYobmV4dCE9PXNpZ25hdHVyZSYmIXJ1bm5pbmcpewogICAgICAgICAgc2lnbmF0dXJlPW5leHQ7Y29uc3Qgb3B0aW9ucz1bbmV3IE9wdGlvbignVnliZXJ0ZSB0ZXJhcGV1dGHigKYnLCcnKSwuLi5saXN0Lm1hcChyPT5uZXcgT3B0aW9uKHIudGl0bGV8fCdUZXJhcGV1dCcsci5pZCkpXTsKICAgICAgICAgIHNlbGVjdC5yZXBsYWNlQ2hpbGRyZW4oLi4ub3B0aW9ucyk7c2VsZWN0LnZhbHVlPWxpc3Quc29tZShyPT5yLmlkPT09Y2hvc2VuKT9jaG9zZW46Jyc7CiAgICAg",
      "ICAgICBpZihmb3VuZCYmZm91bmQucmVzb3VyY2VJZCE9PXNlbGVjdC52YWx1ZSlpbnZhbGlkYXRlKCdWeWJlcnRlIHRlcmFwZXV0YS4nKTsKICAgICAgICB9CiAgICAgICAgaWYoZm91bmQmJiFydW5uaW5nJiYoZm91bmQuc3RhcnQ8PURhdGUubm93KCl8fERhdGUubm93KCktZm91bmRBdD49MTIwMDAwfHxmb3VuZENoYW5nZXMhPT1zdGF0ZS5jaGFuZ2VzfHxmb3VuZE92ZXJ0aW1lIT09cHJlZmVyZW5jZXMuaW5jbHVkZU92ZXJ0aW1lKSlpbnZhbGlkYXRlKCdEb3N0dXBub3N0IHNlIG1vaGxhIHptxJtuaXQuIFZ5aGxlZGVqdGUgem5vdnUuJyk7CiAgICAgICAgY29uc3QgcmVhZHk9ISFzdGF0ZS50cmFuc3BvcnQmJiEhc3RhdGUucmVzb3VyY2VzJiYhc3RhdGUucGVuZGluZy5zaXplOwogICAgICAgIHNlbGVjdC5kaXNhYmxlZD1ydW5uaW5nfHxzZWFyY2hpbmd8fG5hdmlnYXRpbmd8fCFsaXN0Lmxlbmd0aDsKICAgICAgICBidXR0b24uZGlzYWJsZWQ9cnVubmluZ3x8c2VhcmNoaW5nfHxuYXZpZ2F0aW5nfHwhcmVhZHl8fCFzZWxlY3QudmFsdWU7CiAgICAgICAgYnV0dG9uLnN0eWxlLm9wYWNpdHk9YnV0dG9uLmRpc2FibGVkPycwLjY1JzonMSc7CiAgICAgIH0KICAgICAgYXN5bmMgZnVuY3Rpb24gcnVuKG9wZW5JZlNhbWUpewogICAgICAgIGlmKHJ1bm5pbmd8fHNlYXJjaGluZ3x8bmF2aWdhdGluZ3x8IXNlbGVjdC52YWx1ZXx8IXN0YXRlLnRyYW5zcG9ydHx8c3RhdGUucGVuZGluZy5zaXplKXJldHVybjsKICAgICAgICBjb25zdCBwcmV2aW91cz1v",
      "cGVuSWZTYW1lP2ZvdW5kOm51bGwsaWQ9c2VsZWN0LnZhbHVlLGNoYW5nZXM9c3RhdGUuY2hhbmdlcyxpbmNsdWRlT3ZlcnRpbWU9cHJlZmVyZW5jZXMuaW5jbHVkZU92ZXJ0aW1lOwogICAgICAgIHJ1bm5pbmc9dHJ1ZTtuYXZpZ2F0aW5nPXRydWU7Zm91bmQ9bnVsbDthYm9ydD1uZXcgQWJvcnRDb250cm9sbGVyKCk7Y29uc3Qgc2lnbmFsPWFib3J0LnNpZ25hbDsKICAgICAgICBjb25zdCB0aW1lcj1zZXRUaW1lb3V0KCgpPT5hYm9ydD8uYWJvcnQoKSxNYXRoLm1heCgzMDAwMCxOdW1iZXIoVElNRU9VVFMuc2VhcmNoKXx8MzAwMDApKTsKICAgICAgICBjb25zdCBjaGVjaz0oKT0+e2lmKHNpZ25hbC5hYm9ydGVkfHxjaGFuZ2VzIT09c3RhdGUuY2hhbmdlc3x8IS9eXC9jYWxlbmRhcig/OlwvfCQpLy50ZXN0KGxvY2F0aW9uLnBhdGhuYW1lKXx8cGVybWFuZW50bHlIaWRkZW4uaGFzKGlkKSl0aHJvdyBFcnJvcignSGxlZMOhbsOtIHDFmWVydcWhZW5vLiBaa3VzdGUgem5vdnUuJyk7fTsKICAgICAgICBidXR0b24udGV4dENvbnRlbnQ9J092xJvFmXVqaSBkb3N0dXBub3N04oCmJztub3RlLnRleHRDb250ZW50PSdOYcSNw610w6FtIGFrdHXDoWxuw60gcm96dnJo4oCmJztjYW5jZWwuaGlkZGVuPWZhbHNlOwogICAgICAgIHRyeXsKICAgICAgICAgIHJlbmRlcigpO3N5bmMoKTsKICAgICAgICAgIGNvbnN0IGF1dGg9e2hlYWRlcnM6bmV3IEhlYWRlcnMoc3RhdGUudHJhbnNwb3J0LmhlYWRlcnMpLGNyZWRlbnRpYWxzOnN0YXRlLnRyYW5zcG9ydC5jcmVk",
      "ZW50aWFsc307CiAgICAgICAgICBjb25zdCByZXNvdXJjZXM9YXJyYXlPZihhd2FpdCByZWFkQXBpKCdodHRwczovL2FwaS5meXppb24uY3ovdjEvY2FsZW5kYXItdXNlcnMvcmVzb3VyY2VzLycsYXV0aCxzaWduYWwpKTtjaGVjaygpOwogICAgICAgICAgY29uc3QgbWF0Y2hlcz1yZXNvdXJjZXMuZmlsdGVyKHI9PnIuaWQ9PT1pZCk7CiAgICAgICAgICBpZihtYXRjaGVzLmxlbmd0aCE9PTEpdGhyb3cgRXJyb3IoJ1RlcmFwZXV0YSBuZWx6ZSBqZWRub3puYcSNbsSbIG92xJvFmWl0LicpOwogICAgICAgICAgY29uc3QgZGF0ZT1wYXJ0cyhEYXRlLm5vdygpKS5kYXRlLGNodW5rcz1yYW5nZUNodW5rcyhkYXRlLDE4MCk7bGV0IGNhbmRpZGF0ZT1udWxsOwogICAgICAgICAgZm9yKGxldCBpbmRleD0wO2luZGV4PGNodW5rcy5sZW5ndGg7aW5kZXgrKyl7CiAgICAgICAgICAgIGNoZWNrKCk7Y29uc3QgY2h1bms9Y2h1bmtzW2luZGV4XTsKICAgICAgICAgICAgbm90ZS50ZXh0Q29udGVudD0nS29udHJvbHVqaSAnK2RheUZtdC5mb3JtYXQoY2h1bmsuZnJvbSkrJyBhxb4gJytkYXlGbXQuZm9ybWF0KGNodW5rLnRvLTEpKyfigKYnOwogICAgICAgICAgICBjb25zdCB1cmw9bmV3IFVSTCgnaHR0cHM6Ly9hcGkuZnl6aW9uLmN6L3YxL2NhbGVuZGFyLXVzZXJzL2V2ZW50cy8nKTsKICAgICAgICAgICAgdXJsLnNlYXJjaFBhcmFtcy5zZXQoJ3N0YXJ0JyxuZXcgRGF0ZShjaHVuay5mcm9tKS50b0lTT1N0cmluZygpKTt1cmwuc2VhcmNoUGFyYW1zLnNldCgnZW5k",
      "JyxuZXcgRGF0ZShjaHVuay50bykudG9JU09TdHJpbmcoKSk7dXJsLnNlYXJjaFBhcmFtcy5hcHBlbmQoJ3VzZXJfaWRzJyxpZCk7CiAgICAgICAgICAgIGNvbnN0IGV2ZW50cz1hdmFpbGFiaWxpdHlPbmx5KGFycmF5T2YoYXdhaXQgcmVhZEFwaSh1cmwsYXV0aCxzaWduYWwpKSk7Y2hlY2soKTsKICAgICAgICAgICAgY29uc3QgcmVzdWx0PWZpbmRBbGxTbG90cyh7cmVzb3VyY2VzOm1hdGNoZXMsZXZlbnRzLGZyb206Y2h1bmsuZnJvbSx0bzpjaHVuay50byxkdXJhdGlvbjozMCxub3c6RGF0ZS5ub3coKSxsaW1pdDoxLHBhdGllbnRQcmVmZXJlbmNlczpudWxsLGluY2x1ZGVPdmVydGltZSxibG9ja2luZzpwcmVmZXJlbmNlc30pOwogICAgICAgICAgICBpZihyZXN1bHQuc2xvdHMubGVuZ3RoKXtjYW5kaWRhdGU9cmVzdWx0LnNsb3RzWzBdO2JyZWFrO30KICAgICAgICAgIH0KICAgICAgICAgIGNoZWNrKCk7CiAgICAgICAgICBpZighY2FuZGlkYXRlKXtpbnZhbGlkYXRlKCfFvcOhZG7DvSBvdsSbxZllbsO9IDMwbWludXRvdsO9IHRlcm3DrW4gdiBuw6FzbGVkdWrDrWPDrWNoIDE4MCBkbmVjaC4nKTtyZXR1cm47fQogICAgICAgICAgaWYoY2FuZGlkYXRlLnN0YXJ0PD1EYXRlLm5vdygpKXRocm93IEVycm9yKCdUZXJtw61uIHByw6F2xJsgemHEjWFsLiBWeWhsZWRlanRlIHpub3Z1LicpOwogICAgICAgICAgZm91bmQ9Y2FuZGlkYXRlO2ZvdW5kQXQ9RGF0ZS5ub3coKTtmb3VuZENoYW5nZXM9Y2hhbmdlcztmb3VuZE92ZXJ0aW1lPWluY2x1ZGVPdmVy",
      "dGltZTsKICAgICAgICAgIGJ1dHRvbi50ZXh0Q29udGVudD1mb3JtYXQoY2FuZGlkYXRlKTsKICAgICAgICAgIGlmKHByZXZpb3VzJiZwcmV2aW91cy5zdGFydD09PWNhbmRpZGF0ZS5zdGFydCYmcHJldmlvdXMucmVzb3VyY2VJZD09PWNhbmRpZGF0ZS5yZXNvdXJjZUlkKXsKICAgICAgICAgICAgY2FuY2VsLmhpZGRlbj10cnVlO25vdGUudGV4dENvbnRlbnQ9J090ZXbDrXLDoW0gdGVybcOtbiB2IGthbGVuZMOhxZlp4oCmJzsKICAgICAgICAgICAgbm90ZS50ZXh0Q29udGVudD1hd2FpdCBuYXZpZ2F0ZVRvU2xvdChjYW5kaWRhdGUsaWQpOwogICAgICAgICAgfWVsc2Ugbm90ZS50ZXh0Q29udGVudD1wcmV2aW91cz8nTmVqYmxpxb7FocOtIHRlcm3DrW4gc2Ugem3Em25pbC4gS2xpa251dMOtbSBvdGV2xZlldGUgbm92w70uJzonMzAgbWluIMK3IGtsaWtudXTDrW0gb3bEm8WZaXQgYSBvdGV2xZnDrXQgdiBrYWxlbmTDocWZaSc7CiAgICAgICAgfWNhdGNoKGUpe2ludmFsaWRhdGUoc2lnbmFsLmFib3J0ZWQ/J0hsZWTDoW7DrSB6cnXFoWVubyBuZWJvIHZ5cHLFoWVsIMSNYXMuJzonTmVsemUgb3bEm8WZaXQ6ICcrZS5tZXNzYWdlKTt9CiAgICAgICAgZmluYWxseXtjbGVhclRpbWVvdXQodGltZXIpO2Fib3J0PW51bGw7cnVubmluZz1mYWxzZTtuYXZpZ2F0aW5nPWZhbHNlO2NhbmNlbC5oaWRkZW49dHJ1ZTtyZW5kZXIoKTtzeW5jKCk7fQogICAgICB9CiAgICAgIHNlbGVjdC5vbmNoYW5nZT0oKT0+e2Nob3Nlbj1zZWxlY3QudmFsdWU7dHJ5e2xvY2Fs",
      "U3RvcmFnZS5zZXRJdGVtKGtleSxjaG9zZW4pO31jYXRjaChfKXt9aW52YWxpZGF0ZSgnU291dmlzbMO9Y2ggMzAgbWluIMK3IG9kIGFrdHXDoWxuw61obyDEjWFzdScpO3N5bmMoKTtpZihjaG9zZW4pdm9pZCBydW4oZmFsc2UpO307CiAgICAgIGJ1dHRvbi5vbmNsaWNrPSgpPT52b2lkIHJ1bighIWZvdW5kKTtjYW5jZWwub25jbGljaz0oKT0+YWJvcnQ/LmFib3J0KCk7CiAgICAgIHN5bmMoKTtzZXRJbnRlcnZhbChzeW5jLDUwMCk7CiAgICB9KSgpOwoKICAgIC8vIEZZWklPTl9FTUJFRERFRF9VUERBVEVSX1YxCiAgICAvLyBGWVpJT05fRU1CRURERURfVVBEQVRFUl9WMgogICAgLy8gRllaSU9OX0VNQkVEREVEX1VQREFURVJfVjIxCiAgICAvLyBGWVpJT05fRU1CRURERURfVVBEQVRFUl9WMjIKICAgICgoKT0+ewogICAgY29uc3QgZnpVcGRhdGVyU25hcHNob3QgPSAiIjsKZnVuY3Rpb24gdmFsaWRhdGVTb3VyY2Uoc291cmNlKSB7CiAgaWYodHlwZW9mIHNvdXJjZSE9PSdzdHJpbmcnfHxzb3VyY2UubGVuZ3RoPjQwMDAwMDApdGhyb3cgRXJyb3IoJ05lcGxhdG7DvSBuZWJvIHDFmcOtbGnFoSB2ZWxrw70gc291Ym9yLicpOwogIGNvbnN0IGhlYWRlcj0vXlxzKlwvXC9ccyo9PVVzZXJTY3JpcHQ9PVtcc1xTXSo/XlxzKlwvXC9ccyo9PVwvVXNlclNjcmlwdD09W15cclxuXSovbS5leGVjKHNvdXJjZSk7CiAgaWYoIWhlYWRlcnx8IS9eXHMqXC9cL1xzKkBuYW1lXHMrW15cclxuXSpGeXppb25cKy9pbS50ZXN0KGhlYWRlclswXSl8fCEvXlxzKlwvXC9c",
      "cypAbWF0Y2hccytodHRwczpcL1wvYXBwXC5meXppb25cLmN6XC8vaW0udGVzdChoZWFkZXJbMF0pKXRocm93IEVycm9yKCdWeWJlcnRlIHNrdXRlxI1uw70gRnl6aW9uKyAudXNlci5qcyBwcm8gYXBwLmZ5emlvbi5jei4nKTsKICByZXR1cm4ge2hlYWRlckVuZDpoZWFkZXIuaW5kZXgraGVhZGVyWzBdLmxlbmd0aCx2ZXJzaW9uOmhlYWRlclswXS5tYXRjaCgvXlxzKlwvXC9ccypAdmVyc2lvblxzKyhbXlxyXG5dKykvbSk/LlsxXT8udHJpbSgpfHwnbmV1dmVkZW5hJ307Cn0KZnVuY3Rpb24gc3ludGF4Q2hlY2soc291cmNlKSB7CiAgdHJ5IHsgbmV3IEZ1bmN0aW9uKHNvdXJjZSk7IHJldHVybiAnS29udHJvbGEgc3ludGF4ZSDDunNwxJvFoW7DoS4nOyB9CiAgY2F0Y2goZSkgeyBpZihlIGluc3RhbmNlb2YgRXZhbEVycm9yfHwvdW5zYWZlLWV2YWx8Y29udGVudCBzZWN1cml0eSBwb2xpY3kvaS50ZXN0KGUubWVzc2FnZSkpcmV0dXJuICdQcm9obMOtxb5lxI0gYmxva3VqZSBrb250cm9sdSBzeW50YXhlIChDU1ApOyB6a29udHJvbHVqdGUga8OzZCB2IFRhbXBlcm1vbmtleS4nOyB0aHJvdyBFcnJvcignQ2h5YmEgc3ludGF4ZTogJytlLm1lc3NhZ2UpOyB9Cn0KZnVuY3Rpb24gYXBwbHlQYWNrYWdlKHNvdXJjZSxwa2cpIHsKICBjb25zdCBtZXRhPXZhbGlkYXRlU291cmNlKHNvdXJjZSk7CiAgaWYoIXBrZ3x8cGtnLmZvcm1hdCE9PSdmeXppb24tcGx1cy1wYXRjaC12MSd8fHR5cGVvZiBwa2cudGl0bGUhPT0nc3RyaW5nJ3x8cGtnLnRpdGxlLmxlbmd0",
      "aD4xNTB8fCEvXkZZWklPTl9bQS1aMC05X117NSwxMDB9JC8udGVzdChwa2cubWFya2VyKXx8IUFycmF5LmlzQXJyYXkocGtnLmVkaXRzKXx8IXBrZy5lZGl0cy5sZW5ndGh8fHBrZy5lZGl0cy5sZW5ndGg+MzApdGhyb3cgRXJyb3IoJ05lcG9kcG9yb3ZhbsO9IGZvcm3DoXQgYWt0dWFsaXphxI1uw61obyBiYWzDrcSNa3UuJyk7CiAgaWYoc291cmNlLmluY2x1ZGVzKHBrZy5tYXJrZXIpKXRocm93IEVycm9yKCdUYXRvIGFrdHVhbGl6YWNlIGppxb4gYnlsYSBwb3XFvml0YS4nKTsKICBpZihwa2cudmVyc2lvbnMhPT11bmRlZmluZWQmJighQXJyYXkuaXNBcnJheShwa2cudmVyc2lvbnMpfHwhcGtnLnZlcnNpb25zLmluY2x1ZGVzKG1ldGEudmVyc2lvbikpKXRocm93IEVycm9yKCdCYWzDrcSNZWsgbmVuw60gdXLEjWVuIHBybyB2ZXJ6aSAnK21ldGEudmVyc2lvbisnLicpOwogIGlmKHBrZy5yZXF1aXJlcyE9PXVuZGVmaW5lZCYmKCFBcnJheS5pc0FycmF5KHBrZy5yZXF1aXJlcyl8fHBrZy5yZXF1aXJlcy5zb21lKGs9PnR5cGVvZiBrIT09J3N0cmluZyd8fCFrfHwhc291cmNlLmluY2x1ZGVzKGspKSkpdGhyb3cgRXJyb3IoJ0NoeWLDrSBwb8W+YWRvdmFuw6EgxI3DoXN0IHpkcm9qb3bDqWhvIGvDs2R1LicpOwogIGxldCByZXN1bHQ9c291cmNlOwogIGZvcihjb25zdCBlZGl0IG9mIHBrZy5lZGl0cyl7CiAgICBpZighZWRpdHx8dHlwZW9mIGVkaXQuZmluZCE9PSdzdHJpbmcnfHwhZWRpdC5maW5kfHx0eXBlb2YgZWRpdC5yZXBsYWNlIT09J3N0cmlu",
      "Zyd8fGVkaXQucmVwbGFjZS5sZW5ndGg+MTAwMDAwMHx8Lz09XC8/VXNlclNjcmlwdD09Ly50ZXN0KGVkaXQucmVwbGFjZSkpdGhyb3cgRXJyb3IoJ05lcGxhdG7DoSBvcGVyYWNlIHYgYmFsw63EjWt1LicpOwogICAgY29uc3QgaW5kZXg9cmVzdWx0LmluZGV4T2YoZWRpdC5maW5kKTsKICAgIGlmKGluZGV4PG1ldGEuaGVhZGVyRW5kfHxyZXN1bHQuaW5kZXhPZihlZGl0LmZpbmQsaW5kZXgrMSkhPT0tMSl0aHJvdyBFcnJvcignTcOtc3RvIMO6cHJhdnkgbmVuw60gamVkbm96bmHEjW7DqSBuZWJvIGplIHYgbWV0YWRhdGVjaC4gU2tyaXB0IG5lYnlsIHptxJtuxJtuLicpOwogICAgcmVzdWx0PXJlc3VsdC5zbGljZSgwLGluZGV4KStlZGl0LnJlcGxhY2UrcmVzdWx0LnNsaWNlKGluZGV4K2VkaXQuZmluZC5sZW5ndGgpOwogIH0KICBpZighcmVzdWx0LmluY2x1ZGVzKHBrZy5tYXJrZXIpKXRocm93IEVycm9yKCdCYWzDrcSNZWsgbmVvYnNhaHVqZSBzdsWvaiBpZGVudGlmaWvDoXRvci4nKTsKICB2YWxpZGF0ZVNvdXJjZShyZXN1bHQpO2NvbnN0IHN0YXR1cz1zeW50YXhDaGVjayhyZXN1bHQpO3JldHVybiB7cmVzdWx0LHN0YXR1cyx2ZXJzaW9uOm1ldGEudmVyc2lvbix0aXRsZTpwa2cudGl0bGV9Owp9CmZ1bmN0aW9uIGRvd25sb2FkU2NyaXB0KHJlc3VsdCxuYW1lKXsKICBjb25zdCB1cmw9VVJMLmNyZWF0ZU9iamVjdFVSTChuZXcgQmxvYihbcmVzdWx0XSx7dHlwZTondGV4dC9qYXZhc2NyaXB0O2NoYXJzZXQ9dXRmLTgnfSkpOwogIGNvbnN0IGE9",
      "ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnYScpO2EuaHJlZj11cmw7YS5kb3dubG9hZD1uYW1lO2RvY3VtZW50LmJvZHkuYXBwZW5kKGEpO2EuY2xpY2soKTthLnJlbW92ZSgpO3NldFRpbWVvdXQoKCk9PlVSTC5yZXZva2VPYmplY3RVUkwodXJsKSwzMDAwMCk7Cn0KCmNvbnN0IHNuYXBzaG90UGF0dGVybj0oKT0+L14oXHMqY29uc3QgZnpVcGRhdGVyU25hcHNob3QgPSApKD86IltBLVphLXowLTkrLz1dKiJ8XFtcbig/OlsgXHRdKiJbQS1aYS16MC05Ky89XSoiLD9cbikqWyBcdF0qXF1cLmpvaW5cKCcnXCkpKDtbIFx0XSopJC9nbTsKZnVuY3Rpb24gc3RyaXBTbmFwc2hvdChzb3VyY2UpewogIGNvbnN0IGhpdHM9Wy4uLnNvdXJjZS5tYXRjaEFsbChzbmFwc2hvdFBhdHRlcm4oKSldOwogIGlmKGhpdHMubGVuZ3RoIT09MSl0aHJvdyBFcnJvcignQ2h5YsOtIGplZG5vem5hxI1uw70gbG9rw6FsbsOtIG90aXNrIHNrcmlwdHUuJyk7CiAgcmV0dXJuIHNvdXJjZS5yZXBsYWNlKHNuYXBzaG90UGF0dGVybigpLChfbSxhLGIpPT5hKyciIicrYik7Cn0KZnVuY3Rpb24gZW5jb2RlU291cmNlKHNvdXJjZSl7CiAgY29uc3QgYnl0ZXM9bmV3IFRleHRFbmNvZGVyKCkuZW5jb2RlKHNvdXJjZSk7bGV0IGJpbmFyeT0nJzsKICBmb3IobGV0IGk9MDtpPGJ5dGVzLmxlbmd0aDtpKz0xNjM4NCliaW5hcnkrPVN0cmluZy5mcm9tQ2hhckNvZGUoLi4uYnl0ZXMuc3ViYXJyYXkoaSxpKzE2Mzg0KSk7CiAgcmV0dXJuIGJ0b2EoYmluYXJ5KTsKfQpmdW5jdGlvbiBkZWNvZGVT",
      "b3VyY2UoZW5jb2RlZCl7cmV0dXJuIG5ldyBUZXh0RGVjb2RlcigndXRmLTgnLHtmYXRhbDp0cnVlfSkuZGVjb2RlKFVpbnQ4QXJyYXkuZnJvbShhdG9iKGVuY29kZWQpLGM9PmMuY2hhckNvZGVBdCgwKSkpO30KZnVuY3Rpb24gc2VhbFNvdXJjZShzb3VyY2UpewogIGNvbnN0IGNsZWFuPXN0cmlwU25hcHNob3Qoc291cmNlKTt2YWxpZGF0ZVNvdXJjZShjbGVhbik7CiAgY29uc3QgZW5jb2RlZD1lbmNvZGVTb3VyY2UoY2xlYW4pOwogIGNvbnN0IGxpbmVzPWVuY29kZWQubWF0Y2goLy57MSwxMDI0fS9nKXx8W107CiAgcmV0dXJuIGNsZWFuLnJlcGxhY2Uoc25hcHNob3RQYXR0ZXJuKCksKF9tLGEsYik9PmErJ1tcbicrbGluZXMubWFwKHM9PicgICAgICAiJytzKyciLCcpLmpvaW4oJ1xuJykrJ1xuICAgIF0uam9pbihcJ1wnKScrYik7Cn0KZnVuY3Rpb24gbm9ybWFsaXplU25hcHNob3Qoc291cmNlKXsKICBjb25zdCBjbGVhbj1zdHJpcFNuYXBzaG90KHNvdXJjZSk7aWYoIWNsZWFuLmluY2x1ZGVzKCdGWVpJT05fRU1CRURERURfVVBEQVRFUl9WMicpKXRocm93IEVycm9yKCdDaHliw60gYWt0dWFsaXrDoXRvciAyLjAuJyk7CiAgdmFsaWRhdGVTb3VyY2UoY2xlYW4pO3JldHVybiBjbGVhbjsKfQoKCiAgICAgIGNvbnN0IHNldHRpbmdzPWVsKCdzZXR0aW5ncycpO2lmKCFzZXR0aW5nc3x8c2V0dGluZ3MucXVlcnlTZWxlY3RvcignI2Z5emlvbi1lbWJlZGRlZC11cGRhdGVyJykpcmV0dXJuOwogICAgICBjb25zdCBkZXRhaWxzPWRvY3VtZW50LmNyZWF0",
      "ZUVsZW1lbnQoJ2RldGFpbHMnKTtkZXRhaWxzLmlkPSdmeXppb24tZW1iZWRkZWQtdXBkYXRlcic7CiAgICAgIGNvbnN0IHN1bW1hcnk9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnc3VtbWFyeScpO3N1bW1hcnkudGV4dENvbnRlbnQ9J0FrdHVhbGl6YWNlIEZ5emlvbisgwrcgMi4yJzsKICAgICAgY29uc3QgaW50cm89ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgncCcpO2ludHJvLmNsYXNzTmFtZT0nbXV0ZWQnO2ludHJvLnRleHRDb250ZW50PSdWeWJlcnRlIHBvdXplIGTFr3bEm3J5aG9kbsO9IEpTT04gYmFsw63EjWVrLiBaZHJvaiBza3JpcHR1IGplIHNvdcSNw6FzdMOtIG5haW5zdGFsb3ZhbsOpIHZlcnplLiBOaWMgc2UgbmVvZGVzw61sw6EgbmEgaW50ZXJuZXQuJzsKICAgICAgY29uc3Qgc3RhdHVzPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3AnKTtzdGF0dXMuY2xhc3NOYW1lPSdtdXRlZCc7c3RhdHVzLnNldEF0dHJpYnV0ZSgncm9sZScsJ3N0YXR1cycpO3N0YXR1cy5zdHlsZS53aGl0ZVNwYWNlPSdwcmUtd3JhcCc7CiAgICAgIGNvbnN0IGxhYmVsPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2xhYmVsJyk7bGFiZWwudGV4dENvbnRlbnQ9J0FrdHVhbGl6YcSNbsOtIGJhbMOtxI1layAoLmpzb24pJzsKICAgICAgY29uc3QgcGFjaz1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdpbnB1dCcpO3BhY2sudHlwZT0nZmlsZSc7cGFjay5hY2NlcHQ9Jy5qc29uLGFwcGxpY2F0aW9uL2pzb24nO3BhY2suc2V0QXR0cmlidXRlKCdhcmlhLWxhYmVsJywnQWt0",
      "dWFsaXphxI1uw60gYmFsw63EjWVrJyk7bGFiZWwuYXBwZW5kKHBhY2spOwogICAgICBjb25zdCBidXR0b249ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnYnV0dG9uJyk7YnV0dG9uLnR5cGU9J2J1dHRvbic7YnV0dG9uLnRleHRDb250ZW50PSdWeXR2b8WZaXQgYWt0dWFsaXpvdmFuw70gc2tyaXB0JztidXR0b24uc3R5bGUuY3NzVGV4dD0nd2lkdGg6MTAwJTtiYWNrZ3JvdW5kOiNhNTIzNTI7Y29sb3I6d2hpdGU7Ym9yZGVyOjA7Ym9yZGVyLXJhZGl1czo3cHg7cGFkZGluZzoxMHB4O21hcmdpbjo2cHggMDsnOwogICAgICBjb25zdCBiYWNrdXA9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnYnV0dG9uJyk7YmFja3VwLnR5cGU9J2J1dHRvbic7YmFja3VwLnRleHRDb250ZW50PSdTdMOhaG5vdXQgesOhbG9odSBzb3XEjWFzbsOpIHZlcnplJzsKICAgICAgY29uc3QgYWR2YW5jZWQ9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnZGV0YWlscycpO2NvbnN0IGFkdlRpdGxlPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3N1bW1hcnknKTthZHZUaXRsZS50ZXh0Q29udGVudD0nUG9rcm/EjWlsw6k6IHBvdcW+w610IGppbsO9IGFrdHXDoWxuw60gc2tyaXB0JzsKICAgICAgY29uc3QgbWFudWFsPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2lucHV0Jyk7bWFudWFsLnR5cGU9J2ZpbGUnO21hbnVhbC5hY2NlcHQ9Jy5qcywudHh0JzttYW51YWwuc2V0QXR0cmlidXRlKCdhcmlhLWxhYmVsJywnVm9saXRlbG7DvSBha3R1w6FsbsOtIHNrcmlwdCcpO2FkdmFuY2VkLmFwcGVu",
      "ZChhZHZUaXRsZSxtYW51YWwpOwogICAgICBjb25zdCBoaW50PWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3AnKTtoaW50LmNsYXNzTmFtZT0nbXV0ZWQnO2hpbnQudGV4dENvbnRlbnQ9J1BvIHZ5dHZvxZllbsOtIG5haHJhxI90ZSBzb3XEjWFzbsO9IHNrcmlwdCB2IFRhbXBlcm1vbmtleSBhIG9ibm92dGUgRnl6aW9uLiBQb2t1ZCBqc3RlIHpkcm9qIHJ1xI1uxJsgbcSbbmlsaSBtaW1vIGFrdHVhbGl6w6F0b3IsIHBvdcW+aWp0ZSBQb2tyb8SNaWzDqSBhIHZ5YmVydGUgc2t1dGXEjW7DvSBha3R1w6FsbsOtIHNvdWJvciwgamluYWsgYnkgc2Ugem3Em255IHp0cmF0aWx5LiBJbnN0YWxhY2kgcG90dnJ6dWpldGUgcnXEjW7Emy4nOwogICAgICBsZXQgbG9jYWw9bnVsbCxidXN5PWZhbHNlOwogICAgICB0cnl7bG9jYWw9bm9ybWFsaXplU25hcHNob3QoZGVjb2RlU291cmNlKGZ6VXBkYXRlclNuYXBzaG90KSk7c3RhdHVzLnRleHRDb250ZW50PSdaZHJvaiBwxZlpcHJhdmVuIMK3ICcrdmFsaWRhdGVTb3VyY2UobG9jYWwpLnZlcnNpb24rJyDCtyB2eWJlcnRlIEpTT04uJzt9Y2F0Y2goZSl7c3RhdHVzLnRleHRDb250ZW50PSdaZHJvaiBuZWx6ZSBuYcSNw61zdDogJytlLm1lc3NhZ2UrJyBQb3XFvmlqdGUgUG9rcm/EjWlsw6kuJzt9CiAgICAgIGNvbnN0IHN5bmM9KCk9PntidXR0b24uZGlzYWJsZWQ9YnVzeXx8IXBhY2suZmlsZXMubGVuZ3RofHwoIWxvY2FsJiYhbWFudWFsLmZpbGVzLmxlbmd0aCk7YmFja3VwLmRpc2FibGVkPWJ1c3l8fCFsb2NhbDt9",
      "OwogICAgICBwYWNrLm9uY2hhbmdlPW1hbnVhbC5vbmNoYW5nZT1zeW5jOwogICAgICBiYWNrdXAub25jbGljaz0oKT0+e3RyeXtkb3dubG9hZFNjcmlwdChzZWFsU291cmNlKGxvY2FsKSwnZnl6aW9uLXBsdXMtYmFja3VwLnVzZXIuanMnKTt9Y2F0Y2goZSl7c3RhdHVzLnRleHRDb250ZW50PWUubWVzc2FnZTt9fTsKICAgICAgYnV0dG9uLm9uY2xpY2s9YXN5bmMoKT0+e2lmKGJ1dHRvbi5kaXNhYmxlZClyZXR1cm47YnVzeT10cnVlO3N5bmMoKTt0cnl7CiAgICAgICAgY29uc3QgZj1wYWNrLmZpbGVzWzBdO2lmKGYuc2l6ZT4yMDAwMDAwKXRocm93IEVycm9yKCdCYWzDrcSNZWsgamUgcMWZw61sacWhIHZlbGvDvS4nKTsKICAgICAgICBsZXQgc291cmNlPWxvY2FsOwogICAgICAgIGlmKG1hbnVhbC5maWxlcy5sZW5ndGgpe2NvbnN0IGZpbGU9bWFudWFsLmZpbGVzWzBdO2lmKGZpbGUuc2l6ZT4xMDAwMDAwMCl0aHJvdyBFcnJvcignU291Ym9yIGplIHDFmcOtbGnFoSB2ZWxrw70uJyk7c291cmNlPW5vcm1hbGl6ZVNuYXBzaG90KChhd2FpdCBmaWxlLnRleHQoKSkucmVwbGFjZSgvXHJcbi9nLCdcbicpKTt9CiAgICAgICAgY29uc3QgcGtnPUpTT04ucGFyc2UoYXdhaXQgZi50ZXh0KCkpOwogICAgICAgIGlmKCFjb25maXJtKCdQb3XFvsOtdCBha3R1YWxpemFjaSDigJ4nK1N0cmluZyhwa2c/LnRpdGxlfHwnYmV6IG7DoXp2dScpKyfigJw/IFBvdcW+w612ZWp0ZSBwb3V6ZSBiYWzDrcSNa3ksIGt0ZXLDvW0gZMWvdsSbxZl1amV0ZS4nKSlyZXR1cm47",
      "CiAgICAgICAgY29uc3Qgb3V0PWFwcGx5UGFja2FnZShzb3VyY2UscGtnKTtjb25zdCBzZWFsZWQ9c2VhbFNvdXJjZShvdXQucmVzdWx0KTtzeW50YXhDaGVjayhzZWFsZWQpOwogICAgICAgIGRvd25sb2FkU2NyaXB0KHNlYWxlZCwnZnl6aW9uLXBsdXMtJytvdXQudmVyc2lvbisnLXVwZGF0ZWQudXNlci5qcycpOwogICAgICAgIHN0YXR1cy50ZXh0Q29udGVudD0nVnl0dm/FmWVubzogJytvdXQudGl0bGUrJ1xuJytvdXQuc3RhdHVzKydcbk5haW5zdGFsdWp0ZSB2IFRhbXBlcm1vbmtleS4gQWt0aXZuw60gemRyb2ogc2UgemF0w61tIG5lem3Em25pbC4nOwogICAgICB9Y2F0Y2goZSl7c3RhdHVzLnRleHRDb250ZW50PSdBa3R1YWxpemFjZSB6YXN0YXZlbmE6ICcrZS5tZXNzYWdlO31maW5hbGx5e2J1c3k9ZmFsc2U7c3luYygpO319OwogICAgICBkZXRhaWxzLmFwcGVuZChzdW1tYXJ5LGludHJvLGxhYmVsLGJ1dHRvbixzdGF0dXMsYmFja3VwLGFkdmFuY2VkLGhpbnQpO3NldHRpbmdzLmFwcGVuZChkZXRhaWxzKTtzeW5jKCk7CiAgICAgIC8vIEZZWklPTl9EUklWRV9VUERBVEVTX1YxOiByZWFkLW9ubHkgYWNjZXNzIHRvIHRoZSBzZWxlY3RlZCBzeW5jIGZvbGRlci4KICAgICAgY29uc3QgZHJpdmVCb3g9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnZGV0YWlscycpOwogICAgICBjb25zdCBkcml2ZUhlYWRpbmc9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnc3VtbWFyeScpO2RyaXZlSGVhZGluZy50ZXh0Q29udGVudD0nR29vZ2xlIERyaXZlIMK3IGFr",
      "dHVhbGl6YWNlJzsKICAgICAgY29uc3QgZHJpdmVJbmZvPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3AnKTtkcml2ZUluZm8uY2xhc3NOYW1lPSdtdXRlZCc7ZHJpdmVJbmZvLnRleHRDb250ZW50PSdHb29nbGUgRHJpdmUgcHJvIHBvxI3DrXRhxI1lOiB2eWJlcnRlIHBvdXplIHNsb8W+a3UgRnl6aW9uKyBha3R1YWxpemFjZS4gU291Ym9yeSBzZSBuYcSNw610YWrDrSBsb2vDoWxuxJssIG5pYyBzZSBuZW9kZXPDrWzDoS4gTmVwb3XFvsOtdmVqdGUgc2xvxb5rdSBzIMO6ZGFqaSBwYWNpZW50xa8uJzsKICAgICAgY29uc3QgZHJpdmVTdGF0dXM9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgncCcpO2RyaXZlU3RhdHVzLmNsYXNzTmFtZT0nbXV0ZWQnO2RyaXZlU3RhdHVzLnNldEF0dHJpYnV0ZSgncm9sZScsJ3N0YXR1cycpO2RyaXZlU3RhdHVzLnN0eWxlLndoaXRlU3BhY2U9J3ByZS13cmFwJzsKICAgICAgY29uc3QgZHJpdmVCdXR0b249dGV4dD0+e2NvbnN0IGI9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnYnV0dG9uJyk7Yi50eXBlPSdidXR0b24nO2IudGV4dENvbnRlbnQ9dGV4dDtiLnN0eWxlLm1hcmdpbj0nNHB4IDAnO3JldHVybiBiO307CiAgICAgIGNvbnN0IGNvbm5lY3REcml2ZT1kcml2ZUJ1dHRvbignUMWZaXBvaml0IHNsb8W+a3UgR29vZ2xlIERyaXZlJyk7CiAgICAgIGNvbnN0IHJlZnJlc2hEcml2ZT1kcml2ZUJ1dHRvbignWmtvbnRyb2xvdmF0IGFrdHVhbGl6YWNlJyk7CiAgICAgIGNvbnN0IGRpc2Nvbm5lY3REcml2ZT1kcml2ZUJ1dHRv",
      "bignT2Rwb2ppdCBzbG/Fvmt1Jyk7CiAgICAgIGNvbnN0IGRyaXZlU2VsZWN0PWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3NlbGVjdCcpO2RyaXZlU2VsZWN0LnNldEF0dHJpYnV0ZSgnYXJpYS1sYWJlbCcsJ0Rvc3R1cG7DoSBha3R1YWxpemFjZScpO2RyaXZlU2VsZWN0LmhpZGRlbj10cnVlOwogICAgICBjb25zdCBhcHBseURyaXZlPWRyaXZlQnV0dG9uKCdQxZlpcHJhdml0IHZ5YnJhbm91IGFrdHVhbGl6YWNpJyk7YXBwbHlEcml2ZS5oaWRkZW49dHJ1ZTsKICAgICAgY29uc3QgY29weURyaXZlPWRyaXZlQnV0dG9uKCdLb3DDrXJvdmF0IGFrdHVhbGl6b3ZhbsO9IHNrcmlwdCcpO2NvcHlEcml2ZS5oaWRkZW49dHJ1ZTsKICAgICAgY29uc3Qgc2F2ZURyaXZlPWRyaXZlQnV0dG9uKCdVbG/Fvml0IGFrdHVhbGl6b3ZhbsO9IHNrcmlwdCcpO3NhdmVEcml2ZS5oaWRkZW49dHJ1ZTsKICAgICAgY29uc3Qgb3V0cHV0RHJpdmU9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgndGV4dGFyZWEnKTtvdXRwdXREcml2ZS5yZWFkT25seT10cnVlO291dHB1dERyaXZlLmhpZGRlbj10cnVlO291dHB1dERyaXZlLnJvd3M9NTtvdXRwdXREcml2ZS5zZXRBdHRyaWJ1dGUoJ2FyaWEtbGFiZWwnLCdBa3R1YWxpem92YW7DvSBrw7NkIHBybyBydcSNbsOtIGtvcMOtcm92w6Fuw60nKTsKICAgICAgY29uc3QgbGlua0RyaXZlPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2EnKTtsaW5rRHJpdmUuaHJlZj0naHR0cHM6Ly9kcml2ZS5nb29nbGUuY29tL2RyaXZlL2ZvbGRlcnMvMXZx",
      "Q0RpNUNxeW5Wcm1ONnFPcTVreUhFNlotbDlyR1pYJztsaW5rRHJpdmUudGFyZ2V0PSdfYmxhbmsnO2xpbmtEcml2ZS5yZWw9J25vb3BlbmVyIG5vcmVmZXJyZXInO2xpbmtEcml2ZS50ZXh0Q29udGVudD0nT3RldsWZw610IHNsb8W+a3UgbmEgR29vZ2xlIERyaXZlJzsKICAgICAgZHJpdmVCb3guYXBwZW5kKGRyaXZlSGVhZGluZyxkcml2ZUluZm8sbGlua0RyaXZlLGNvbm5lY3REcml2ZSxyZWZyZXNoRHJpdmUsZGlzY29ubmVjdERyaXZlLGRyaXZlU3RhdHVzLGRyaXZlU2VsZWN0LGFwcGx5RHJpdmUsY29weURyaXZlLHNhdmVEcml2ZSxvdXRwdXREcml2ZSk7CiAgICAgIGRldGFpbHMuaW5zZXJ0QmVmb3JlKGRyaXZlQm94LGxhYmVsKTsKICAgICAgbGV0IGRyaXZlSGFuZGxlPW51bGwsZHJpdmVCdXN5PWZhbHNlLGRyaXZlQ2FuZGlkYXRlcz1bXSxkcml2ZU91dHB1dD0nJzsKICAgICAgY29uc3QgZHJpdmVTdXBwb3J0ZWQ9dHlwZW9mIHdpbmRvdy5zaG93RGlyZWN0b3J5UGlja2VyPT09J2Z1bmN0aW9uJyYmdHlwZW9mIGluZGV4ZWREQiE9PSd1bmRlZmluZWQnOwogICAgICBmdW5jdGlvbiBkcml2ZURiKGFjdGlvbix2YWx1ZSl7cmV0dXJuIG5ldyBQcm9taXNlKChyZXNvbHZlLHJlamVjdCk9PnsKICAgICAgICBjb25zdCByZXE9aW5kZXhlZERCLm9wZW4oJ2Z5emlvbi1wbHVzLXVwZGF0ZXItZHJpdmUtdjEnLDEpOwogICAgICAgIHJlcS5vbnVwZ3JhZGVuZWVkZWQ9KCk9PnJlcS5yZXN1bHQuY3JlYXRlT2JqZWN0U3RvcmUoJ2ZvbGRlcnMnKTsKICAg",
      "ICAgICByZXEub25lcnJvcj0oKT0+cmVqZWN0KHJlcS5lcnJvcik7cmVxLm9uYmxvY2tlZD0oKT0+cmVqZWN0KEVycm9yKCfDmmxvxb5pxaF0xJsgcHJvaGzDrcW+ZcSNZSBqZSBibG9rb3bDoW5vLicpKTsKICAgICAgICByZXEub25zdWNjZXNzPSgpPT57Y29uc3QgZGI9cmVxLnJlc3VsdDtsZXQgdHgscjsKICAgICAgICAgIHRyeXt0eD1kYi50cmFuc2FjdGlvbignZm9sZGVycycsYWN0aW9uPT09J2dldCc/J3JlYWRvbmx5JzoncmVhZHdyaXRlJyk7Y29uc3Qgc3RvcmU9dHgub2JqZWN0U3RvcmUoJ2ZvbGRlcnMnKTtyPWFjdGlvbj09PSdnZXQnP3N0b3JlLmdldCgndXBkYXRlcycpOmFjdGlvbj09PSdwdXQnP3N0b3JlLnB1dCh2YWx1ZSwndXBkYXRlcycpOnN0b3JlLmRlbGV0ZSgndXBkYXRlcycpO30KICAgICAgICAgIGNhdGNoKGUpe2RiLmNsb3NlKCk7cmVqZWN0KGUpO3JldHVybjt9CiAgICAgICAgICB0eC5vbmNvbXBsZXRlPSgpPT57ZGIuY2xvc2UoKTtyZXNvbHZlKHIucmVzdWx0KTt9O3R4Lm9uYWJvcnQ9dHgub25lcnJvcj0oKT0+e2RiLmNsb3NlKCk7cmVqZWN0KHR4LmVycm9yfHxFcnJvcignw5psb8W+acWhdMSbIG5lbsOtIGRvc3R1cG7DqS4nKSk7fTsKICAgICAgICB9OwogICAgICB9KTt9CiAgICAgIGZ1bmN0aW9uIGRyaXZlUmVzZXQoKXtkcml2ZUNhbmRpZGF0ZXM9W107ZHJpdmVTZWxlY3QucmVwbGFjZUNoaWxkcmVuKCk7ZHJpdmVTZWxlY3QuaGlkZGVuPXRydWU7YXBwbHlEcml2ZS5oaWRkZW49dHJ1ZTtkcml2ZU91dHB1dD0nJztv",
      "dXRwdXREcml2ZS52YWx1ZT0nJztvdXRwdXREcml2ZS5oaWRkZW49dHJ1ZTtjb3B5RHJpdmUuaGlkZGVuPXRydWU7c2F2ZURyaXZlLmhpZGRlbj10cnVlO30KICAgICAgZnVuY3Rpb24gZHJpdmVTeW5jKCl7Y29ubmVjdERyaXZlLmRpc2FibGVkPSFkcml2ZVN1cHBvcnRlZHx8ZHJpdmVCdXN5O3JlZnJlc2hEcml2ZS5kaXNhYmxlZD0hZHJpdmVIYW5kbGV8fGRyaXZlQnVzeXx8IWxvY2FsO2Rpc2Nvbm5lY3REcml2ZS5kaXNhYmxlZD0hZHJpdmVIYW5kbGV8fGRyaXZlQnVzeTthcHBseURyaXZlLmRpc2FibGVkPWRyaXZlQnVzeXx8IWRyaXZlQ2FuZGlkYXRlcy5sZW5ndGg7ZHJpdmVTZWxlY3QuZGlzYWJsZWQ9ZHJpdmVCdXN5O2NvcHlEcml2ZS5kaXNhYmxlZD1kcml2ZUJ1c3l8fCFkcml2ZU91dHB1dDtzYXZlRHJpdmUuZGlzYWJsZWQ9ZHJpdmVCdXN5fHwhZHJpdmVPdXRwdXQ7fQogICAgICBhc3luYyBmdW5jdGlvbiBzY2FuRHJpdmUoKXsKICAgICAgICBpZighZHJpdmVIYW5kbGV8fCFsb2NhbCl0aHJvdyBFcnJvcignQ2h5YsOtIHNsb8W+a2EgbmVibyB6ZHJvam92w70ga8OzZC4nKTsKICAgICAgICBpZihhd2FpdCBkcml2ZUhhbmRsZS5xdWVyeVBlcm1pc3Npb24oe21vZGU6J3JlYWQnfSkhPT0nZ3JhbnRlZCcpdGhyb3cgRXJyb3IoJ1Bvdm9sdGUgxI10ZW7DrSBzbG/Fvmt5IHRsYcSNw610a2VtIFprb250cm9sb3ZhdCBha3R1YWxpemFjZS4nKTsKICAgICAgICBkcml2ZVJlc2V0KCk7bGV0IHNjYW5uZWQ9MCx1c2VkPTAsb3RoZXI9MDtjb25zdCBj",
      "YW5kaWRhdGVzPVtdOwogICAgICAgIGZvciBhd2FpdChjb25zdCBlbnRyeSBvZiBkcml2ZUhhbmRsZS52YWx1ZXMoKSl7CiAgICAgICAgICBpZigrK3NjYW5uZWQ+MjAwKXRocm93IEVycm9yKCdTbG/FvmthIG9ic2FodWplIHDFmcOtbGnFoSBtbm9obyBwb2xvxb5lay4gVnliZXJ0ZSBzYW1vc3RhdG5vdSBzbG/Fvmt1IGFrdHVhbGl6YWPDrS4nKTsKICAgICAgICAgIGlmKGVudHJ5LmtpbmQhPT0nZmlsZSd8fCEvXmZ5emlvbi1wbHVzLVthLXowLTkuXy1dK1wuanNvbiQvaS50ZXN0KGVudHJ5Lm5hbWUpKWNvbnRpbnVlOwogICAgICAgICAgdHJ5ewogICAgICAgICAgICBjb25zdCBmPWF3YWl0IGVudHJ5LmdldEZpbGUoKTtpZihmLnNpemU+MjAwMDAwMCl0aHJvdyBFcnJvcignUMWZw61sacWhIHZlbGvDvSBiYWzDrcSNZWsuJyk7CiAgICAgICAgICAgIGNvbnN0IHBrZz1KU09OLnBhcnNlKGF3YWl0IGYudGV4dCgpKTsKICAgICAgICAgICAgaWYocGtnLmZvcm1hdCE9PSdmeXppb24tcGx1cy1wYXRjaC12MSd8fCEvXkZZWklPTl9bQS1aMC05X117NSwxMDB9JC8udGVzdChwa2cubWFya2VyKSl0aHJvdyBFcnJvcignTmVwbGF0bsO9IGJhbMOtxI1lay4nKTsKICAgICAgICAgICAgaWYobG9jYWwuaW5jbHVkZXMocGtnLm1hcmtlcikpe3VzZWQrKztjb250aW51ZTt9CiAgICAgICAgICAgIGFwcGx5UGFja2FnZShsb2NhbCxwa2cpOyAvLyB2YWxpZGF0ZSBhZ2FpbnN0IHRoZSBjdXJyZW50IHNuYXBzaG90OyBuZXZlciBleGVjdXRlLgogICAgICAgICAgICBj",
      "YW5kaWRhdGVzLnB1c2goe25hbWU6Zi5uYW1lLHBrZyxtb2RpZmllZDpmLmxhc3RNb2RpZmllZH0pOwogICAgICAgICAgfWNhdGNoKF8pe290aGVyKys7fQogICAgICAgIH0KICAgICAgICBjYW5kaWRhdGVzLnNvcnQoKGEsYik9PmEubW9kaWZpZWQtYi5tb2RpZmllZHx8YS5uYW1lLmxvY2FsZUNvbXBhcmUoYi5uYW1lLCdjcycpKTtkcml2ZUNhbmRpZGF0ZXM9Y2FuZGlkYXRlczsKICAgICAgICBmb3IoY29uc3QgW2luZGV4LGNdIG9mIGNhbmRpZGF0ZXMuZW50cmllcygpKXtjb25zdCBvPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ29wdGlvbicpO28udmFsdWU9U3RyaW5nKGluZGV4KTtvLnRleHRDb250ZW50PWMucGtnLnRpdGxlO2RyaXZlU2VsZWN0LmFwcGVuZChvKTt9CiAgICAgICAgZHJpdmVTZWxlY3QuaGlkZGVuPWFwcGx5RHJpdmUuaGlkZGVuPSFjYW5kaWRhdGVzLmxlbmd0aDsKICAgICAgICBkcml2ZVN0YXR1cy50ZXh0Q29udGVudD0nU2xvxb5rYTogJytkcml2ZUhhbmRsZS5uYW1lKydcbicrKGNhbmRpZGF0ZXMubGVuZ3RoPydQb3XFvml0ZWxuw71jaCBha3R1YWxpemFjw606ICcrY2FuZGlkYXRlcy5sZW5ndGg6J8W9w6FkbsOhIHBvdcW+aXRlbG7DoSBha3R1YWxpemFjZS4nKSsnIMK3IEppxb4gaW5zdGFsb3bDoW5vOiAnK3VzZWQrJyDCtyBOZWtvbXBhdGliaWxuw60vbmVwbGF0bsOpOiAnK290aGVyKycuJzsKICAgICAgfQogICAgICBjb25uZWN0RHJpdmUub25jbGljaz1hc3luYygpPT57aWYoZHJpdmVCdXN5KXJldHVybjtkcml2ZUJ1",
      "c3k9dHJ1ZTtkcml2ZVN5bmMoKTt0cnl7CiAgICAgICAgY29uc3QgaD1hd2FpdCB3aW5kb3cuc2hvd0RpcmVjdG9yeVBpY2tlcih7aWQ6J2Z5emlvbi11cGRhdGVzJyxtb2RlOidyZWFkJ30pOwogICAgICAgIGlmKGgubmFtZSE9PSdGeXppb24rIGFrdHVhbGl6YWNlJyl0aHJvdyBFcnJvcignVnliZXJ0ZSBwxZllc27EmyBzbG/Fvmt1IEZ5emlvbisgYWt0dWFsaXphY2UsIG5pa29saXYgY2Vsw70gZGlzay4nKTsKICAgICAgICBkcml2ZUhhbmRsZT1oO2F3YWl0IGRyaXZlRGIoJ3B1dCcsaCk7YXdhaXQgc2NhbkRyaXZlKCk7CiAgICAgIH1jYXRjaChlKXtpZihlLm5hbWUhPT0nQWJvcnRFcnJvcicpZHJpdmVTdGF0dXMudGV4dENvbnRlbnQ9J1DFmWlwb2plbsOtOiAnK2UubWVzc2FnZTt9ZmluYWxseXtkcml2ZUJ1c3k9ZmFsc2U7ZHJpdmVTeW5jKCk7fX07CiAgICAgIHJlZnJlc2hEcml2ZS5vbmNsaWNrPWFzeW5jKCk9PntpZihkcml2ZUJ1c3l8fCFkcml2ZUhhbmRsZSlyZXR1cm47ZHJpdmVCdXN5PXRydWU7ZHJpdmVTeW5jKCk7dHJ5ewogICAgICAgIC8vIFJlcXVlc3QgZGlyZWN0bHkgZnJvbSB0aGUgdXNlciBnZXN0dXJlLCBiZWZvcmUgYW55IGFzeW5jaHJvbm91cyBzdG9yYWdlIGFjY2Vzcy4KICAgICAgICBpZihhd2FpdCBkcml2ZUhhbmRsZS5yZXF1ZXN0UGVybWlzc2lvbih7bW9kZToncmVhZCd9KSE9PSdncmFudGVkJyl0aHJvdyBFcnJvcignxIx0ZW7DrSBzbG/Fvmt5IG5lYnlsbyBwb3ZvbGVuby4nKTsKICAgICAgICBhd2FpdCBzY2FuRHJp",
      "dmUoKTsKICAgICAgfWNhdGNoKGUpe2RyaXZlUmVzZXQoKTtkcml2ZVN0YXR1cy50ZXh0Q29udGVudD0nS29udHJvbGEgemFzdGF2ZW5hOiAnK2UubWVzc2FnZTt9ZmluYWxseXtkcml2ZUJ1c3k9ZmFsc2U7ZHJpdmVTeW5jKCk7fX07CiAgICAgIGRpc2Nvbm5lY3REcml2ZS5vbmNsaWNrPWFzeW5jKCk9PntpZihkcml2ZUJ1c3kpcmV0dXJuO2RyaXZlQnVzeT10cnVlO2RyaXZlU3luYygpO3RyeXthd2FpdCBkcml2ZURiKCdkZWxldGUnKTtkcml2ZUhhbmRsZT1udWxsO2RyaXZlUmVzZXQoKTtkcml2ZVN0YXR1cy50ZXh0Q29udGVudD0nU2xvxb5rYSBvZHBvamVuYS4gUHJvIMO6cGxuw6kgb2RlYnLDoW7DrSBvcHLDoXZuxJtuw60gcG91xb5panRlIG5hc3RhdmVuw60gd2VidSB2IHByb2hsw63FvmXEjWkuJzt9Y2F0Y2goZSl7ZHJpdmVTdGF0dXMudGV4dENvbnRlbnQ9ZS5tZXNzYWdlO31maW5hbGx5e2RyaXZlQnVzeT1mYWxzZTtkcml2ZVN5bmMoKTt9fTsKICAgICAgYXBwbHlEcml2ZS5vbmNsaWNrPSgpPT57aWYoZHJpdmVCdXN5fHwhbG9jYWwpcmV0dXJuO2NvbnN0IGM9ZHJpdmVDYW5kaWRhdGVzW051bWJlcihkcml2ZVNlbGVjdC52YWx1ZSldO2lmKCFjKXJldHVybjsKICAgICAgICB0cnl7aWYoIWNvbmZpcm0oJ1BvdcW+w610IGTFr3bEm3J5aG9kbm91IGFrdHVhbGl6YWNpIOKAnicrYy5wa2cudGl0bGUrJ+KAnCB6ZSBzbG/Fvmt5IEdvb2dsZSBEcml2ZT8nKSlyZXR1cm47CiAgICAgICAgICBjb25zdCBvdXQ9YXBwbHlQYWNrYWdlKGxvY2FsLGMu",
      "cGtnKTtjb25zdCBzZWFsZWQ9c2VhbFNvdXJjZShvdXQucmVzdWx0KTtzeW50YXhDaGVjayhzZWFsZWQpO2RyaXZlT3V0cHV0PXNlYWxlZDsKICAgICAgICAgIGNvcHlEcml2ZS5oaWRkZW49c2F2ZURyaXZlLmhpZGRlbj1vdXRwdXREcml2ZS5oaWRkZW49ZmFsc2U7b3V0cHV0RHJpdmUudmFsdWU9c2VhbGVkOwogICAgICAgICAgZHJpdmVTdGF0dXMudGV4dENvbnRlbnQ9J1DFmWlwcmF2ZW5vOiAnK291dC50aXRsZSsnXG4nK291dC5zdGF0dXMrJ1xuWmtvcMOtcnVqdGUgZG8gc3TDoXZhasOtY8OtaG8gc2tyaXB0dSBUYW1wZXJtb25rZXkgYSB1bG/FvnRlLiBBa3Rpdm7DrSB2ZXJ6ZSBzZSB6YXTDrW0gbmV6bcSbbmlsYS4nOwogICAgICAgIH1jYXRjaChlKXtkcml2ZU91dHB1dD0nJztvdXRwdXREcml2ZS52YWx1ZT0nJztjb3B5RHJpdmUuaGlkZGVuPXNhdmVEcml2ZS5oaWRkZW49b3V0cHV0RHJpdmUuaGlkZGVuPXRydWU7ZHJpdmVTdGF0dXMudGV4dENvbnRlbnQ9J0FrdHVhbGl6YWNlIHphc3RhdmVuYTogJytlLm1lc3NhZ2U7fWZpbmFsbHl7ZHJpdmVTeW5jKCk7fQogICAgICB9OwogICAgICBjb3B5RHJpdmUub25jbGljaz1hc3luYygpPT57aWYoIWRyaXZlT3V0cHV0KXJldHVybjtvdXRwdXREcml2ZS5mb2N1cygpO291dHB1dERyaXZlLnNlbGVjdCgpO3RyeXthd2FpdCBuYXZpZ2F0b3IuY2xpcGJvYXJkLndyaXRlVGV4dChkcml2ZU91dHB1dCk7ZHJpdmVTdGF0dXMudGV4dENvbnRlbnQ9J0vDs2QgemtvcMOtcm92w6FuLiBWIFRhbXBlcm1vbmtl",
      "eSBuYWhyYcSPdGUgY2Vsw70gc3TDoXZhasOtY8OtIHNrcmlwdCAoQ3RybCtBLCBDdHJsK1YsIEN0cmwrUykuJzt9Y2F0Y2goXyl7ZHJpdmVTdGF0dXMudGV4dENvbnRlbnQ9J0vDs2Qgb3puYcSNZW4uIFN0aXNrbsSbdGUgQ3RybCtDIGEgdmxvxb50ZSBqZWogZG8gVGFtcGVybW9ua2V5Lic7fX07CiAgICAgIHNhdmVEcml2ZS5vbmNsaWNrPSgpPT57aWYoZHJpdmVPdXRwdXQpZG93bmxvYWRTY3JpcHQoZHJpdmVPdXRwdXQsJ2Z5emlvbi1wbHVzLWRyaXZlLXVwZGF0ZWQudXNlci5qcycpO307CiAgICAgIGlmKCFkcml2ZVN1cHBvcnRlZClkcml2ZVN0YXR1cy50ZXh0Q29udGVudD0nUG91xb5panRlIGRlc2t0b3BvdsO9IENocm9tZSBuZWJvIEVkZ2UgcyBwb2Rwb3JvdSB2w71ixJtydSBzbG/Fvmt5Lic7CiAgICAgIGVsc2V7ZHJpdmVCdXN5PXRydWU7ZHJpdmVEYignZ2V0JykudGhlbihhc3luYyBoPT57aWYoaD8ua2luZD09PSdkaXJlY3RvcnknJiZoLm5hbWU9PT0nRnl6aW9uKyBha3R1YWxpemFjZScpe2RyaXZlSGFuZGxlPWg7ZHJpdmVTdGF0dXMudGV4dENvbnRlbnQ9J1DFmWlwb2plbm86ICcraC5uYW1lKycgwrcga2xpa27Em3RlIG5hIFprb250cm9sb3ZhdCBha3R1YWxpemFjZS4nO31lbHNlIGRyaXZlU3RhdHVzLnRleHRDb250ZW50PSdQxZlpcG9qdGUgc2xvxb5rdSBHb29nbGUgRHJpdmUuJzt9KS5jYXRjaChlPT57ZHJpdmVTdGF0dXMudGV4dENvbnRlbnQ9J8OabG/FvmnFoXTEmyBuZWRvc3R1cG7DqTogJytlLm1lc3NhZ2U7fSkuZmluYWxs",
      "eSgoKT0+e2RyaXZlQnVzeT1mYWxzZTtkcml2ZVN5bmMoKTt9KTt9CiAgICAgIGRyaXZlU3luYygpOwoKICAgIH0pKCk7CgogICAgZWwoJ3NlYXJjaCcpLm9uY2xpY2sgPSBhc3luYyAoKSA9PiB7CiAgICAgIGNsZWFyKCk7IHJlbmRlcigpOwogICAgICBpZiAoZWwoJ3NlYXJjaCcpLmRpc2FibGVkKSByZXR1cm47CiAgICAgIGNvbnN0IGNoYW5nZXMgPSBzdGF0ZS5jaGFuZ2VzOwogICAgICByZXN1bHRDaGFuZ2VzID0gY2hhbmdlczsKICAgICAgY29udHJvbGxlciA9IG5ldyBBYm9ydENvbnRyb2xsZXIoKTsKICAgICAgY29uc3Qgc2lnbmFsID0gY29udHJvbGxlci5zaWduYWw7CiAgICAgIGNvbnN0IHRpbWVvdXQgPSBzZXRUaW1lb3V0KCgpID0+IGNvbnRyb2xsZXIuYWJvcnQoKSwgVElNRU9VVFMuc2VhcmNoKTsKICAgICAgY29uc3QgY2hlY2sgPSAoKSA9PiB7CiAgICAgICAgaWYgKHNpZ25hbC5hYm9ydGVkIHx8IGNoYW5nZXMgIT09IHN0YXRlLmNoYW5nZXMpIHRocm93IEVycm9yKCdIbGVkw6Fuw60gYnlsbyB6cnXFoWVubyBuZWJvIGJ5bGEgdXByYXZlbmEgZGF0YSBrYWxlbmTDocWZZS4gU3B1c8WldGUgaG8gem5vdnUuJyk7CiAgICAgIH07CiAgICAgIGNvbnN0IHNlbGVjdGVkID0gZWwoJ3RoZXJhcGlzdCcpLnZhbHVlLCBkYXRlID0gZWwoJ2Zyb20nKS52YWx1ZSwgZGF5cyA9IE51bWJlcihlbCgnZGF5cycpLnZhbHVlKSwgZHVyYXRpb24gPSBOdW1iZXIoZWwoJ2R1cmF0aW9uJykudmFsdWUpOwogICAgICBjb25zdCBzZXJpZXNFbmFibGVkPXBy",
      "ZWZlcmVuY2VzLnNlcmllc01vZHVsZSxzZXJpZXNDb3VudD1OdW1iZXIoZWwoJ3Nlcmllcy1jb3VudCcpLnZhbHVlKSxzZXJpZXNTaW5nbGU9ZWwoJ3Nlcmllcy1zaW5nbGUnKS5jaGVja2VkOwogICAgICBsZXQgZmlyc3RCZWZvcmU7CiAgICAgIGNvbnN0IHRyYW5zcG9ydCA9IHsgaGVhZGVyczogbmV3IEhlYWRlcnMoc3RhdGUudHJhbnNwb3J0LmhlYWRlcnMpLCBjcmVkZW50aWFsczogc3RhdGUudHJhbnNwb3J0LmNyZWRlbnRpYWxzIH07CiAgICAgIGxldCBwYXRpZW50UHJlZmVyZW5jZXM7CiAgICAgIHRyeSB7CiAgICAgICAgZmlyc3RCZWZvcmU9dm91Y2hlckZpcnN0QmVmb3JlKGVsKCdmaXJzdC13aXRoaW40MCcpLmNoZWNrZWQsZWwoJ3ZvdWNoZXItaXNzdWVkJykudmFsdWUpOwogICAgICAgIHBhdGllbnRQcmVmZXJlbmNlcz1yZWFkUGF0aWVudFByZWZlcmVuY2VzKCk7CiAgICAgICAgcmFuZ2VDaHVua3MoZGF0ZSwgZGF5cyk7CiAgICAgICAgaWYgKCFbMTUsIDMwLCA0NSwgNjBdLmluY2x1ZGVzKGR1cmF0aW9uKSkgdGhyb3cgRXJyb3IoJ1Z5YmVydGUgZMOpbGt1IDE1LCAzMCwgNDUgbWludXQgbmVibyAxIGhvZGludS4nKTsKICAgICAgICBpZihzZXJpZXNFbmFibGVkJiYoIU51bWJlci5pc0ludGVnZXIoc2VyaWVzQ291bnQpfHxzZXJpZXNDb3VudDwxfHxzZXJpZXNDb3VudD4zMCkpdGhyb3cgRXJyb3IoJ1BvxI1ldCB0ZXJtw61uxa8gbXVzw60gYsO9dCAx4oCTMzAuJyk7CiAgICAgICAgc2VhcmNoaW5nID0gdHJ1ZTsgcHJvZ3Jlc3NUZXh0",
      "ID0gJ05hxI3DrXTDoW0gYWt0dcOhbG7DrSBwcmFjb3Zuw60gcm96dnJo4oCmJzsgcmVuZGVyKCk7CiAgICAgICAgY29uc3QgcmVzb3VyY2VzID0gYXJyYXlPZihhd2FpdCByZWFkQXBpKCdodHRwczovL2FwaS5meXppb24uY3ovdjEvY2FsZW5kYXItdXNlcnMvcmVzb3VyY2VzLycsIHRyYW5zcG9ydCwgc2lnbmFsKSk7CiAgICAgICAgY2hlY2soKTsKICAgICAgICBjb25zdCBtYXRjaGVzID0gcmVzb3VyY2VzLmZpbHRlcihyID0+ICFwZXJtYW5lbnRseUhpZGRlbi5oYXMoci5pZCkgJiYgKHNlbGVjdGVkID09PSAnX19hbGxfXycgPyAhZXhjbHVkZWQuaGFzKHIuaWQpICYmIGNoZWNrYm94ZXMuaGFzKHIuaWQpIDogci5pZCA9PT0gc2VsZWN0ZWQpKTsKICAgICAgICBpZiAoIW1hdGNoZXMubGVuZ3RoIHx8IHNlbGVjdGVkICE9PSAnX19hbGxfXycgJiYgbWF0Y2hlcy5sZW5ndGggIT09IDEpIHRocm93IEVycm9yKCdQcmFjb3Zuw60gcm96dnJoIHZ5YnJhbsO9Y2ggdGVyYXBldXTFryBzZSBuZXBvZGHFmWlsbyBvdsSbxZlpdC4nKTsKICAgICAgICBjb25zdCBpZHMgPSBtYXRjaGVzLm1hcChyID0+IHIuaWQpOwogICAgICAgIGlmIChpZHMuc29tZShpZCA9PiB0eXBlb2YgaWQgIT09ICdzdHJpbmcnIHx8ICFpZCkgfHwgbmV3IFNldChpZHMpLnNpemUgIT09IGlkcy5sZW5ndGgpIHRocm93IEVycm9yKCdOZXBsYXRuw70gc2V6bmFtIHRlcmFwZXV0xa8uJyk7CiAgICAgICAgY29uc3QgYmF0Y2ggPSBhd2FpdCBsb2FkUmFuZ2UoeyBkYXRlLCBkYXlzLCByZXNv",
      "dXJjZUlkOiBpZHMsIGNoZWNrLAogICAgICAgICAgcHJvZ3Jlc3M6IChkb25lLCB0b3RhbCkgPT4geyBwcm9ncmVzc1RleHQgPSBgTmHEjcOtdMOhbSBvYmRvYsOtOiAke2RvbmV9LyR7dG90YWx9IMSNw6FzdMOt4oCmYDsgcmVuZGVyKCk7IH0sCiAgICAgICAgICBnZXRFdmVudHM6IChjaHVuaywgdXNlcklkcykgPT4gewogICAgICAgICAgICBjb25zdCB1cmwgPSBuZXcgVVJMKCdodHRwczovL2FwaS5meXppb24uY3ovdjEvY2FsZW5kYXItdXNlcnMvZXZlbnRzLycpOwogICAgICAgICAgICB1cmwuc2VhcmNoUGFyYW1zLnNldCgnc3RhcnQnLCBuZXcgRGF0ZShjaHVuay5mcm9tKS50b0lTT1N0cmluZygpKTsKICAgICAgICAgICAgdXJsLnNlYXJjaFBhcmFtcy5zZXQoJ2VuZCcsIG5ldyBEYXRlKGNodW5rLnRvKS50b0lTT1N0cmluZygpKTsKICAgICAgICAgICAgZm9yIChjb25zdCBpZCBvZiB1c2VySWRzKSB1cmwuc2VhcmNoUGFyYW1zLmFwcGVuZCgndXNlcl9pZHMnLCBpZCk7CiAgICAgICAgICAgIHJldHVybiByZWFkQXBpKHVybCwgdHJhbnNwb3J0LCBzaWduYWwpOwogICAgICAgICAgfQogICAgICAgIH0pOwogICAgICAgIGNoZWNrKCk7CiAgICAgICAgaWYgKERhdGUubm93KCkgLSBiYXRjaC5sb2FkZWQgPj0gTUFYX0FHRSkgdGhyb3cgRXJyb3IoJ05hxI3DrXTDoW7DrSB0cnZhbG8gcMWZw61sacWhIGRsb3Voby4gWmt1c3RlIGhsZWTDoW7DrSB6bm92dS4nKTsKICAgICAgICBjb25zdCByZXN1bHQgPSBmaW5kQWxsU2xvdHMoeyByZXNvdXJjZXM6",
      "IG1hdGNoZXMsIGV2ZW50czogYmF0Y2guZXZlbnRzLCBmcm9tOiBiYXRjaC5mcm9tLCB0bzogYmF0Y2gudG8sIGR1cmF0aW9uLCBwYXRpZW50UHJlZmVyZW5jZXMsIGluY2x1ZGVPdmVydGltZTpwcmVmZXJlbmNlcy5pbmNsdWRlT3ZlcnRpbWUsYmxvY2tpbmc6cHJlZmVyZW5jZXMsIGxpbWl0OiBzZXJpZXNFbmFibGVkP01hdGgubWF4KDIwMDAwLDIwMDAwKm1hdGNoZXMubGVuZ3RoKToxMDAwMCB9KTsKICAgICAgICBpZighc2VyaWVzRW5hYmxlZClyZXN1bHQuc2xvdHM9cmVzdWx0LnNsb3RzLmZpbHRlcihzbG90PT5zbG90LnN0YXJ0PGZpcnN0QmVmb3JlKTsKICAgICAgICByZXN1bHRMb2FkZWQgPSBiYXRjaC5sb2FkZWQ7CiAgICAgICAgY29uc3QgZGF0ZUZtdCA9IG5ldyBJbnRsLkRhdGVUaW1lRm9ybWF0KCdjcy1DWicsIHsgdGltZVpvbmU6IFpPTkUsIHdlZWtkYXk6ICdzaG9ydCcsIGRheTogJ251bWVyaWMnLCBtb250aDogJ251bWVyaWMnIH0pOwogICAgICAgIGNvbnN0IHRpbWVGbXQgPSBuZXcgSW50bC5EYXRlVGltZUZvcm1hdCgnY3MtQ1onLCB7IHRpbWVab25lOiBaT05FLCBob3VyOiAnMi1kaWdpdCcsIG1pbnV0ZTogJzItZGlnaXQnIH0pOwogICAgICAgIGNvbnN0IHBsYW5SZXZpc2lvbnM9bmV3IFdlYWtNYXAoKSxwbGFuU3RhdHVzZXM9bmV3IFdlYWtNYXAoKTsKICAgICAgICBjb25zdCByZXZpc2lvbk9mPXBsYW49PnBsYW4/cGxhblJldmlzaW9ucy5nZXQocGxhbil8fDA6MDsKICAgICAgICBjb25zdCB0b3VjaFBsYW49cGxhbj0+cGxh",
      "blJldmlzaW9ucy5zZXQocGxhbixyZXZpc2lvbk9mKHBsYW4pKzEpOwogICAgICAgIGFzeW5jIGZ1bmN0aW9uIGZyZXNoQWx0ZXJuYXRpdmVzKGN1cnJlbnQscGxhbixwbGFuSW5kZXgsbW9kZSl7CiAgICAgICAgICBjb25zdCBjaGFuZ2VzPXN0YXRlLmNoYW5nZXMsbG9hZGVkPURhdGUubm93KCksYWJvcnQ9bmV3IEFib3J0Q29udHJvbGxlcigpLHRpbWVyPXNldFRpbWVvdXQoKCk9PmFib3J0LmFib3J0KCksVElNRU9VVFMuc2VhcmNoKTsKICAgICAgICAgIGNvbnN0IGNoZWNrQWx0ZXJuYXRpdmU9KCk9PntpZihhYm9ydC5zaWduYWwuYWJvcnRlZHx8Y2hhbmdlcyE9PXN0YXRlLmNoYW5nZXMpdGhyb3cgRXJyb3IoJ05hxI3DrXTDoW7DrSBhbHRlcm5hdGl2IGJ5bG8gcMWZZXJ1xaFlbm8gem3Em25vdSBrYWxlbmTDocWZZSBuZWJvIMSNYXNvdsO9bSBsaW1pdGVtLicpO307CiAgICAgICAgICB0cnl7CiAgICAgICAgICAgIGNvbnN0IGF1dGg9e2hlYWRlcnM6bmV3IEhlYWRlcnMoc3RhdGUudHJhbnNwb3J0LmhlYWRlcnMpLGNyZWRlbnRpYWxzOnN0YXRlLnRyYW5zcG9ydC5jcmVkZW50aWFsc307CiAgICAgICAgICAgIGNvbnN0IGxhdGVzdD1hcnJheU9mKGF3YWl0IHJlYWRBcGkoJ2h0dHBzOi8vYXBpLmZ5emlvbi5jei92MS9jYWxlbmRhci11c2Vycy9yZXNvdXJjZXMvJyxhdXRoLGFib3J0LnNpZ25hbCkpO2NoZWNrQWx0ZXJuYXRpdmUoKTsKICAgICAgICAgICAgY29uc3Qgb3JpZ2luYWxJZHM9bmV3IFNldChtYXRjaGVzLm1hcChyPT5yLmlkKSk7CiAg",
      "ICAgICAgICAgIGNvbnN0IGVsaWdpYmxlPWxhdGVzdC5maWx0ZXIocj0+b3JpZ2luYWxJZHMuaGFzKHIuaWQpJiYhcGVybWFuZW50bHlIaWRkZW4uaGFzKHIuaWQpJiYoIXBsYW58fCFzZXJpZXNTaW5nbGV8fHIuaWQ9PT1jdXJyZW50LnJlc291cmNlSWQpKTsKICAgICAgICAgICAgaWYoIWVsaWdpYmxlLmxlbmd0aCl0aHJvdyBFcnJvcignxb3DoWRuw70gcG92b2xlbsO9IHRlcmFwZXV0IHBybyBhbHRlcm5hdGl2dS4nKTsKICAgICAgICAgICAgY29uc3QgY3VycmVudERhdGU9cGFydHMoY3VycmVudC5zdGFydCkuZGF0ZSxkYXlTdGFydD1NYXRoLm1heChiYXRjaC5mcm9tLGxvY2FsTXMoY3VycmVudERhdGUsJzAwOjAwOjAwJykpLGRheUVuZD1NYXRoLm1pbihiYXRjaC50byxsb2NhbE1zKG5leHREYXkoY3VycmVudERhdGUpLCcwMDowMDowMCcpKTsKICAgICAgICAgICAgY29uc3QgY2h1bmtzPW1vZGU9PT0ndGltZSc/W3tmcm9tOmRheVN0YXJ0LHRvOmRheUVuZH1dOltdOwogICAgICAgICAgICBpZihtb2RlPT09J2RheScpZm9yKGNvbnN0IGNodW5rIG9mIHJhbmdlQ2h1bmtzKGRhdGUsZGF5cykpY2h1bmtzLnB1c2goY2h1bmspOwogICAgICAgICAgICBjb25zdCBmb3VuZD1bXSxzZWVuPW5ldyBTZXQoKTsKICAgICAgICAgICAgZm9yKGNvbnN0IGNodW5rIG9mIGNodW5rcyl7CiAgICAgICAgICAgICAgaWYoY2h1bmsuZnJvbT49Y2h1bmsudG8pY29udGludWU7CiAgICAgICAgICAgICAgY2hlY2tBbHRlcm5hdGl2ZSgpOwogICAgICAgICAgICAgIGNv",
      "bnN0IHVybD1uZXcgVVJMKCdodHRwczovL2FwaS5meXppb24uY3ovdjEvY2FsZW5kYXItdXNlcnMvZXZlbnRzLycpO3VybC5zZWFyY2hQYXJhbXMuc2V0KCdzdGFydCcsbmV3IERhdGUoY2h1bmsuZnJvbSkudG9JU09TdHJpbmcoKSk7dXJsLnNlYXJjaFBhcmFtcy5zZXQoJ2VuZCcsbmV3IERhdGUoY2h1bmsudG8pLnRvSVNPU3RyaW5nKCkpOwogICAgICAgICAgICAgIGZvcihjb25zdCByIG9mIGVsaWdpYmxlKXVybC5zZWFyY2hQYXJhbXMuYXBwZW5kKCd1c2VyX2lkcycsci5pZCk7CiAgICAgICAgICAgICAgY29uc3QgZXZlbnRzPWF2YWlsYWJpbGl0eU9ubHkoYXJyYXlPZihhd2FpdCByZWFkQXBpKHVybCxhdXRoLGFib3J0LnNpZ25hbCkpKTtjaGVja0FsdGVybmF0aXZlKCk7CiAgICAgICAgICAgICAgY29uc3QgZnJlZT1maW5kQWxsU2xvdHMoe3Jlc291cmNlczplbGlnaWJsZSxldmVudHMsZnJvbTpjaHVuay5mcm9tLHRvOmNodW5rLnRvLGR1cmF0aW9uLHBhdGllbnRQcmVmZXJlbmNlcyxpbmNsdWRlT3ZlcnRpbWU6cHJlZmVyZW5jZXMuaW5jbHVkZU92ZXJ0aW1lLGJsb2NraW5nOnByZWZlcmVuY2VzLGxpbWl0Ok1hdGgubWF4KDEwMDAwLDEwMDAwKmVsaWdpYmxlLmxlbmd0aCl9KTsKICAgICAgICAgICAgICBpZihmcmVlLm1vcmUpdGhyb3cgRXJyb3IoJ0FsdGVybmF0aXYgamUgcMWZw61sacWhIG1ub2hvOyDDunBsbm9zdCB2w71wb8SNdHUgbmVsemUgcG90dnJkaXQuJyk7CiAgICAgICAgICAgICAgZm9yKGNvbnN0IGNhbmRpZGF0ZSBvZiBmcmVl",
      "LnNsb3RzKXsKICAgICAgICAgICAgICAgIGNvbnN0IGtleT1gJHtjYW5kaWRhdGUucmVzb3VyY2VJZH06JHtjYW5kaWRhdGUuc3RhcnR9OiR7Y2FuZGlkYXRlLmVuZH1gOwogICAgICAgICAgICAgICAgaWYoc2Vlbi5oYXMoa2V5KXx8IWFsdGVybmF0aXZlQWxsb3dlZChjYW5kaWRhdGUsY3VycmVudCxwbGFuLHBsYW5JbmRleCxmaXJzdEJlZm9yZSxtb2RlKSljb250aW51ZTsKICAgICAgICAgICAgICAgIHNlZW4uYWRkKGtleSk7Zm91bmQucHVzaChjYW5kaWRhdGUpOwogICAgICAgICAgICAgIH0KICAgICAgICAgICAgICBpZihmb3VuZC5sZW5ndGg+PTgpYnJlYWs7CiAgICAgICAgICAgIH0KICAgICAgICAgICAgZm91bmQuc29ydCgoYSxiKT0+TnVtYmVyKHBhcnRzKGIuc3RhcnQpLmRhdGU9PT1jdXJyZW50RGF0ZSktTnVtYmVyKHBhcnRzKGEuc3RhcnQpLmRhdGU9PT1jdXJyZW50RGF0ZSl8fGEuc3RhcnQtYi5zdGFydHx8YS50aXRsZS5sb2NhbGVDb21wYXJlKGIudGl0bGUsJ2NzJykpOwogICAgICAgICAgICBjaGVja0FsdGVybmF0aXZlKCk7CiAgICAgICAgICAgIGlmKERhdGUubm93KCktbG9hZGVkPj1NQVhfQUdFKXRocm93IEVycm9yKCdEYXRhIGFsdGVybmF0aXYganNvdSBwxZnDrWxpxaEgc3RhcsOhLiBab3Bha3VqdGUgaGxlZMOhbsOtLicpOwogICAgICAgICAgICByZXR1cm57c2xvdHM6Zm91bmQuc2xpY2UoMCw4KSxsb2FkZWQsY2hhbmdlc307CiAgICAgICAgICB9ZmluYWxseXtjbGVhclRpbWVvdXQodGltZXIpO30KICAgICAgICB9CiAg",
      "ICAgICAgZnVuY3Rpb24gc2xvdEl0ZW0oc2xvdCxpbmRleD1udWxsLHBsYW49bnVsbCxwbGFuSW5kZXg9bnVsbCxvblBsYW5DaGFuZ2U9bnVsbCkgewogICAgICAgICAgY29uc3QgbGkgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KCdsaScpOwogICAgICAgICAgY29uc3QgYnV0dG9uID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnYnV0dG9uJyk7CiAgICAgICAgICBidXR0b24udHlwZSA9ICdidXR0b24nOyBidXR0b24uY2xhc3NOYW1lID0gJ3Nsb3QtbGluayc7CiAgICAgICAgICBjb25zdCBwYWludD0oKT0+ewogICAgICAgICAgICBjb25zdCBkYXRlPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3NwYW4nKTtkYXRlLmNsYXNzTmFtZT0nc2xvdC1kYXRlJztkYXRlLnRleHRDb250ZW50PWAke2luZGV4PT09bnVsbD8nJzooaW5kZXgrMSkrJy4gJ30ke2RhdGVGbXQuZm9ybWF0KHNsb3Quc3RhcnQpfWA7CiAgICAgICAgICAgIGNvbnN0IHRpbWU9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnc3BhbicpO3RpbWUuY2xhc3NOYW1lPSdzbG90LXRpbWUnO3RpbWUudGV4dENvbnRlbnQ9YCR7dGltZUZtdC5mb3JtYXQoc2xvdC5zdGFydCl94oCTJHt0aW1lRm10LmZvcm1hdChzbG90LmVuZCl9YDsKICAgICAgICAgICAgY29uc3QgdGhlcmFwaXN0PWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3NwYW4nKTt0aGVyYXBpc3QuY2xhc3NOYW1lPSdzbG90LXRoZXJhcGlzdCc7dGhlcmFwaXN0LnRleHRDb250ZW50PXNsb3QudGl0bGU7CiAgICAgICAgICAgIGJ1dHRvbi5yZXBs",
      "YWNlQ2hpbGRyZW4oZGF0ZSx0aW1lLHRoZXJhcGlzdCk7CiAgICAgICAgICB9O3BhaW50KCk7CiAgICAgICAgICBidXR0b24udGl0bGUgPSAnT3RldsWZw610IGRlbiBhIMSNYXMgdiBrYWxlbmTDocWZaSc7CiAgICAgICAgICBidXR0b24ub25jbGljayA9IGFzeW5jICgpID0+IHsKICAgICAgICAgICAgaWYgKG5hdmlnYXRpbmcgfHwgc2VhcmNoaW5nKSByZXR1cm47CiAgICAgICAgICAgIG5hdmlnYXRpbmcgPSB0cnVlOyByZW5kZXIoKTsgZWwoJ25hdmlnYXRpb24nKS50ZXh0Q29udGVudCA9ICdPdGV2w61yw6FtIHRlcm3DrW4gdiBrYWxlbmTDocWZaeKApic7CiAgICAgICAgICAgIHRyeSB7IGVsKCduYXZpZ2F0aW9uJykudGV4dENvbnRlbnQgPSBhd2FpdCBuYXZpZ2F0ZVRvU2xvdChzbG90LCBzbG90LnJlc291cmNlSWQpOyB9CiAgICAgICAgICAgIGNhdGNoIChlKSB7IGVsKCduYXZpZ2F0aW9uJykudGV4dENvbnRlbnQgPSBgUMWZZWNob2Qgc2UgbmVwb2RhxZlpbDogJHtlLm1lc3NhZ2V9YDsgfQogICAgICAgICAgICBmaW5hbGx5IHsgbmF2aWdhdGluZyA9IGZhbHNlOyByZW5kZXIoKTsgfQogICAgICAgICAgfTsKICAgICAgICAgIGNvbnN0IGFjdGlvbnM9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnZGl2Jyk7YWN0aW9ucy5jbGFzc05hbWU9J3Nsb3QtYWN0aW9ucyc7YWN0aW9ucy5hcHBlbmQoYnV0dG9uKTsKICAgICAgICAgIGNvbnN0IHByZXBhcmU9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnYnV0dG9uJyk7cHJlcGFyZS50eXBlPSdidXR0b24n",
      "O3ByZXBhcmUuY2xhc3NOYW1lPSdhbHRlcm5hdGl2ZS1idG4gcHJlcGFyZS12aXNpdCc7cHJlcGFyZS50ZXh0Q29udGVudD0nUMWZaXByYXZpdCBuw6F2xaF0xJt2dSc7CiAgICAgICAgICBjb25zdCBwYXRpZW50Rm9yUmVzdWx0PWJvb2tpbmdQYXRpZW50SWQ7CiAgICAgICAgICBwcmVwYXJlLmhpZGRlbj0hcGF0aWVudEZvclJlc3VsdDsKICAgICAgICAgIHByZXBhcmUub25jbGljaz1hc3luYygpPT57aWYobmF2aWdhdGluZ3x8c2VhcmNoaW5nfHwhcHJlZmVyZW5jZXMuYm9va2luZ01vZHVsZSlyZXR1cm47bmF2aWdhdGluZz10cnVlO3ByZXBhcmF0aW9uQ29udHJvbGxlcj1uZXcgQWJvcnRDb250cm9sbGVyKCk7Y29uc3QgcHJlcGFyYXRpb25UaW1lcj1zZXRUaW1lb3V0KCgpPT5wcmVwYXJhdGlvbkNvbnRyb2xsZXI/LmFib3J0KCksVElNRU9VVFMucHJlcGFyYXRpb24pO3ByZXBhcmUuZGlzYWJsZWQ9dHJ1ZTtwcmVwYXJlLnRleHRDb250ZW50PSdQxZlpcHJhdnVqaeKApic7ZWwoJ25hdmlnYXRpb24nKS5kYXRhc2V0LnByZXBhcmF0aW9uPSd0cnVlJztlbCgnbmF2aWdhdGlvbicpLnRleHRDb250ZW50PXByZWZlcmVuY2VzLnNob3dQcmVwYXJhdGlvbk1lc3NhZ2VzPydPdGV2w61yw6FtIG7DoXbFoXTEm3Z1IGEgxI1la8OhbSBuYSBuYcSNdGVuw60gcG9sw63igKYnOicnO3JlbmRlcigpOwogICAgICAgICAgICBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnZnl6aW9uLXBsdXMtcHJlcGFyYXRpb24tc3RhdHVzJyk/LnJlbW92ZSgpOwogICAgICAgICAg",
      "ICBjb25zdCBzdGF0dXM9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnYXNpZGUnKTtzdGF0dXMuaWQ9J2Z5emlvbi1wbHVzLXByZXBhcmF0aW9uLXN0YXR1cyc7c3RhdHVzLmhpZGRlbj0hcHJlZmVyZW5jZXMuc2hvd1ByZXBhcmF0aW9uTWVzc2FnZXM7c3RhdHVzLnNldEF0dHJpYnV0ZSgncm9sZScsJ3N0YXR1cycpO3N0YXR1cy5zZXRBdHRyaWJ1dGUoJ2FyaWEtbGl2ZScsJ3BvbGl0ZScpOwogICAgICAgICAgICBzdGF0dXMuc3R5bGUuY3NzVGV4dD0ncG9zaXRpb246Zml4ZWQ7dG9wOjEycHg7cmlnaHQ6MTJweDt6LWluZGV4OjIxNDc0ODM2NDc7bWF4LXdpZHRoOm1pbig0NjBweCxjYWxjKDEwMHZ3IC0gMjRweCkpO3BhZGRpbmc6MTRweDtiYWNrZ3JvdW5kOiNmZmY7Ym9yZGVyOjJweCBzb2xpZCAjMTc2YjUwO2JvcmRlci1yYWRpdXM6OHB4O2JveC1zaGFkb3c6MCA0cHggMjRweCAjMDAwNDtjb2xvcjojMjAzNzQzO2ZvbnQ6MTRweC8xLjUgQXJpYWwsc2Fucy1zZXJpZic7CiAgICAgICAgICAgIGNvbnN0IG1lc3NhZ2U9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgncCcpO21lc3NhZ2Uuc3R5bGUubWFyZ2luPScwIDAgOHB4JzsKICAgICAgICAgICAgY29uc3QgZGlzbWlzcz1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdidXR0b24nKTtkaXNtaXNzLnR5cGU9J2J1dHRvbic7ZGlzbWlzcy50ZXh0Q29udGVudD0nWnJ1xaFpdCBwxZnDrXByYXZ1JztkaXNtaXNzLm9uY2xpY2s9KCk9PnByZXBhcmF0aW9uQ29udHJvbGxlcj8uYWJvcnQoKTtzdGF0dXMuYXBwZW5k",
      "KG1lc3NhZ2UsZGlzbWlzcyk7aWYocHJlZmVyZW5jZXMuc2hvd1ByZXBhcmF0aW9uTWVzc2FnZXMpZG9jdW1lbnQuZG9jdW1lbnRFbGVtZW50LmFwcGVuZChzdGF0dXMpOwogICAgICAgICAgICBlbCgnbmF2aWdhdGlvbicpLmRhdGFzZXQub3V0Y29tZT0nZmFsc2UnOwogICAgICAgICAgICBjb25zdCByZXBvcnQ9KHRleHQsb3V0Y29tZT1mYWxzZSk9PntlbCgnbmF2aWdhdGlvbicpLmRhdGFzZXQucHJlcGFyYXRpb249J3RydWUnO2VsKCduYXZpZ2F0aW9uJykuZGF0YXNldC5vdXRjb21lPVN0cmluZyhvdXRjb21lKTtzdGF0dXMuZGF0YXNldC5vdXRjb21lPVN0cmluZyhvdXRjb21lKTtjb25zdCB2aXNpYmxlPXByZWZlcmVuY2VzLnNob3dQcmVwYXJhdGlvbk1lc3NhZ2VzfHxvdXRjb21lO2VsKCduYXZpZ2F0aW9uJykudGV4dENvbnRlbnQ9dmlzaWJsZT90ZXh0OicnO21lc3NhZ2UudGV4dENvbnRlbnQ9J0Z5emlvbisgwrcgJyt0ZXh0O3N0YXR1cy5oaWRkZW49IXZpc2libGU7aWYodmlzaWJsZSYmIXN0YXR1cy5pc0Nvbm5lY3RlZClkb2N1bWVudC5kb2N1bWVudEVsZW1lbnQuYXBwZW5kKHN0YXR1cyk7aWYoIXZpc2libGUpc3RhdHVzLnJlbW92ZSgpO307CiAgICAgICAgICAgIHJlcG9ydCgnUMWZaXByYXZ1amkgbsOhdsWhdMSbdnXigKYnKTsKICAgICAgICAgICAgdHJ5e3JlcG9ydChhd2FpdCBwcmVwYXJlVmlzaXQoc2xvdCxwYXRpZW50Rm9yUmVzdWx0LHJlcG9ydCxwcmVwYXJhdGlvbkNvbnRyb2xsZXIuc2lnbmFsLHByZWZlcmVuY2VzLmluY2x1",
      "ZGVPdmVydGltZSxwcmVmZXJlbmNlcyksdHJ1ZSk7fQogICAgICAgICAgICBjYXRjaChlKXtzdGF0dXMuc3R5bGUuYm9yZGVyQ29sb3I9JyNhZTMwMzAnO3JlcG9ydCgnUMWZw61wcmF2YSBuw6F2xaF0xJt2eTogJytlLm1lc3NhZ2UsdHJ1ZSk7fQogICAgICAgICAgICBmaW5hbGx5e2Rpc21pc3MudGV4dENvbnRlbnQ9J1phdsWZw610IGhsw6HFoWVuw60nO2Rpc21pc3Mub25jbGljaz0oKT0+c3RhdHVzLnJlbW92ZSgpO2NsZWFyVGltZW91dChwcmVwYXJhdGlvblRpbWVyKTtwcmVwYXJhdGlvbkNvbnRyb2xsZXI9bnVsbDtwcmVwYXJlLmRpc2FibGVkPWZhbHNlO3ByZXBhcmUudGV4dENvbnRlbnQ9J1DFmWlwcmF2aXQgbsOhdsWhdMSbdnUnO25hdmlnYXRpbmc9ZmFsc2U7cmVuZGVyKCk7fX07YWN0aW9ucy5hcHBlbmQocHJlcGFyZSk7CiAgICAgICAgICBjb25zdCBwcmV2aWV3PWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2J1dHRvbicpO3ByZXZpZXcudHlwZT0nYnV0dG9uJztwcmV2aWV3LmNsYXNzTmFtZT0nYWx0ZXJuYXRpdmUtYnRuJztwcmV2aWV3LnRleHRDb250ZW50PSdOw6FobGVkJztwcmV2aWV3Lm9uY2xpY2s9KCk9PntpZighbmF2aWdhdGluZyYmIXNlYXJjaGluZylvcGVuU2xvdFByZXZpZXcoc2xvdCxwcmV2aWV3KTt9O2FjdGlvbnMuYXBwZW5kKHByZXZpZXcpOwogICAgICAgICAgY29uc3QgYWx0ZXJuYXRpdmU9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnYnV0dG9uJyk7YWx0ZXJuYXRpdmUudHlwZT0nYnV0dG9uJzthbHRlcm5hdGl2ZS5j",
      "bGFzc05hbWU9J2FsdGVybmF0aXZlLWJ0bic7YWx0ZXJuYXRpdmUudGV4dENvbnRlbnQ9J05hasOtdCBhbHRlcm5hdGl2dSc7CiAgICAgICAgICBjb25zdCBvcHRpb25zPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3VsJyk7b3B0aW9ucy5jbGFzc05hbWU9J2FsdGVybmF0aXZlLW9wdGlvbnMnO29wdGlvbnMuaGlkZGVuPXRydWU7CiAgICAgICAgICBjb25zdCBzZWFyY2hBbHRlcm5hdGl2ZT1hc3luYyhtb2RlKT0+ewogICAgICAgICAgICBpZihuYXZpZ2F0aW5nfHxzZWFyY2hpbmcpcmV0dXJuOwogICAgICAgICAgICBuYXZpZ2F0aW5nPXRydWU7cmVuZGVyKCk7YWx0ZXJuYXRpdmUuZGlzYWJsZWQ9dHJ1ZTtvcHRpb25zLmhpZGRlbj1mYWxzZTtvcHRpb25zLnJlcGxhY2VDaGlsZHJlbigpOwogICAgICAgICAgICBjb25zdCBub3RlPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2xpJyk7bm90ZS50ZXh0Q29udGVudD0nT3bEm8WZdWppIGppbsOpIHZvbG7DqSB0ZXJtw61ueeKApic7b3B0aW9ucy5hcHBlbmQobm90ZSk7CiAgICAgICAgICAgIHRyeXsKICAgICAgICAgICAgICBjb25zdCBzbmFwc2hvdD1hd2FpdCBmcmVzaEFsdGVybmF0aXZlcyhzbG90LHBsYW4scGxhbkluZGV4LG1vZGUpLGZvdW5kPXNuYXBzaG90LnNsb3RzLGxvYWRlZD1zbmFwc2hvdC5sb2FkZWQsbG9hZGVkQ2hhbmdlcz1zbmFwc2hvdC5jaGFuZ2VzLHBsYW5SZXZpc2lvbj1yZXZpc2lvbk9mKHBsYW4pO29wdGlvbnMucmVwbGFjZUNoaWxkcmVuKCk7CiAgICAgICAgICAgICAgaWYoIWZv",
      "dW5kLmxlbmd0aCl7bm90ZS50ZXh0Q29udGVudD1tb2RlPT09J3RpbWUnPydQcm8gdGVudG8gZGVuIG5lYnlsIG5hbGV6ZW4gamluw70gdmhvZG7DvSDEjWFzLic6J1ZlIHp2b2xlbsOpbSByb3pzYWh1IG5lbsOtIGppbsO9IHZob2Ruw70gZGVuIHNlIHphY2hvdsOhbsOtbSBwb8WZYWTDrSBzw6lyaWUgYSBtb8W+bm9zdMOtIHBhY2llbnRhLic7b3B0aW9ucy5hcHBlbmQobm90ZSk7fQogICAgICAgICAgICAgIGZvcihjb25zdCBjYW5kaWRhdGUgb2YgZm91bmQpewogICAgICAgICAgICAgICAgY29uc3Qgb3B0aW9uPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2xpJyksY2hvb3NlPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2J1dHRvbicpO2Nob29zZS50eXBlPSdidXR0b24nO2Nob29zZS5jbGFzc05hbWU9J2FsdGVybmF0aXZlLWNob2ljZSc7CiAgICAgICAgICAgICAgICBjaG9vc2UudGV4dENvbnRlbnQ9YCR7cGxhbj8nUG91xb7DrXQnOidPdGV2xZnDrXQnfTogJHtkYXRlRm10LmZvcm1hdChjYW5kaWRhdGUuc3RhcnQpfSDCtyAke3RpbWVGbXQuZm9ybWF0KGNhbmRpZGF0ZS5zdGFydCl94oCTJHt0aW1lRm10LmZvcm1hdChjYW5kaWRhdGUuZW5kKX0gwrcgJHtjYW5kaWRhdGUudGl0bGV9YDsKICAgICAgICAgICAgICAgIGNob29zZS5vbmNsaWNrPWFzeW5jKCk9PnsKICAgICAgICAgICAgICAgICAgaWYobmF2aWdhdGluZ3x8c2VhcmNoaW5nKXJldHVybjsKICAgICAgICAgICAgICAgICAgaWYocGxhbiYmKHBsYW5bcGxhbkluZGV4XSE9PXNsb3R8fHJl",
      "dmlzaW9uT2YocGxhbikhPT1wbGFuUmV2aXNpb24pKXtub3RlLnRleHRDb250ZW50PSdOw6F2cmggc8OpcmllIHNlIHptxJtuaWwuIE5hamTEm3RlIGFsdGVybmF0aXZ1IHpub3Z1Lic7b3B0aW9ucy5wcmVwZW5kKG5vdGUpO3JldHVybjt9CiAgICAgICAgICAgICAgICAgIGlmKGNhbmRpZGF0ZS5zdGFydDxEYXRlLm5vdygpfHxEYXRlLm5vdygpLWxvYWRlZD49TUFYX0FHRXx8bG9hZGVkQ2hhbmdlcyE9PXN0YXRlLmNoYW5nZXMpe25vdGUudGV4dENvbnRlbnQ9J0RhdGEgYWx0ZXJuYXRpdiB6ZXN0w6FybGEgbmVibyBzZSB6bcSbbmlsIGthbGVuZMOhxZkuIEtsaWtuxJt0ZSB6bm92dSBuYSBOYWrDrXQgYWx0ZXJuYXRpdnUuJztvcHRpb25zLnByZXBlbmQobm90ZSk7cmV0dXJuO30KICAgICAgICAgICAgICAgICAgaWYocGxhbil7CiAgICAgICAgICAgICAgICAgICAgaWYoIWFsdGVybmF0aXZlQWxsb3dlZChjYW5kaWRhdGUsc2xvdCxwbGFuLHBsYW5JbmRleCxmaXJzdEJlZm9yZSxtb2RlKSl7bm90ZS50ZXh0Q29udGVudD0nU8OpcmllIHNlIG1leml0w61tIHptxJtuaWxhLiBOYWpkxJt0ZSBhbHRlcm5hdGl2dSB6bm92dS4nO29wdGlvbnMucHJlcGVuZChub3RlKTtyZXR1cm47fQogICAgICAgICAgICAgICAgICAgIGNvbnN0IHBvc2l0aW9uPXNsb3Quc2VyaWVzUG9zaXRpb247c2xvdD17Li4uY2FuZGlkYXRlLHNlcmllc1Bvc2l0aW9uOnBvc2l0aW9ufTtwbGFuW3BsYW5JbmRleF09c2xvdDt0b3VjaFBsYW4ocGxhbik7cGFpbnQoKTtvcHRpb25zLmhp",
      "ZGRlbj10cnVlO29uUGxhbkNoYW5nZSgpOwogICAgICAgICAgICAgICAgICAgIGVsKCduYXZpZ2F0aW9uJykudGV4dENvbnRlbnQ9J07DoXZyaCBzw6lyaWUgYnlsIHVwcmF2ZW4uIFRlcm3DrW4gemF0w61tIG5lbsOtIHJlemVydm92YW7DvS4nOwogICAgICAgICAgICAgICAgICB9ZWxzZXsKICAgICAgICAgICAgICAgICAgICBuYXZpZ2F0aW5nPXRydWU7cmVuZGVyKCk7dHJ5e2VsKCduYXZpZ2F0aW9uJykudGV4dENvbnRlbnQ9YXdhaXQgbmF2aWdhdGVUb1Nsb3QoY2FuZGlkYXRlLGNhbmRpZGF0ZS5yZXNvdXJjZUlkKTt9Y2F0Y2goZSl7ZWwoJ25hdmlnYXRpb24nKS50ZXh0Q29udGVudD1lLm1lc3NhZ2U7fWZpbmFsbHl7bmF2aWdhdGluZz1mYWxzZTtyZW5kZXIoKTt9CiAgICAgICAgICAgICAgICAgIH0KICAgICAgICAgICAgICAgIH07CiAgICAgICAgICAgICAgICBvcHRpb24uYXBwZW5kKGNob29zZSk7b3B0aW9ucy5hcHBlbmQob3B0aW9uKTsKICAgICAgICAgICAgICB9CiAgICAgICAgICAgIH1jYXRjaChlKXtvcHRpb25zLnJlcGxhY2VDaGlsZHJlbigpO25vdGUudGV4dENvbnRlbnQ9YEFsdGVybmF0aXZ1IG5lbHplIG92xJvFmWl0OiAke2UubWVzc2FnZX1gO29wdGlvbnMuYXBwZW5kKG5vdGUpO30KICAgICAgICAgICAgZmluYWxseXtuYXZpZ2F0aW5nPWZhbHNlO2FsdGVybmF0aXZlLmRpc2FibGVkPWZhbHNlO3JlbmRlcigpO30KICAgICAgICAgIH07CiAgICAgICAgICBhbHRlcm5hdGl2ZS5vbmNsaWNrPSgpPT57CiAgICAgICAgICAgIGlm",
      "KG5hdmlnYXRpbmd8fHNlYXJjaGluZylyZXR1cm47CiAgICAgICAgICAgIG9wdGlvbnMucmVwbGFjZUNoaWxkcmVuKCk7b3B0aW9ucy5oaWRkZW49ZmFsc2U7CiAgICAgICAgICAgIGZvcihjb25zdCBbbW9kZSxsYWJlbF0gb2YgW1sndGltZScsJ0ppbsO9IMSNYXMnXSxbJ2RheScsJ0ppbsO9IGRlbiddXSl7CiAgICAgICAgICAgICAgY29uc3QgaXRlbT1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdsaScpLGNob2ljZT1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdidXR0b24nKTtjaG9pY2UudHlwZT0nYnV0dG9uJztjaG9pY2UuY2xhc3NOYW1lPSdhbHRlcm5hdGl2ZS1jaG9pY2UnO2Nob2ljZS50ZXh0Q29udGVudD1sYWJlbDsKICAgICAgICAgICAgICBjaG9pY2Uub25jbGljaz0oKT0+c2VhcmNoQWx0ZXJuYXRpdmUobW9kZSk7aXRlbS5hcHBlbmQoY2hvaWNlKTtvcHRpb25zLmFwcGVuZChpdGVtKTsKICAgICAgICAgICAgfQogICAgICAgICAgfTsKICAgICAgICAgIGFjdGlvbnMuYXBwZW5kKGFsdGVybmF0aXZlKTsKICAgICAgICAgIGlmKHBsYW4pewogICAgICAgICAgICBjb25zdCByZW1vdmU9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnYnV0dG9uJyk7cmVtb3ZlLnR5cGU9J2J1dHRvbic7cmVtb3ZlLmNsYXNzTmFtZT0nYWx0ZXJuYXRpdmUtYnRuIHJlbW92ZS1zbG90JztyZW1vdmUudGV4dENvbnRlbnQ9J8OXJztyZW1vdmUuc2V0QXR0cmlidXRlKCdhcmlhLWxhYmVsJywnT2RlYnJhdCB0ZXJtw61uIHogbsOhdnJodSBzw6lyaWUnKTsKICAgICAgICAg",
      "ICAgcmVtb3ZlLnRpdGxlPSdPZGVicmF0IHBvdXplIHogbsOhdnJodSBzw6lyaWUnOwogICAgICAgICAgICByZW1vdmUub25jbGljaz0oKT0+ewogICAgICAgICAgICAgIGlmKG5hdmlnYXRpbmd8fHNlYXJjaGluZ3x8cGxhbltwbGFuSW5kZXhdIT09c2xvdClyZXR1cm47CiAgICAgICAgICAgICAgcGxhbi5zcGxpY2UocGxhbkluZGV4LDEpO3RvdWNoUGxhbihwbGFuKTtvblBsYW5DaGFuZ2UoKTsKICAgICAgICAgICAgICBlbCgnbmF2aWdhdGlvbicpLnRleHRDb250ZW50PSdUZXJtw61uIG9kZWJyw6FuIHogbsOhdnJodSBzw6lyaWUuIFpiw712w6EgJytwbGFuLmxlbmd0aCsnLycrc2VyaWVzQ291bnQrJyB0ZXJtw61uxa8uIEthbGVuZMOhxZkgc2UgbmV6bcSbbmlsLic7CiAgICAgICAgICAgIH07CiAgICAgICAgICAgIGFjdGlvbnMuYXBwZW5kKHJlbW92ZSk7CiAgICAgICAgICB9CiAgICAgICAgICBsaS5hcHBlbmQoYWN0aW9ucyk7bGkuYXBwZW5kKG9wdGlvbnMpOwogICAgICAgICAgcmV0dXJuIGxpOwogICAgICAgIH0KICAgICAgICBsZXQgc2VyaWVzUmVzdWx0PW51bGw7CiAgICAgICAgaWYoc2VyaWVzRW5hYmxlZCl7CiAgICAgICAgICBpZihyZXN1bHQubW9yZSl0aHJvdyBFcnJvcignUHJvIHPDqXJpaSBuZWJ5bGEgenByYWNvdsOhbmEgdsWhZWNobmEgZG9zdHVwbsOhIG9rbmEuIFprcmHFpXRlIHJvenNhaCBobGVkw6Fuw60uJyk7CiAgICAgICAgICBzZXJpZXNSZXN1bHQ9cGxhblNlcmllcyhyZXN1bHQuc2xvdHMsc2VyaWVzQ291bnQsc2Vy",
      "aWVzU2luZ2xlLGZpcnN0QmVmb3JlKTsKICAgICAgICAgIGNvbnN0IGRpc3BsYXllZFBsYW5zPXNlcmllc1Jlc3VsdC5wbGFucy5sZW5ndGg/c2VyaWVzUmVzdWx0LnBsYW5zOnNlcmllc1Jlc3VsdC5wYXJ0aWFsUGxhbnM7CiAgICAgICAgICBmb3IoY29uc3QgcGxhbiBvZiBkaXNwbGF5ZWRQbGFucyl7CiAgICAgICAgICAgIGNvbnN0IHdyYXBwZXI9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnbGknKTt3cmFwcGVyLmNsYXNzTmFtZT0nc2VyaWVzLXBsYW4nOwogICAgICAgICAgICBjb25zdCBwbGFuTmFtZT1zZXJpZXNTaW5nbGU/cGxhblswXS50aXRsZTonU8OpcmllJyxwbGFuUmVzb3VyY2U9cGxhblswXS5yZXNvdXJjZUlkOwogICAgICAgICAgICBjb25zdCBzdGF0dXM9KCk9PnNlcmllc1N0YXR1cyhwbGFuLHNlcmllc0NvdW50LGZpcnN0QmVmb3JlKTsKICAgICAgICAgICAgcGxhblN0YXR1c2VzLnNldChwbGFuLHN0YXR1cyk7CiAgICAgICAgICAgIGNvbnN0IHJlbmRlclBsYW49KGVkaXRlZD1mYWxzZSk9PnsKICAgICAgICAgICAgICB3cmFwcGVyLnJlcGxhY2VDaGlsZHJlbigpOwogICAgICAgICAgICAgIGNvbnN0IHRpdGxlPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3N0cm9uZycpO3RpdGxlLnRleHRDb250ZW50PXBsYW5OYW1lK2AgwrcgJHtwbGFuLmxlbmd0aH0vJHtzZXJpZXNDb3VudH0gdGVybcOtbsWvYCsocGxhbi5sZW5ndGg8c2VyaWVzQ291bnQ/JyDCtyBORcOaUExOw4EnOicnKTsKICAgICAgICAgICAgICB3cmFwcGVyLmFwcGVuZCh0",
      "aXRsZSk7CiAgICAgICAgICAgICAgY29uc3QgY3VycmVudFN0YXR1cz1zdGF0dXMoKTsKICAgICAgICAgICAgICBpZihjdXJyZW50U3RhdHVzLmZpcnN0TGF0ZSl7CiAgICAgICAgICAgICAgICBjb25zdCB3YXJuaW5nPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3AnKTt3YXJuaW5nLmNsYXNzTmFtZT0nbXV0ZWQnOwogICAgICAgICAgICAgICAgd2FybmluZy50ZXh0Q29udGVudD0nUHJ2bsOtIHpiw712YWrDrWPDrSBuw6F2xaF0xJt2YSBqZSBtaW1vIGxpbWl0IDQwIGRuw60uIFptxJvFiHRlIGppIG5hIGTFmcOtdsSbasWhw60gdGVybcOtbiBwb21vY8OtIGFsdGVybmF0aXZ5IG5lYm8gc3B1c8WldGUgbm92w6kgaGxlZMOhbsOtLic7d3JhcHBlci5hcHBlbmQod2FybmluZyk7CiAgICAgICAgICAgICAgfQogICAgICAgICAgICAgIGlmKHBsYW4ubGVuZ3RoPHNlcmllc0NvdW50KXtjb25zdCBub3RlPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3AnKTtub3RlLmNsYXNzTmFtZT0nbXV0ZWQnO25vdGUudGV4dENvbnRlbnQ9cGxhbi5sZW5ndGg/YERvIHBvxb5hZG92YW7DqWhvIHBvxI10dSBjaHliw60gJHtzZXJpZXNDb3VudC1wbGFuLmxlbmd0aH0gdGVybcOtbsWvLiDEjMOtc2xhIHphY2hvdsOhdmFqw60gcMWvdm9kbsOtIHBvxZlhZMOtIHPDqXJpZS5gOidaIG7DoXZyaHUgYnlseSBvZGVicsOhbnkgdsWhZWNobnkgdGVybcOtbnkuJzt3cmFwcGVyLmFwcGVuZChub3RlKTt9CiAgICAgICAgICAgICAgY29uc3QgbGlzdD1kb2N1bWVudC5jcmVhdGVFbGVt",
      "ZW50KCdvbCcpO3BsYW4uZm9yRWFjaCgoc2xvdCxpbmRleCk9Pmxpc3QuYXBwZW5kKHNsb3RJdGVtKHNsb3QsKHNsb3Quc2VyaWVzUG9zaXRpb258fGluZGV4KzEpLTEscGxhbixpbmRleCwoKT0+cmVuZGVyUGxhbih0cnVlKSkpKTsKICAgICAgICAgICAgICBpZihwbGFuLmxlbmd0aDxzZXJpZXNDb3VudCl7CiAgICAgICAgICAgICAgICBjb25zdCBhZGQ9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnYnV0dG9uJyk7YWRkLnR5cGU9J2J1dHRvbic7YWRkLmNsYXNzTmFtZT0nYWx0ZXJuYXRpdmUtYnRuJzthZGQudGV4dENvbnRlbnQ9J1DFmWlkYXQgdGVybcOtbic7CiAgICAgICAgICAgICAgICBjb25zdCBvcHRpb25zPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3VsJyk7b3B0aW9ucy5jbGFzc05hbWU9J2FsdGVybmF0aXZlLW9wdGlvbnMnO29wdGlvbnMuaGlkZGVuPXRydWU7CiAgICAgICAgICAgICAgICBhZGQub25jbGljaz1hc3luYygpPT57CiAgICAgICAgICAgICAgICAgIGlmKG5hdmlnYXRpbmd8fHNlYXJjaGluZylyZXR1cm47CiAgICAgICAgICAgICAgICAgIG5hdmlnYXRpbmc9dHJ1ZTtyZW5kZXIoKTthZGQuZGlzYWJsZWQ9dHJ1ZTtvcHRpb25zLmhpZGRlbj1mYWxzZTtvcHRpb25zLnJlcGxhY2VDaGlsZHJlbigpOwogICAgICAgICAgICAgICAgICBjb25zdCBub3RlPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2xpJyk7bm90ZS50ZXh0Q29udGVudD0nT3bEm8WZdWppIG1vxb5ub3N0aSBwcm8gZG9wbG7Em27DrSBzw6lyaWXigKYnO29wdGlvbnMu",
      "YXBwZW5kKG5vdGUpOwogICAgICAgICAgICAgICAgICBjb25zdCBjaGFuZ2VzPXN0YXRlLmNoYW5nZXMscGxhblJldmlzaW9uPXJldmlzaW9uT2YocGxhbiksYWJvcnQ9bmV3IEFib3J0Q29udHJvbGxlcigpLHRpbWVyPXNldFRpbWVvdXQoKCk9PmFib3J0LmFib3J0KCksVElNRU9VVFMuc2VhcmNoKTsKICAgICAgICAgICAgICAgICAgY29uc3QgY2hlY2tBZGQ9KCk9PntpZihhYm9ydC5zaWduYWwuYWJvcnRlZHx8Y2hhbmdlcyE9PXN0YXRlLmNoYW5nZXMpdGhyb3cgRXJyb3IoJ0thbGVuZMOhxZkgc2Ugem3Em25pbCBuZWJvIHZ5cHLFoWVsIMSNYXMuIFprdXN0ZSBkb3BsbsSbbsOtIHpub3Z1LicpO307CiAgICAgICAgICAgICAgICAgIHRyeXsKICAgICAgICAgICAgICAgICAgICBjb25zdCBhdXRoPXtoZWFkZXJzOm5ldyBIZWFkZXJzKHN0YXRlLnRyYW5zcG9ydC5oZWFkZXJzKSxjcmVkZW50aWFsczpzdGF0ZS50cmFuc3BvcnQuY3JlZGVudGlhbHN9OwogICAgICAgICAgICAgICAgICAgIGNvbnN0IGxhdGVzdD1hcnJheU9mKGF3YWl0IHJlYWRBcGkoJ2h0dHBzOi8vYXBpLmZ5emlvbi5jei92MS9jYWxlbmRhci11c2Vycy9yZXNvdXJjZXMvJyxhdXRoLGFib3J0LnNpZ25hbCkpO2NoZWNrQWRkKCk7CiAgICAgICAgICAgICAgICAgICAgY29uc3QgYWxsb3dlZD1uZXcgU2V0KG1hdGNoZXMubWFwKHI9PnIuaWQpKTsKICAgICAgICAgICAgICAgICAgICBjb25zdCBlbGlnaWJsZT1sYXRlc3QuZmlsdGVyKHI9PmFsbG93ZWQuaGFzKHIuaWQpJiYhcGVybWFu",
      "ZW50bHlIaWRkZW4uaGFzKHIuaWQpJiYoIXNlcmllc1NpbmdsZXx8ci5pZD09PXBsYW5SZXNvdXJjZSkpOwogICAgICAgICAgICAgICAgICAgIGlmKCFlbGlnaWJsZS5sZW5ndGgpdGhyb3cgRXJyb3IoJ8W9w6FkbsO9IHBvdm9sZW7DvSB0ZXJhcGV1dCBwcm8gZG9wbG7Em27DrS4nKTsKICAgICAgICAgICAgICAgICAgICBjb25zdCBmcmVzaD1hd2FpdCBsb2FkUmFuZ2Uoe2RhdGUsZGF5cyxyZXNvdXJjZUlkOmVsaWdpYmxlLm1hcChyPT5yLmlkKSxjaGVjazpjaGVja0FkZCxwcm9ncmVzczooKT0+e30sZ2V0RXZlbnRzOihjaHVuayxpZHMpPT57CiAgICAgICAgICAgICAgICAgICAgICBjb25zdCB1cmw9bmV3IFVSTCgnaHR0cHM6Ly9hcGkuZnl6aW9uLmN6L3YxL2NhbGVuZGFyLXVzZXJzL2V2ZW50cy8nKTt1cmwuc2VhcmNoUGFyYW1zLnNldCgnc3RhcnQnLG5ldyBEYXRlKGNodW5rLmZyb20pLnRvSVNPU3RyaW5nKCkpO3VybC5zZWFyY2hQYXJhbXMuc2V0KCdlbmQnLG5ldyBEYXRlKGNodW5rLnRvKS50b0lTT1N0cmluZygpKTtmb3IoY29uc3QgaWQgb2YgaWRzKXVybC5zZWFyY2hQYXJhbXMuYXBwZW5kKCd1c2VyX2lkcycsaWQpOwogICAgICAgICAgICAgICAgICAgICAgcmV0dXJuIHJlYWRBcGkodXJsLGF1dGgsYWJvcnQuc2lnbmFsKTsKICAgICAgICAgICAgICAgICAgICB9fSk7Y2hlY2tBZGQoKTsKICAgICAgICAgICAgICAgICAgICBjb25zdCBmcmVlPWZpbmRBbGxTbG90cyh7cmVzb3VyY2VzOmVsaWdpYmxlLGV2ZW50czpmcmVzaC5ldmVudHMs",
      "ZnJvbTpmcmVzaC5mcm9tLHRvOmZyZXNoLnRvLGR1cmF0aW9uLHBhdGllbnRQcmVmZXJlbmNlcyxpbmNsdWRlT3ZlcnRpbWU6cHJlZmVyZW5jZXMuaW5jbHVkZU92ZXJ0aW1lLGJsb2NraW5nOnByZWZlcmVuY2VzLGxpbWl0Ok1hdGgubWF4KDIwMDAwLDIwMDAwKmVsaWdpYmxlLmxlbmd0aCl9KTsKICAgICAgICAgICAgICAgICAgICBpZihmcmVlLm1vcmUpdGhyb3cgRXJyb3IoJ01vxb5ub3N0w60gamUgcMWZw61sacWhIG1ub2hvLiBaa3JhxaV0ZSByb3pzYWggaGxlZMOhbsOtLicpOwogICAgICAgICAgICAgICAgICAgIGNvbnN0IGZvdW5kPXNlcmllc0FkZGl0aW9ucyhmcmVlLnNsb3RzLHBsYW4sc2VyaWVzQ291bnQsZmlyc3RCZWZvcmUpLnNsaWNlKDAsMTIpOwogICAgICAgICAgICAgICAgICAgIG9wdGlvbnMucmVwbGFjZUNoaWxkcmVuKCk7CiAgICAgICAgICAgICAgICAgICAgaWYoIWZvdW5kLmxlbmd0aCl7bm90ZS50ZXh0Q29udGVudD0nUG8gcG9zbGVkbsOtbSB0ZXJtw61udSBzw6lyaWUgbmVuw60gdiByb3pzYWh1IGhsZWTDoW7DrSB2aG9kbsO9IHRlcm3DrW4gcG9kbGUgbW/Fvm5vc3TDrSBwYWNpZW50YSBhIHMgYWxlc3BvxYggamVkbsOtbSBjZWzDvW0gdm9sbsO9bSBkbmVtIG1lemkgbsOhdsWhdMSbdmFtaS4gUHJvIHBvemTEm2rFocOtIHRlcm3DrW55IHp2xJt0xaFldGUgcm96c2FoIGEgc3B1c8WldGUgbm92w6kgaGxlZMOhbsOtLic7b3B0aW9ucy5hcHBlbmQobm90ZSk7fQogICAgICAgICAgICAgICAgICAgIGZvcihjb25zdCBjYW5k",
      "aWRhdGUgb2YgZm91bmQpewogICAgICAgICAgICAgICAgICAgICAgY29uc3QgaXRlbT1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdsaScpLGNob29zZT1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdidXR0b24nKTtjaG9vc2UudHlwZT0nYnV0dG9uJztjaG9vc2UuY2xhc3NOYW1lPSdhbHRlcm5hdGl2ZS1jaG9pY2UnOwogICAgICAgICAgICAgICAgICAgICAgY2hvb3NlLnRleHRDb250ZW50PWBQxZlpZGF0ICR7Y2FuZGlkYXRlLnNlcmllc1Bvc2l0aW9ufS46ICR7ZGF0ZUZtdC5mb3JtYXQoY2FuZGlkYXRlLnN0YXJ0KX0gwrcgJHt0aW1lRm10LmZvcm1hdChjYW5kaWRhdGUuc3RhcnQpfeKAkyR7dGltZUZtdC5mb3JtYXQoY2FuZGlkYXRlLmVuZCl9IMK3ICR7Y2FuZGlkYXRlLnRpdGxlfWA7CiAgICAgICAgICAgICAgICAgICAgICBjaG9vc2Uub25jbGljaz0oKT0+ewogICAgICAgICAgICAgICAgICAgICAgICBpZihuYXZpZ2F0aW5nfHxzZWFyY2hpbmcpcmV0dXJuOwogICAgICAgICAgICAgICAgICAgICAgICBpZihjYW5kaWRhdGUuc3RhcnQ8RGF0ZS5ub3coKXx8RGF0ZS5ub3coKS1mcmVzaC5sb2FkZWQ+PU1BWF9BR0V8fGNoYW5nZXMhPT1zdGF0ZS5jaGFuZ2VzfHxyZXZpc2lvbk9mKHBsYW4pIT09cGxhblJldmlzaW9uKXtub3RlLnRleHRDb250ZW50PSdEYXRhIHplc3TDoXJsYSBuZWJvIHNlIHptxJtuaWwga2FsZW5kw6HFmS4gS2xpa27Em3RlIHpub3Z1IG5hIFDFmWlkYXQgdGVybcOtbi4nO29wdGlvbnMucHJlcGVuZChub3RlKTtyZXR1cm47fQog",
      "ICAgICAgICAgICAgICAgICAgICAgICBpZighc2VyaWVzQWRkaXRpb25zKFtjYW5kaWRhdGVdLHBsYW4sc2VyaWVzQ291bnQsZmlyc3RCZWZvcmUpLnNvbWUocz0+cy5zZXJpZXNQb3NpdGlvbj09PWNhbmRpZGF0ZS5zZXJpZXNQb3NpdGlvbikpcmV0dXJuOwogICAgICAgICAgICAgICAgICAgICAgICBwbGFuLnB1c2goY2FuZGlkYXRlKTtwbGFuLnNvcnQoKGEsYik9PmEuc3RhcnQtYi5zdGFydCk7cGxhbi5mb3JFYWNoKChzbG90LGluZGV4KT0+e3Nsb3Quc2VyaWVzUG9zaXRpb249aW5kZXgrMTt9KTt0b3VjaFBsYW4ocGxhbik7cmVuZGVyUGxhbih0cnVlKTsKICAgICAgICAgICAgICAgICAgICAgICAgZWwoJ25hdmlnYXRpb24nKS50ZXh0Q29udGVudD0nVGVybcOtbiBwxZlpZMOhbiBkbyBuw6F2cmh1IHPDqXJpZS4gWmF0w61tIG5lbsOtIHJlemVydm92YW7DvS4nOwogICAgICAgICAgICAgICAgICAgICAgfTsKICAgICAgICAgICAgICAgICAgICAgIGl0ZW0uYXBwZW5kKGNob29zZSk7b3B0aW9ucy5hcHBlbmQoaXRlbSk7CiAgICAgICAgICAgICAgICAgICAgfQogICAgICAgICAgICAgICAgICB9Y2F0Y2goZSl7b3B0aW9ucy5yZXBsYWNlQ2hpbGRyZW4oKTtub3RlLnRleHRDb250ZW50PSdEb3BsbsSbbsOtIG5lbHplIG92xJvFmWl0OiAnK2UubWVzc2FnZTtvcHRpb25zLmFwcGVuZChub3RlKTt9CiAgICAgICAgICAgICAgICAgIGZpbmFsbHl7Y2xlYXJUaW1lb3V0KHRpbWVyKTtuYXZpZ2F0aW5nPWZhbHNlO2FkZC5kaXNhYmxlZD1mYWxzZTtyZW5k",
      "ZXIoKTt9CiAgICAgICAgICAgICAgICB9OwogICAgICAgICAgICAgICAgd3JhcHBlci5hcHBlbmQoYWRkKTt3cmFwcGVyLmFwcGVuZChvcHRpb25zKTsKICAgICAgICAgICAgICB9CiAgICAgICAgICAgICAgd3JhcHBlci5hcHBlbmQobGlzdCk7CiAgICAgICAgICAgICAgaWYoZWRpdGVkKXsKICAgICAgICAgICAgICAgIGNvbnN0IGNvbXBsZXRlPWRpc3BsYXllZFBsYW5zLmZpbHRlcihwPT5wbGFuU3RhdHVzZXMuZ2V0KHApKCkuY29tcGxldGUpLmxlbmd0aDsKICAgICAgICAgICAgICAgIGVsKCdtZXNzYWdlJykudGV4dENvbnRlbnQ9YE7DoXZyaHkgcnXEjW7EmyB1cHJhdmVueSDCtyBrb21wbGV0bsOtIHPDqXJpZTogJHtjb21wbGV0ZX0sIG5lw7pwbG7DqTogJHtkaXNwbGF5ZWRQbGFucy5sZW5ndGgtY29tcGxldGV9LiBPZGVicmFuw6kgdGVybcOtbnkgc2UgYXV0b21hdGlja3kgbmVkb3BsxYh1asOtLmA7CiAgICAgICAgICAgICAgfQogICAgICAgICAgICB9OwogICAgICAgICAgICByZW5kZXJQbGFuKCk7ZWwoJ3Jlc3VsdHMnKS5hcHBlbmQod3JhcHBlcik7CiAgICAgICAgICB9CiAgICAgICAgfWVsc2V7CiAgICAgICAgICBjb25zdCBkYXlGbXQ9bmV3IEludGwuRGF0ZVRpbWVGb3JtYXQoJ2NzLUNaJyx7dGltZVpvbmU6Wk9ORSx3ZWVrZGF5Oidsb25nJyxkYXk6J251bWVyaWMnLG1vbnRoOidudW1lcmljJyx5ZWFyOidudW1lcmljJ30pOwogICAgICAgICAgZm9yKGNvbnN0IGdyb3VwIG9mIGdyb3VwU2xvdHNCeURheShyZXN1bHQuc2xvdHMpKXsK",
      "ICAgICAgICAgICAgY29uc3Qgd3JhcHBlcj1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdsaScpO3dyYXBwZXIuY2xhc3NOYW1lPSdkYXktZ3JvdXAnOwogICAgICAgICAgICBjb25zdCBkZXRhaWxzPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2RldGFpbHMnKTtkZXRhaWxzLmNsYXNzTmFtZT0nZGF5LXJlc3VsdCc7CiAgICAgICAgICAgIGNvbnN0IHN1bW1hcnk9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnc3VtbWFyeScpLGhlYWRpbmc9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnc3BhbicpO2hlYWRpbmcuY2xhc3NOYW1lPSdkYXktdGl0bGUnOwogICAgICAgICAgICBjb25zdCBsYWJlbD1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdzcGFuJyksY2hldnJvbj1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdzcGFuJyk7Y2hldnJvbi5jbGFzc05hbWU9J2RheS1jaGV2cm9uJztjaGV2cm9uLnRleHRDb250ZW50PSfilrYnO2NoZXZyb24uc2V0QXR0cmlidXRlKCdhcmlhLWhpZGRlbicsJ3RydWUnKTsKICAgICAgICAgICAgY29uc3QgZGF5PWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3N0cm9uZycpO2RheS50ZXh0Q29udGVudD1kYXlGbXQuZm9ybWF0KGdyb3VwLnNsb3RzWzBdLnN0YXJ0KTtsYWJlbC5hcHBlbmQoY2hldnJvbik7bGFiZWwuYXBwZW5kKGRheSk7CiAgICAgICAgICAgIGNvbnN0IGNvdW50PWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3NwYW4nKTtjb3VudC5jbGFzc05hbWU9J2RheS1jb3VudCc7Y291bnQudGV4dENvbnRlbnQ9YE1vxb5ub3N0aTogJHtn",
      "cm91cC5zbG90cy5sZW5ndGh9YDsKICAgICAgICAgICAgaGVhZGluZy5hcHBlbmQobGFiZWwpO2hlYWRpbmcuYXBwZW5kKGNvdW50KTsKICAgICAgICAgICAgY29uc3QgcHJldmlldz1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdzcGFuJyk7cHJldmlldy5jbGFzc05hbWU9J2RheS1wcmV2aWV3JzsKICAgICAgICAgICAgcHJldmlldy50ZXh0Q29udGVudD1ncm91cC5wcmV2aWV3Lm1hcCh0PT50aW1lRm10LmZvcm1hdCh0KSkuam9pbignIMK3ICcpKyhncm91cC5tb3JlVGltZXM/YCDCtyArJHtncm91cC5tb3JlVGltZXN9IGRhbMWhw61jaCDEjWFzxa9gOicnKSsoZ3JvdXAudGhlcmFwaXN0Q291bnQ+MT9gIMK3IFRlcmFwZXV0aTogJHtncm91cC50aGVyYXBpc3RDb3VudH1gOicnKTsKICAgICAgICAgICAgc3VtbWFyeS5hcHBlbmQoaGVhZGluZyk7c3VtbWFyeS5hcHBlbmQocHJldmlldyk7ZGV0YWlscy5hcHBlbmQoc3VtbWFyeSk7CiAgICAgICAgICAgIGxldCBwb3B1bGF0ZWQ9ZmFsc2U7CiAgICAgICAgICAgIGRldGFpbHMub250b2dnbGU9KCk9PnsKICAgICAgICAgICAgICBpZighZGV0YWlscy5vcGVufHxwb3B1bGF0ZWQpcmV0dXJuOwogICAgICAgICAgICAgIGNvbnN0IGxpc3Q9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgndWwnKTtsaXN0LmNsYXNzTmFtZT0nZGF5LW9wdGlvbnMnOwogICAgICAgICAgICAgIGZvcihjb25zdCBzbG90IG9mIGdyb3VwLnNsb3RzKWxpc3QuYXBwZW5kKHNsb3RJdGVtKHNsb3QpKTsKICAgICAgICAgICAgICBkZXRhaWxz",
      "LmFwcGVuZChsaXN0KTtwb3B1bGF0ZWQ9dHJ1ZTsKICAgICAgICAgICAgfTsKICAgICAgICAgICAgd3JhcHBlci5hcHBlbmQoZGV0YWlscyk7ZWwoJ3Jlc3VsdHMnKS5hcHBlbmQod3JhcHBlcik7CiAgICAgICAgICB9CiAgICAgICAgfQogICAgICAgIGNvbnN0IGRhdGVGbXRGdWxsID0gbmV3IEludGwuRGF0ZVRpbWVGb3JtYXQoJ2NzLUNaJywgeyB0aW1lWm9uZTogWk9ORSwgZGF0ZVN0eWxlOiAnc2hvcnQnIH0pOwogICAgICAgIGNvbnN0IHJhbmdlVGV4dCA9IGAke2RhdGVGbXRGdWxsLmZvcm1hdChiYXRjaC5mcm9tKX3igJMke2RhdGVGbXRGdWxsLmZvcm1hdChsb2NhbE1zKGFkZERheXMoZGF0ZSwgZGF5cyAtIDEpLCAnMTI6MDA6MDAnKSl9YDsKICAgICAgICBlbCgnbWVzc2FnZScpLnRleHRDb250ZW50ID0gYCR7cmFuZ2VUZXh0fSDCtyAke2RheXN9IGRuw60gb3bEm8WZZW5vLiAke2ZpcnN0QmVmb3JlPT09SW5maW5pdHk/Jyc6YFBydm7DrSBuw6F2xaF0xJt2YSBkbyA0MCBkbsOtIG9kIHZ5c3RhdmVuw60gRlQgcG91a2F6dSAoJHtlbCgndm91Y2hlci1pc3N1ZWQnKS52YWx1ZX0pLiBgfWAgKyAoc2VyaWVzRW5hYmxlZD8KICAgICAgICAgIChzZXJpZXNSZXN1bHQucGxhbnMubGVuZ3RoP2BOYWxlemVubyAke3Nlcmllc1Jlc3VsdC5wbGFucy5sZW5ndGh9IG7DoXZyaMWvIGtvbXBsZXRuw60gc8OpcmllIHBvICR7c2VyaWVzQ291bnR9IHRlcm3DrW5lY2guIE1lemkgbsOhdsWhdMSbdmFtaSBhbGVzcG/FiCBqZWRlbiBjZWzDvSB2b2xuw70gZGVu",
      "LiBLbGlrbnV0w60gcG91emUgb3RldsWZZSBrYWxlbmTDocWZLmA6CiAgICAgICAgICAgIGBLb21wbGV0bsOtIHPDqXJpZSBuZW5hbGV6ZW5hLiBab2JyYXp1amkgJHtzZXJpZXNSZXN1bHQucGFydGlhbFBsYW5zLmxlbmd0aH0gbmXDunBsbsO9Y2ggdmFyaWFudDsgbmVqbGVwxaHDrSBtw6EgJHtzZXJpZXNSZXN1bHQuYXZhaWxhYmxlQ291bnR9LyR7c2VyaWVzQ291bnR9IHRlcm3DrW7FryR7c2VyaWVzU2luZ2xlPycgdSBqZWRub2hvIHRlcmFwZXV0YSc6Jyd9LiBNZXppIG7DoXbFoXTEm3ZhbWkgYWxlc3BvxYggamVkZW4gY2Vsw70gdm9sbsO9IGRlbi4gWnbEm3TFoWV0ZSByb3pzYWggbmVibyB1cHJhdnRlIHphZMOhbsOtLmApOgogICAgICAgICAgKHJlc3VsdC5zbG90cy5sZW5ndGggPwogICAgICAgICAgYCR7cmVzdWx0LnNsb3RzLmxlbmd0aH0gbW/Fvm5vc3TDrSR7cmVzdWx0Lm1vcmUgPyAnICh6b2JyYXplbm8gcHJ2bsOtY2ggMTAgMDAwKScgOiAnJ30uIEtsaWtudXTDrW0gbmEgZGVuIHJvemJhbMOtdGUgxI1hc3kuIFDFmWVkIHBvdcW+aXTDrW0gcG9yb3ZuZWp0ZSBzIGthbGVuZMOhxZllbS5gIDogJ05lYnlsIG5hbGV6ZW4gdm9sbsO9IHRlcm3DrW4uJykpOwogICAgICB9IGNhdGNoIChlKSB7CiAgICAgICAgY2xlYXIoKTsgcmVzdWx0TG9hZGVkID0gbnVsbDsKICAgICAgICBlbCgnbWVzc2FnZScpLnRleHRDb250ZW50ID0gYEhsZWTDoW7DrSB6YXN0YXZlbm86ICR7c2lnbmFsLmFib3J0ZWQgPyAnWnJ1xaFlbm8sIHZ5cHLFoWVsIMSNYXMg",
      "bmHEjcOtdMOhbsOtIG5lYm8gc2Ugem3Em25pbCBrYWxlbmTDocWZLiBTcHVzxaV0ZSBobGVkw6Fuw60gem5vdnUuJyA6IGUubWVzc2FnZX1gOwogICAgICB9IGZpbmFsbHkgeyBjbGVhclRpbWVvdXQodGltZW91dCk7IHNlYXJjaGluZyA9IGZhbHNlOyBjb250cm9sbGVyID0gbnVsbDsgcmVuZGVyKCk7IH0KICAgIH07CiAgICBjb25zdCBkcmFmdEtleT0oKT0+ICdmeXppb24tcGx1cy1zZWFyY2gtZHJhZnQtdjE6JysgKHBhdGllbnRDYXJkS2V5KGxvY2F0aW9uLnBhdGhuYW1lKXx8J2NhbGVuZGFyJyk7CiAgICBmdW5jdGlvbiB2YWxpZGF0ZVNlYXJjaERyYWZ0KGRyYWZ0KXsKICAgICAgaWYoIWRyYWZ0fHxkcmFmdC5zY2hlbWEhPT0xfHx0eXBlb2YgZHJhZnQuc2VsZWN0ZWQhPT0nc3RyaW5nJ3x8IWRyYWZ0LnNlbGVjdGVkfHwhQXJyYXkuaXNBcnJheShkcmFmdC5leGNsdWRlZCl8fGRyYWZ0LmV4Y2x1ZGVkLmxlbmd0aD4xMDAwfHxkcmFmdC5leGNsdWRlZC5zb21lKGlkPT50eXBlb2YgaWQhPT0nc3RyaW5nJ3x8IWlkKSl0aHJvdyBFcnJvcignVWxvxb5lbsOpIHphZMOhbsOtIG5lbsOtIHBsYXRuw6kuJyk7CiAgICAgIGNvbnN0IHZhbGlkRGF0ZT1kYXRlPT50eXBlb2YgZGF0ZT09PSdzdHJpbmcnJiYvXlxkezR9LVxkezJ9LVxkezJ9JC8udGVzdChkYXRlKSYmTnVtYmVyLmlzRmluaXRlKERhdGUucGFyc2UoZGF0ZSsnVDEyOjAwOjAwWicpKSYmbmV3IERhdGUoZGF0ZSsnVDEyOjAwOjAwWicpLnRvSVNPU3RyaW5nKCkuc2xpY2UoMCwxMCk9PT1kYXRl",
      "OwogICAgICBpZighdmFsaWREYXRlKGRyYWZ0LmZyb20pfHx0eXBlb2YgZHJhZnQudm91Y2hlciE9PSdzdHJpbmcnfHxkcmFmdC52b3VjaGVyIT09JycmJiF2YWxpZERhdGUoZHJhZnQudm91Y2hlcikpdGhyb3cgRXJyb3IoJ1Vsb8W+ZW7DqSB6YWTDoW7DrSBvYnNhaHVqZSBuZXBsYXRuw6kgZGF0dW0uJyk7CiAgICAgIGNvbnN0IHNldHRpbmdzPXZhbGlkYXRlUHJlZmVyZW5jZXMoZHJhZnQuc2V0dGluZ3MpOwogICAgICBjb25zdCBwYXRpZW50PXZhbGlkYXRlUGF0aWVudFByZWZlcmVuY2VzKGRyYWZ0LnBhdGllbnQpOwogICAgICByZXR1cm4gey4uLmRyYWZ0LHNldHRpbmdzLHBhdGllbnR9OwogICAgfQogICAgZnVuY3Rpb24gcmVtZW1iZXJTZWFyY2hEcmFmdCgpewogICAgICB0cnl7CiAgICAgICAgY29uc3QgZHJhZnQ9dmFsaWRhdGVTZWFyY2hEcmFmdCh7c2NoZW1hOjEsc2VsZWN0ZWQ6ZWwoJ3RoZXJhcGlzdCcpLnZhbHVlfHxyZW1lbWJlcmVkVGhlcmFwaXN0LGV4Y2x1ZGVkOlsuLi5leGNsdWRlZF0sZnJvbTplbCgnZnJvbScpLnZhbHVlLHZvdWNoZXI6ZWwoJ3ZvdWNoZXItaXNzdWVkJykudmFsdWUsCiAgICAgICAgICBzZXR0aW5nczp7ZHVyYXRpb246TnVtYmVyKGVsKCdkdXJhdGlvbicpLnZhbHVlKSxkYXlzOk51bWJlcihlbCgnZGF5cycpLnZhbHVlKSxzZXJpZXNNb2R1bGU6cHJlZmVyZW5jZXMuc2VyaWVzTW9kdWxlLGluY2x1ZGVPdmVydGltZTpwcmVmZXJlbmNlcy5pbmNsdWRlT3ZlcnRpbWUsZmlyc3RXaXRoaW40MDplbCgnZmlyc3Qt",
      "d2l0aGluNDAnKS5jaGVja2VkLHNlcmllc0NvdW50Ok51bWJlcihlbCgnc2VyaWVzLWNvdW50JykudmFsdWUpLHNlcmllc1NpbmdsZTplbCgnc2VyaWVzLXNpbmdsZScpLmNoZWNrZWR9LHBhdGllbnQ6cmVhZFBhdGllbnRQcmVmZXJlbmNlcygpfSk7CiAgICAgICAgc2Vzc2lvblN0b3JhZ2Uuc2V0SXRlbShkcmFmdEtleSgpLEpTT04uc3RyaW5naWZ5KGRyYWZ0KSk7CiAgICAgIH1jYXRjaChfKXsvKiBCxJtoZW0gcm96ZXBzYW7DqWhvIG5lYm8gbmVwbGF0bsOpaG8gdnN0dXB1IHphY2hvdmF0IHBvc2xlZG7DrSBwbGF0bsOpIHphZMOhbsOtLiAqL30KICAgIH0KICAgIGVsKCdyZXN0b3JlLXNlYXJjaCcpLm9uY2xpY2s9KCk9PnsKICAgICAgaWYoc2VhcmNoaW5nfHxuYXZpZ2F0aW5nKXJldHVybjsKICAgICAgdHJ5ewogICAgICAgIGNvbnN0IHJhdz1zZXNzaW9uU3RvcmFnZS5nZXRJdGVtKGRyYWZ0S2V5KCkpOwogICAgICAgIGlmKCFyYXcpe2VsKCduYXZpZ2F0aW9uJykudGV4dENvbnRlbnQ9J1BybyB0dXRvIGthcnR1IHphdMOtbSBuZW7DrSB1bG/FvmVuw6kgemFkw6Fuw60uIE5hc3RhdnRlIGhsZWTDoW7DrTsgw7pkYWplIHNlIHVjaG92YWrDrSBwcm8gb2Jub3ZlbsOtIHBvIHJlZnJlc2hpLic7cmV0dXJuO30KICAgICAgICBjb25zdCBkcmFmdD12YWxpZGF0ZVNlYXJjaERyYWZ0KEpTT04ucGFyc2UocmF3KSk7CiAgICAgICAgaWYoIXN0YXRlLnJlc291cmNlcyl0aHJvdyBFcnJvcignTmVqcHJ2ZSBvdGV2xZlldGUga2FsZW5kw6HFmSBhIG5hxI10",
      "xJt0ZSB0ZXJhcGV1dHkuJyk7CiAgICAgICAgaWYoZHJhZnQuc2VsZWN0ZWQhPT0nX19hbGxfXycmJighc3RhdGUucmVzb3VyY2VzLnNvbWUocj0+ci5pZD09PWRyYWZ0LnNlbGVjdGVkKXx8cGVybWFuZW50bHlIaWRkZW4uaGFzKGRyYWZ0LnNlbGVjdGVkKSkpdGhyb3cgRXJyb3IoJ1DFr3ZvZG7DrSB0ZXJhcGV1dCBuZW7DrSBkb3N0dXBuw70uIFprb250cm9sdWp0ZSBzZXpuYW0gdGVyYXBldXTFry4nKTsKICAgICAgICBjb25zdCBrZXlzPVsnZHVyYXRpb24nLCdkYXlzJywnc2VyaWVzTW9kdWxlJywnaW5jbHVkZU92ZXJ0aW1lJywnZmlyc3RXaXRoaW40MCcsJ3Nlcmllc0NvdW50Jywnc2VyaWVzU2luZ2xlJ107CiAgICAgICAgcHJlZmVyZW5jZXM9dmFsaWRhdGVQcmVmZXJlbmNlcyh7Li4ucHJlZmVyZW5jZXMsLi4uT2JqZWN0LmZyb21FbnRyaWVzKGtleXMubWFwKGtleT0+W2tleSxkcmFmdC5zZXR0aW5nc1trZXldXSkpfSk7CiAgICAgICAgZXhjbHVkZWQuY2xlYXIoKTtkcmFmdC5leGNsdWRlZC5mb3JFYWNoKGlkPT5leGNsdWRlZC5hZGQoaWQpKTtyZW1lbWJlcmVkVGhlcmFwaXN0PWRyYWZ0LnNlbGVjdGVkO3NlbGVjdGlvbktleT1udWxsOwogICAgICAgIHN5bmNQcmVmZXJlbmNlQ29udHJvbHMoKTtlbCgnZHVyYXRpb24nKS52YWx1ZT1TdHJpbmcoZHJhZnQuc2V0dGluZ3MuZHVyYXRpb24pO2VsKCdmcm9tJykudmFsdWU9ZHJhZnQuZnJvbTtlbCgndm91Y2hlci1pc3N1ZWQnKS52YWx1ZT1kcmFmdC52b3VjaGVyOwogICAgICAgIHZvdWNoZXJQ",
      "YXRpZW50SWQ9cGF0aWVudENhcmRLZXkobG9jYXRpb24ucGF0aG5hbWUpOwogICAgICAgIGZvcihjb25zdCBbZGF5LGlucHV0XSBvZiBwYXRpZW50RGF5cylpbnB1dC5jaGVja2VkPWRyYWZ0LnBhdGllbnQuZGF5cy5pbmNsdWRlcyhkYXkpOwogICAgICAgIGVsKCdwYXRpZW50LWZyb20nKS52YWx1ZT1kcmFmdC5wYXRpZW50LmZyb207ZWwoJ3BhdGllbnQtdG8nKS52YWx1ZT1kcmFmdC5wYXRpZW50LnRvOwogICAgICAgIGNsZWFyKCk7cmVzdWx0TG9hZGVkPW51bGw7cmVuZGVyKCk7ZWwoJ3RoZXJhcGlzdCcpLnZhbHVlPWRyYWZ0LnNlbGVjdGVkO3JlbmRlcigpO3NhdmVUaGVyYXBpc3RTZWxlY3Rpb24oKTtwZXJzaXN0UHJlZmVyZW5jZXMoKTsKICAgICAgICBlbCgnbmF2aWdhdGlvbicpLnRleHRDb250ZW50PSdQb3NsZWRuw60gbmFzdGF2ZW7DoSBkYXRhIG9ibm92ZW5hLiBLbGlrbsSbdGUgbmEgTmFqw610IHRlcm3DrW55IHBybyBha3R1w6FsbsOtIGRvc3R1cG5vc3QuJzsKICAgICAgfWNhdGNoKGUpe2VsKCduYXZpZ2F0aW9uJykudGV4dENvbnRlbnQ9J1phZMOhbsOtIG5lbHplIG9ibm92aXQ6ICcrZS5tZXNzYWdlO30KICAgIH07CiAgICBjb25zdCBkcmFmdElucHV0cz1uZXcgU2V0KFsndGhlcmFwaXN0JywnZHVyYXRpb24nLCdmcm9tJywnZGF5cycsJ2ZpcnN0LXdpdGhpbjQwJywndm91Y2hlci1pc3N1ZWQnLCdzZXJpZXMtY291bnQnLCdzZXJpZXMtc2luZ2xlJywncGF0aWVudC1mcm9tJywncGF0aWVudC10bycsJ3BsdXMtc2VyaWVzTW9kdWxl",
      "JywncGx1cy1pbmNsdWRlT3ZlcnRpbWUnLCdwbHVzLWR1cmF0aW9uJ10pOwogICAgY29uc3QgcmVtZW1iZXJEcmFmdEV2ZW50PWU9PntpZihkcmFmdElucHV0cy5oYXMoZS50YXJnZXQuaWQpfHxbLi4ucGF0aWVudERheXMudmFsdWVzKCldLmluY2x1ZGVzKGUudGFyZ2V0KSlyZW1lbWJlclNlYXJjaERyYWZ0KCk7fTsKICAgIGZvcihjb25zdCBzdXJmYWNlIG9mIFtyb290LHNldHRpbmdzUm9vdF0pZm9yKGNvbnN0IHR5cGUgb2YgWydpbnB1dCcsJ2NoYW5nZSddKXN1cmZhY2UuYWRkRXZlbnRMaXN0ZW5lcih0eXBlLHJlbWVtYmVyRHJhZnRFdmVudCk7CiAgICBmb3IoY29uc3QgaWQgb2YgWydzZWxlY3QtYWxsJywnc2VsZWN0LW5vbmUnXSllbChpZCkuYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLHJlbWVtYmVyU2VhcmNoRHJhZnQpOwogICAgZWwoJ3RoZXJhcGlzdC1saXN0JykuYWRkRXZlbnRMaXN0ZW5lcignY2hhbmdlJyxyZW1lbWJlclNlYXJjaERyYWZ0KTsKICAgIGVsKCdzZWFyY2gnKS5hZGRFdmVudExpc3RlbmVyKCdjbGljaycscmVtZW1iZXJTZWFyY2hEcmFmdCk7CiAgICByZW5kZXIoKTsgc2V0SW50ZXJ2YWwocmVuZGVyLCAxMDAwKTsKICB9CiAgaWYgKGRvY3VtZW50LnJlYWR5U3RhdGUgPT09ICdsb2FkaW5nJykgZG9jdW1lbnQuYWRkRXZlbnRMaXN0ZW5lcignRE9NQ29udGVudExvYWRlZCcsIG1vdW50LCB7IG9uY2U6IHRydWUgfSk7IGVsc2UgbW91bnQoKTsKfSkoKTsKCi8vIFRyZWF0bWVudCByZXBvcnQgY2xlYW51cCBhbmQgY29tcGFj",
      "dCBwcmludGluZy4gRWRpdG9yIGNsZWFudXAgZW1pdHMgdGhlCi8vIG5hdGl2ZSBpbnB1dCBldmVudDsgc2F2aW5nL3NlbmRpbmcgcmVtYWlucyBhbiBleHBsaWNpdCBhY3Rpb24gaW4gRnl6aW9uLgooKCkgPT4gewogICd1c2Ugc3RyaWN0JzsKICBpZih0eXBlb2Ygd2luZG93PT09J3VuZGVmaW5lZCd8fHdpbmRvdy5fX2Z5emlvbkNvbXBhY3RSZXBvcnRJbnN0YWxsZWQpcmV0dXJuOwogIHdpbmRvdy5fX2Z5emlvbkNvbXBhY3RSZXBvcnRJbnN0YWxsZWQ9dHJ1ZTsKICBjb25zdCBLRVk9J2Z5emlvbi1wbHVzLXJlcG9ydC1wcmludC12MScscmVjb3Jkcz1uZXcgTWFwKCk7CiAgY29uc3QgY2xlYW49dGV4dD0+U3RyaW5nKHRleHR8fCcnKS5ub3JtYWxpemUoJ05GRCcpLnJlcGxhY2UoL1tcdTAzMDAtXHUwMzZmXS9nLCcnKS50b0xvd2VyQ2FzZSgpLnJlcGxhY2UoL1xzKy9nLCcgJykudHJpbSgpOwogIGxldCBzZXR0aW5ncz17ZW5hYmxlZDp0cnVlLHNpemU6MTAuNSxjbGVhbkVkaXRvcjp0cnVlfSxtb2R1bGVDb250cm9sPW51bGwsY2xlYW51cENvbnRyb2w9bnVsbDsKICB0cnl7Y29uc3Qgc2F2ZWQ9SlNPTi5wYXJzZShsb2NhbFN0b3JhZ2UuZ2V0SXRlbShLRVkpfHwnbnVsbCcpO2lmKHNhdmVkJiZ0eXBlb2Ygc2F2ZWQuZW5hYmxlZD09PSdib29sZWFuJyYmWzksOS41LDEwLDEwLjUsMTEsMTJdLmluY2x1ZGVzKHNhdmVkLnNpemUpKXNldHRpbmdzPXtlbmFibGVkOnNhdmVkLmVuYWJsZWQsc2l6ZTpzYXZlZC5zaXplLGNsZWFuRWRpdG9yOnNhdmVkLmNs",
      "ZWFuRWRpdG9yIT09ZmFsc2V9O31jYXRjaChfKXt9CiAgY29uc3QgdGV4dE9mPWJ1dHRvbj0+e2NvbnN0IGNvcHk9YnV0dG9uLmNsb25lTm9kZSh0cnVlKTtjb3B5LnF1ZXJ5U2VsZWN0b3JBbGwoJ2ksc3ZnLC5xLWljb24nKS5mb3JFYWNoKG5vZGU9Pm5vZGUucmVtb3ZlKCkpO3JldHVybiBjbGVhbihjb3B5LnRleHRDb250ZW50KTt9OwogIGZ1bmN0aW9uIHNhdmUoKXt0cnl7bG9jYWxTdG9yYWdlLnNldEl0ZW0oS0VZLEpTT04uc3RyaW5naWZ5KHNldHRpbmdzKSk7fWNhdGNoKF8pe31pZihtb2R1bGVDb250cm9sKW1vZHVsZUNvbnRyb2wuY2hlY2tlZD1zZXR0aW5ncy5lbmFibGVkO2lmKGNsZWFudXBDb250cm9sKWNsZWFudXBDb250cm9sLmNoZWNrZWQ9c2V0dGluZ3MuY2xlYW5FZGl0b3I7Zm9yKGNvbnN0IHIgb2YgcmVjb3Jkcy52YWx1ZXMoKSl7ci5lbmFibGVkLmNoZWNrZWQ9c2V0dGluZ3MuZW5hYmxlZDtyLnNpemUudmFsdWU9U3RyaW5nKHNldHRpbmdzLnNpemUpO3IuY2xlYW5lci5jaGVja2VkPXNldHRpbmdzLmNsZWFuRWRpdG9yO319CiAgZnVuY3Rpb24gcmVwb3J0TGluZXMocm9vdCl7CiAgICBjb25zdCBsaW5lcz1bXTtsZXQgcGFydHM9W107CiAgICBjb25zdCBmaW5pc2g9YnI9PntpZihwYXJ0cy5sZW5ndGgpbGluZXMucHVzaCh7cGFydHMsdGV4dDpwYXJ0cy5tYXAocGFydD0+cGFydC5ub2RlLmRhdGEuc2xpY2UocGFydC5zdGFydCxwYXJ0LmVuZCkpLmpvaW4oJycpLGJyfSk7cGFydHM9W107fTsKICAgIGNvbnN0IGJsb2NrPW5ldyBT",
      "ZXQoWydQJywnRElWJywnTEknLCdIMScsJ0gyJywnSDMnLCdINCcsJ0g1JywnSDYnLCdUUicsJ0JMT0NLUVVPVEUnLCdTRUNUSU9OJywnSEVBREVSJ10pOwogICAgZnVuY3Rpb24gdmlzaXQobm9kZSl7CiAgICAgIGlmKG5vZGUubm9kZVR5cGU9PT0zKXtsZXQgc3RhcnQ9MDtjb25zdCB2YWx1ZT1ub2RlLmRhdGE7Zm9yKGxldCBpPTA7aTw9dmFsdWUubGVuZ3RoO2krKylpZihpPT09dmFsdWUubGVuZ3RofHx2YWx1ZVtpXT09PSdcbicpe2lmKGk+c3RhcnQpcGFydHMucHVzaCh7bm9kZSxzdGFydCxlbmQ6aX0pO2lmKGk8dmFsdWUubGVuZ3RoKWZpbmlzaChudWxsKTtzdGFydD1pKzE7fXJldHVybjt9CiAgICAgIGlmKG5vZGUubm9kZVR5cGUhPT0xKXJldHVybjtpZihub2RlLnRhZ05hbWU9PT0nQlInKXtmaW5pc2gobm9kZSk7cmV0dXJuO30KICAgICAgaWYoYmxvY2suaGFzKG5vZGUudGFnTmFtZSkpZmluaXNoKG51bGwpOwogICAgICBmb3IoY29uc3QgY2hpbGQgb2Ygbm9kZS5jaGlsZE5vZGVzKXZpc2l0KGNoaWxkKTsKICAgICAgaWYoYmxvY2suaGFzKG5vZGUudGFnTmFtZSkpZmluaXNoKG51bGwpOwogICAgfQogICAgZm9yKGNvbnN0IG5vZGUgb2Ygcm9vdC5jaGlsZE5vZGVzKXZpc2l0KG5vZGUpO2ZpbmlzaChudWxsKTtyZXR1cm4gbGluZXM7CiAgfQogIGZ1bmN0aW9uIHBydW5lRW1wdHkocm9vdCl7Zm9yKGNvbnN0IG5vZGUgb2YgWy4uLnJvb3QucXVlcnlTZWxlY3RvckFsbCgncCxkaXYsc3BhbixzdHJvbmcsYixlbSxpLGxpJyldLnJldmVyc2Uo",
      "KSlpZighY2xlYW4obm9kZS50ZXh0Q29udGVudCkmJiFub2RlLnF1ZXJ5U2VsZWN0b3IoJ2ltZyxzdmcsY2FudmFzLHRhYmxlLGhyJykpbm9kZS5yZW1vdmUoKTt9CiAgZnVuY3Rpb24gcmVtb3ZlVmlzaXRTY2hlZHVsZShjb3B5KXsKICAgIGNvbnN0IGhlYWRpbmc9dGV4dD0+L14odGVybWlueSg/OiBuYXZzdGV2fCB0ZXJhcGlpfCBvc2V0cmVuaSk/fHByZWhsZWQgKD86dGVybWludXxuYXZzdGV2KXxkYXRhIG5hdnN0ZXZ8bmF2c3RldnkpWzouXT8kLy50ZXN0KGNsZWFuKHRleHQpKTsKICAgIGNvbnN0IG9ubHlEYXRlcz10ZXh0PT57CiAgICAgIGxldCB2YWx1ZT1jbGVhbih0ZXh0KTtpZighLyg/OlxkezEsMn1cLlxzKlxkezEsMn1cLnxcZHs0fS1cZHsyfS1cZHsyfSkvLnRlc3QodmFsdWUpKXJldHVybiBmYWxzZTsKICAgICAgdmFsdWU9dmFsdWUucmVwbGFjZSgvXGR7NH0tXGR7Mn0tXGR7Mn18XGR7MSwyfVwuXHMqXGR7MSwyfVwuKD86XHMqXGR7NH0pP3xcZHsxLDJ9OlxkezJ9L2csJycpLnJlcGxhY2UoL1xiKD86cG9uZGVsaXx1dGVyeXxzdHJlZGF8Y3R2cnRla3xwYXRla3xzb2JvdGF8bmVkZWxlfHBvfHV0fHN0fGN0fHBhfHNvfG5lfHZ8aG9kfGhvZGluKVxiL2csJycpOwogICAgICByZXR1cm4gL15bXHMsO3zigKLCtygpXFtcXVwt4oCT4oCUXSokLy50ZXN0KHZhbHVlKTsKICAgIH07CiAgICBjb25zdCBwcmV2aW91c0hlYWRpbmc9bm9kZT0+e2xldCBwPW5vZGUucHJldmlvdXNFbGVtZW50U2libGluZzt3aGlsZShwJiYhY2xlYW4ocC50ZXh0",
      "Q29udGVudCkmJiFwLnF1ZXJ5U2VsZWN0b3IoJ2ltZyx0YWJsZScpKXtjb25zdCBvbGQ9cDtwPXAucHJldmlvdXNFbGVtZW50U2libGluZztvbGQucmVtb3ZlKCk7fXJldHVybiBwJiZoZWFkaW5nKHAudGV4dENvbnRlbnQpP3A6bnVsbDt9OwogICAgY29uc3QgY29sdW1ucz1uZXcgU2V0KFsnZGF0dW0nLCdjYXMnLCdkYXR1bSBhIGNhcycsJ3Rlcm1pbicsJ2RhdHVtIG5hdnN0ZXZ5JywndGVybWluIG5hdnN0ZXZ5JywnZGF0dW0gb3NldHJlbmknLCdzbHV6YmEnLCd2eWtvbicsJ3RlcmFwZXV0JywnZnl6aW90ZXJhcGV1dCcsJ2RlbGthJywnZGVsa2EgbmF2c3RldnknLCdvZCcsJ2RvJ10pOwogICAgZm9yKGNvbnN0IHRhYmxlIG9mIFsuLi5jb3B5LnF1ZXJ5U2VsZWN0b3JBbGwoJ3RhYmxlJyldKXsKICAgICAgY29uc3Qgcm93PXRhYmxlLnJvd3NbMF0sbGFiZWxzPXJvdz9bLi4ucm93LmNlbGxzXS5tYXAoY2VsbD0+Y2xlYW4oY2VsbC50ZXh0Q29udGVudCkucmVwbGFjZSgvOiQvLCcnKSk6W107CiAgICAgIGlmKGxhYmVscy5sZW5ndGgmJmxhYmVscy5zb21lKGxhYmVsPT5bJ2RhdHVtJywnZGF0dW0gYSBjYXMnLCd0ZXJtaW4nLCdkYXR1bSBuYXZzdGV2eScsJ3Rlcm1pbiBuYXZzdGV2eScsJ2RhdHVtIG9zZXRyZW5pJ10uaW5jbHVkZXMobGFiZWwpKSYmbGFiZWxzLmV2ZXJ5KGxhYmVsPT5jb2x1bW5zLmhhcyhsYWJlbCkpKXtwcmV2aW91c0hlYWRpbmcodGFibGUpPy5yZW1vdmUoKTt0YWJsZS5yZW1vdmUoKTt9CiAgICB9CiAgICBmb3IoY29uc3QgbGlz",
      "dCBvZiBbLi4uY29weS5xdWVyeVNlbGVjdG9yQWxsKCd1bCxvbCcpXSlpZihwcmV2aW91c0hlYWRpbmcobGlzdCkmJlsuLi5saXN0LmNoaWxkcmVuXS5sZW5ndGgmJlsuLi5saXN0LmNoaWxkcmVuXS5ldmVyeShpdGVtPT5vbmx5RGF0ZXMoaXRlbS50ZXh0Q29udGVudCkpKXtwcmV2aW91c0hlYWRpbmcobGlzdCk/LnJlbW92ZSgpO2xpc3QucmVtb3ZlKCk7fQogICAgZm9yKGNvbnN0IG5vZGUgb2YgWy4uLmNvcHkucXVlcnlTZWxlY3RvckFsbCgncCxkaXYsaDEsaDIsaDMsaDQnKV0pewogICAgICBpZihub2RlLnF1ZXJ5U2VsZWN0b3IoJ3AsZGl2LGgxLGgyLGgzLGg0LHRhYmxlLHVsLG9sJykpY29udGludWU7CiAgICAgIGNvbnN0IG1hdGNoPS9eKHRlcm1pbnkoPzogbmF2c3RldnwgdGVyYXBpaXwgb3NldHJlbmkpP3xwcmVobGVkIHRlcm1pbnV8ZGF0YSBuYXZzdGV2KVxzKjpccyooLispJC8uZXhlYyhjbGVhbihub2RlLnRleHRDb250ZW50KSk7CiAgICAgIGlmKG1hdGNoJiZvbmx5RGF0ZXMobWF0Y2hbMl0pKW5vZGUucmVtb3ZlKCk7CiAgICB9CiAgICBjb25zdCBtb250aHM9J2xlZG5hfHVub3JhfGJyZXpuYXxkdWJuYXxrdmV0bmF8Y2Vydm5hfGNlcnZlbmNlfHNycG5hfHphcml8cmlqbmF8bGlzdG9wYWR1fHByb3NpbmNlJzsKICAgIGNvbnN0IGRhdGU9Jyg/OlxcZHs0fS1cXGR7Mn0tXFxkezJ9fFxcZHsxLDJ9XFwuXFxzKig/OicrbW9udGhzKycpXFxzK1xcZHs0fXxcXGR7MSwyfVxcLlxccypcXGR7MSwyfVxcLig/OlxccypcXGR7NH0pPyknOwog",
      "ICAgY29uc3QgdmlzaXRMaW5lPW5ldyBSZWdFeHAoJ14nK2RhdGUrJyg/OlxccypbLeKAk+KAlOKAojpdP1xccyooPzpwcm92ZWRlbmUgKT92eWtvbnlcXHMqOi4qKT8kJyk7CiAgICBjb25zdCBhY3Rpb25zTGluZT10ZXh0PT57CiAgICAgIGNvbnN0IHByZWZpeD0vXltcWyhdP1xzKig/OnByb3ZlZGVuZSApP3Z5a29ueVxzKjpccyovLmV4ZWModGV4dCk7CiAgICAgIGlmKCFwcmVmaXgpcmV0dXJuIGZhbHNlO2NvbnN0IHJlc3Q9dGV4dC5zbGljZShwcmVmaXhbMF0ubGVuZ3RoKTsKICAgICAgcmV0dXJuICFyZXN0fHwvXGJcZHs1fVxiLy50ZXN0KHJlc3QpfHwvXlwocG96XC4vLnRlc3QocmVzdCk7CiAgICB9OwogICAgY29uc3QgYmlsbGluZ0NvbnRpbnVhdGlvbj10ZXh0PT57CiAgICAgIGlmKC9eXChwb3pcLlteKV0qXClccyokLy50ZXN0KHRleHQpKXJldHVybiB0cnVlOwogICAgICBpZighL1xiXGR7NX1cYi8udGVzdCh0ZXh0KSlyZXR1cm4gZmFsc2U7CiAgICAgIHJldHVybiAvXltccyw7fOKAosK3XFtcXSgpXC3igJPigJRdKiQvLnRlc3QodGV4dC5yZXBsYWNlKC9cKFteKV0qXCkvZywnJykucmVwbGFjZSgvXGJcZCtccyp4XHMqL2csJycpLnJlcGxhY2UoL1xiXGR7NX1cYi9nLCcnKSk7CiAgICB9OwogICAgLy8gR2VuZXJhdGVkIHJlcG9ydHMgYWxzbyB1c2UgYSBmbGF0IGxpc3Q6IEN6ZWNoIGRhdGUgKyBiaWxsZWQgYWN0aW9ucy4KICAgIC8vIFJlbW92ZSB0aGUgZnVsbCBhZG1pbmlzdHJhdGl2ZSByb3cgd2hpbGUgcHJlc2VydmluZyBkYXRl",
      "ZCBjbGluaWNhbCBwcm9zZS4KICAgIGZvcihjb25zdCByb3cgb2YgWy4uLmNvcHkucXVlcnlTZWxlY3RvckFsbCgndHInKV0pe2NvbnN0IHRleHQ9Y2xlYW4oWy4uLnJvdy5jZWxsc10ubWFwKGNlbGw9PmNlbGwudGV4dENvbnRlbnQpLmpvaW4oJyAnKSk7aWYodmlzaXRMaW5lLnRlc3QodGV4dCl8fGFjdGlvbnNMaW5lKHRleHQpKXJvdy5yZW1vdmUoKTt9CiAgICBsZXQgaW5BY3Rpb25zPWZhbHNlO2NvbnN0IHJlbW92ZT1bXTsKICAgIGZvcihjb25zdCBsaW5lIG9mIHJlcG9ydExpbmVzKGNvcHkpKXsKICAgICAgY29uc3QgdGV4dD1jbGVhbihsaW5lLnRleHQpOwogICAgICBpZihhY3Rpb25zTGluZSh0ZXh0KSl7aW5BY3Rpb25zPXRydWU7cmVtb3ZlLnB1c2gobGluZSk7fQogICAgICBlbHNlIGlmKHZpc2l0TGluZS50ZXN0KHRleHQpKXtpbkFjdGlvbnM9ZmFsc2U7cmVtb3ZlLnB1c2gobGluZSk7fQogICAgICBlbHNlIGlmKGluQWN0aW9ucyYmYmlsbGluZ0NvbnRpbnVhdGlvbih0ZXh0KSlyZW1vdmUucHVzaChsaW5lKTsKICAgICAgZWxzZSBpZih0ZXh0KWluQWN0aW9ucz1mYWxzZTsKICAgIH0KICAgIGZvcihjb25zdCBsaW5lIG9mIHJlbW92ZS5yZXZlcnNlKCkpewogICAgICBjb25zdCBmaXJzdD1saW5lLnBhcnRzWzBdLGxhc3Q9bGluZS5wYXJ0c1tsaW5lLnBhcnRzLmxlbmd0aC0xXSxyYW5nZT1kb2N1bWVudC5jcmVhdGVSYW5nZSgpO3JhbmdlLnNldFN0YXJ0KGZpcnN0Lm5vZGUsZmlyc3Quc3RhcnQpO3JhbmdlLnNldEVuZChsYXN0Lm5vZGUs",
      "bGFzdC5lbmQpO3JhbmdlLmRlbGV0ZUNvbnRlbnRzKCk7bGluZS5icj8ucmVtb3ZlKCk7CiAgICB9CiAgICBwcnVuZUVtcHR5KGNvcHkpOwogICAgY29uc3QgaGVhZGVycz1uZXcgU2V0KCk7CiAgICBmb3IoY29uc3QgaGVhZGVyIG9mIGNvcHkucXVlcnlTZWxlY3RvckFsbCgnLnByaW50LWhlYWRlciwuaGVhZCxoZWFkZXInKSl7CiAgICAgIGNvbnN0IHRleHQ9Y2xlYW4oaGVhZGVyLnRleHRDb250ZW50KTtpZighdGV4dCljb250aW51ZTsKICAgICAgaWYoaGVhZGVycy5oYXModGV4dCkpaGVhZGVyLnJlbW92ZSgpO2Vsc2UgaGVhZGVycy5hZGQodGV4dCk7CiAgICB9CiAgfQogIGZ1bmN0aW9uIHJlbW92ZVNhbHV0YXRpb24oY29weSl7CiAgICBjb25zdCBsaW5lPXJlcG9ydExpbmVzKGNvcHkpLmZpbmQobGluZT0+L15zXHMqcG9benldZHJhdmVtKD86XHN8WywuOiFdfCQpLy50ZXN0KGNsZWFuKGxpbmUudGV4dCkpKTsKICAgIGlmKCFsaW5lKXJldHVybjsKICAgIGNvbnN0IGZpcnN0PWxpbmUucGFydHNbMF0scmFuZ2U9ZG9jdW1lbnQuY3JlYXRlUmFuZ2UoKTtyYW5nZS5zZXRTdGFydChmaXJzdC5ub2RlLGZpcnN0LnN0YXJ0KTtyYW5nZS5zZXRFbmQoY29weSxjb3B5LmNoaWxkTm9kZXMubGVuZ3RoKTtyYW5nZS5kZWxldGVDb250ZW50cygpO3BydW5lRW1wdHkoY29weSk7CiAgfQogIGZ1bmN0aW9uIGNsZWFuRWRpdG9yKHJlY29yZCxmb3JjZT1mYWxzZSl7CiAgICBpZighc2V0dGluZ3MuY2xlYW5FZGl0b3IpcmV0dXJuOwogICAgY29uc3QgZWRpdG9y",
      "PXJlY29yZC5jb250YWluZXIucXVlcnlTZWxlY3RvcignLnEtZWRpdG9yX19jb250ZW50Jyk7CiAgICBpZighZWRpdG9yfHxlZGl0b3IuZ2V0QXR0cmlidXRlKCdjb250ZW50ZWRpdGFibGUnKT09PSdmYWxzZSd8fCFjbGVhbihlZGl0b3IudGV4dENvbnRlbnQpKXJldHVybjsKICAgIGlmKCFmb3JjZSYmKHJlY29yZC51c2VyRWRpdGVkfHxlZGl0b3I9PT1kb2N1bWVudC5hY3RpdmVFbGVtZW50fHxlZGl0b3IuY29udGFpbnMoZG9jdW1lbnQuYWN0aXZlRWxlbWVudCkpKXJldHVybjsKICAgIGNvbnN0IGJlZm9yZT1lZGl0b3IuaW5uZXJIVE1MO2lmKGJlZm9yZT09PXJlY29yZC5jbGVhbmVkKXJldHVybjsKICAgIGNvbnN0IGNvcHk9ZWRpdG9yLmNsb25lTm9kZSh0cnVlKTtyZW1vdmVWaXNpdFNjaGVkdWxlKGNvcHkpO3JlbW92ZVNhbHV0YXRpb24oY29weSk7CiAgICBjb25zdCBhZnRlcj1jb3B5LmlubmVySFRNTDtpZihiZWZvcmU9PT1hZnRlcilyZXR1cm47CiAgICByZWNvcmQub3JpZ2luYWw9YmVmb3JlO3JlY29yZC5jbGVhbmVkPWFmdGVyO3JlY29yZC51c2VyRWRpdGVkPWZhbHNlO3JlY29yZC51bmRvLmRpc2FibGVkPWZhbHNlOwogICAgZWRpdG9yLmlubmVySFRNTD1hZnRlcjtlZGl0b3IuZGlzcGF0Y2hFdmVudChuZXcgSW5wdXRFdmVudCgnaW5wdXQnLHtidWJibGVzOnRydWUsaW5wdXRUeXBlOidpbnNlcnRSZXBsYWNlbWVudFRleHQnfSkpOwogICAgcmVjb3JkLm5vdGUudGV4dENvbnRlbnQ9J1plIHpwcsOhdnkgb2RzdHJhbsSbbnkgcm96cG96",
      "bmFuw6kgdGVybcOtbnksIHbDvXBpc3kgdsO9a29uxa8gYSBjZWzDvSB6w6F2xJtyIG9kIOKAnlMgcG96ZHJhdmVt4oCcLiBabcSbbnkgemF0w61tIG5lanNvdSB1bG/FvmVuw6kuJzsKICB9CiAgZnVuY3Rpb24gcHJpbnRDb250ZW50KGVkaXRvcil7CiAgICBpZihlZGl0b3IucXVlcnlTZWxlY3Rvcignc3ZnLG1hdGgsY2FudmFzLGlmcmFtZSxvYmplY3QsZW1iZWQnKSl0aHJvdyBFcnJvcignUG91xb5panRlIHDFr3ZvZG7DrSB0aXNrIHBybyB2bG/FvmVub3UgZ3JhZmlrdS4nKTsKICAgIGNvbnN0IGNvcHk9ZWRpdG9yLmNsb25lTm9kZSh0cnVlKTsKICAgIGlmKHNldHRpbmdzLmNsZWFuRWRpdG9yKXtyZW1vdmVWaXNpdFNjaGVkdWxlKGNvcHkpO3JlbW92ZVNhbHV0YXRpb24oY29weSk7fQogICAgY29weS5xdWVyeVNlbGVjdG9yQWxsKCdzY3JpcHQsc3R5bGUsbGluayxtZXRhLGlmcmFtZSxvYmplY3QsZW1iZWQsZm9ybSxpbnB1dCxidXR0b24sdGV4dGFyZWEsc2VsZWN0LHN2ZyxtYXRoJykuZm9yRWFjaChub2RlPT5ub2RlLnJlbW92ZSgpKTsKICAgIGNvbnN0IHRhZ3M9bmV3IFNldCgnRElWIFAgU1BBTiBGT05UIFNUUk9ORyBCIEVNIEkgVSBTIFNVQiBTVVAgQlIgSFIgSDEgSDIgSDMgSDQgSDUgSDYgVEFCTEUgVEhFQUQgVEJPRFkgVEZPT1QgVFIgVEQgVEggVUwgT0wgTEkgQkxPQ0tRVU9URSBJTUcgQScuc3BsaXQoJyAnKSk7CiAgICBmb3IoY29uc3Qgbm9kZSBvZiBbLi4uY29weS5xdWVyeVNlbGVjdG9yQWxsKCcqJyldKXsKICAgICAgaWYoIXRh",
      "Z3MuaGFzKG5vZGUudGFnTmFtZSkpe25vZGUucmVwbGFjZVdpdGgoLi4ubm9kZS5jaGlsZE5vZGVzKTtjb250aW51ZTt9CiAgICAgIGNvbnN0IHN0eWxlPW5vZGUuc3R5bGUsa2VwdD1bXTsKICAgICAgZm9yKGNvbnN0IHByb3Agb2YgWyd0ZXh0LWFsaWduJywnZm9udC13ZWlnaHQnLCdmb250LXN0eWxlJywndGV4dC1kZWNvcmF0aW9uJywnY29sb3InLCdib3JkZXInLCdib3JkZXItd2lkdGgnLCdib3JkZXItc3R5bGUnLCdib3JkZXItY29sb3InXSl7CiAgICAgICAgY29uc3QgdmFsdWU9c3R5bGUuZ2V0UHJvcGVydHlWYWx1ZShwcm9wKTtpZih2YWx1ZSYmIS91cmx8ZXhwcmVzc2lvbnx2YXJcKHxAL2kudGVzdCh2YWx1ZSkpa2VwdC5wdXNoKHByb3ArJzonK3ZhbHVlKTsKICAgICAgfQogICAgICBjb25zdCBpbWFnZT1ub2RlLnRhZ05hbWU9PT0nSU1HJz9ub2RlLmdldEF0dHJpYnV0ZSgnc3JjJyk6bnVsbDsKICAgICAgY29uc3QgY29scz1ub2RlLmdldEF0dHJpYnV0ZSgnY29sc3BhbicpLHJvd3M9bm9kZS5nZXRBdHRyaWJ1dGUoJ3Jvd3NwYW4nKTsKICAgICAgZm9yKGNvbnN0IGF0dHIgb2YgWy4uLm5vZGUuYXR0cmlidXRlc10pbm9kZS5yZW1vdmVBdHRyaWJ1dGUoYXR0ci5uYW1lKTsKICAgICAgaWYoa2VwdC5sZW5ndGgpbm9kZS5zZXRBdHRyaWJ1dGUoJ3N0eWxlJyxrZXB0LmpvaW4oJzsnKSk7CiAgICAgIGlmKG5vZGUudGFnTmFtZT09PSdURCd8fG5vZGUudGFnTmFtZT09PSdUSCcpZm9yKGNvbnN0IFtrZXksdmFsdWVdb2YgW1snY29sc3Bhbics",
      "Y29sc10sWydyb3dzcGFuJyxyb3dzXV0paWYoL15bMS05XVxkPyQvLnRlc3QodmFsdWV8fCcnKSlub2RlLnNldEF0dHJpYnV0ZShrZXksdmFsdWUpOwogICAgICBpZihpbWFnZSl7dHJ5e2NvbnN0IHVybD1uZXcgVVJMKGltYWdlLGxvY2F0aW9uLmhyZWYpO2lmKFsnaHR0cHM6JywnYmxvYjonXS5pbmNsdWRlcyh1cmwucHJvdG9jb2wpfHwvXmRhdGE6aW1hZ2VcLyhwbmd8anBlZ3xnaWZ8d2VicCk7YmFzZTY0LC9pLnRlc3QoaW1hZ2UpKW5vZGUuc2V0QXR0cmlidXRlKCdzcmMnLHVybC5ocmVmKTt9Y2F0Y2goXyl7fSB9CiAgICB9CiAgICByZXR1cm4gY29weS5pbm5lckhUTUw7CiAgfQogIGZ1bmN0aW9uIGRvY3VtZW50SHRtbChjb250ZW50LHNpemUpewogICAgcmV0dXJuIGA8IWRvY3R5cGUgaHRtbD48aHRtbCBsYW5nPSJjcyI+PGhlYWQ+PG1ldGEgY2hhcnNldD0idXRmLTgiPjx0aXRsZT5aw6F2xJtyZcSNbsOhIHpwcsOhdmEg4oCTIHRpc2sgQTQ8L3RpdGxlPjxzdHlsZT4KICAgICAgQHBhZ2V7c2l6ZTpBNCBwb3J0cmFpdDttYXJnaW46MTJtbX0qe2JveC1zaXppbmc6Ym9yZGVyLWJveH1ib2R5e21hcmdpbjowO2NvbG9yOiMxMTE7YmFja2dyb3VuZDp3aGl0ZTtmb250LWZhbWlseTpBcmlhbCxzYW5zLXNlcmlmfQogICAgICAjcmVwb3J0e3dpZHRoOjE4Nm1tO21hcmdpbjowIGF1dG87Zm9udC1zaXplOnZhcigtLXJlcG9ydC1mb250LCR7c2l6ZX1wdCk7bGluZS1oZWlnaHQ6MS4xNTtvdmVyZmxvdy13cmFwOmFueXdoZXJlfQogICAgICAjcmVwb3J0",
      "ICp7Zm9udC1zaXplOmluaGVyaXQhaW1wb3J0YW50O2xpbmUtaGVpZ2h0OmluaGVyaXQhaW1wb3J0YW50O21heC13aWR0aDoxMDAlO2hlaWdodDphdXRvO292ZXJmbG93OnZpc2libGV9CiAgICAgICNyZXBvcnQgcHttYXJnaW46MCAwIDEuNW1tfSNyZXBvcnQgZGl2e21hcmdpbi10b3A6MDttYXJnaW4tYm90dG9tOjB9I3JlcG9ydCBoMSwjcmVwb3J0IGgyLCNyZXBvcnQgaDN7Zm9udC1zaXplOjEuMTJlbSFpbXBvcnRhbnQ7bWFyZ2luOjJtbSAwIDFtbTticmVhay1hZnRlcjphdm9pZH0KICAgICAgI3JlcG9ydCB1bCwjcmVwb3J0IG9se21hcmdpbjoxbW0gMDtwYWRkaW5nLWxlZnQ6NW1tfSNyZXBvcnQgbGl7bWFyZ2luOjB9I3JlcG9ydCB0YWJsZXt3aWR0aDoxMDAlO2JvcmRlci1jb2xsYXBzZTpjb2xsYXBzZX0jcmVwb3J0IHRkLCNyZXBvcnQgdGh7cGFkZGluZzoxbW07dmVydGljYWwtYWxpZ246dG9wfQogICAgICAjcmVwb3J0IHRye2JyZWFrLWluc2lkZTphdm9pZH0jcmVwb3J0IGJsb2NrcXVvdGV7bWFyZ2luOjFtbSAwIDFtbSA0bW19I3JlcG9ydCBpbWd7bWF4LXdpZHRoOjEwMCU7bWF4LWhlaWdodDo1NW1tO29iamVjdC1maXQ6Y29udGFpbn0KICAgICAgI3JlcG9ydCB0aGVhZCwjcmVwb3J0IHRmb290e2Rpc3BsYXk6dGFibGUtcm93LWdyb3VwIWltcG9ydGFudH0KICAgICAgI3ByaW50LXRvb2xze3Bvc2l0aW9uOnN0aWNreTt0b3A6MDtwYWRkaW5nOjEwcHg7YmFja2dyb3VuZDojZjFmNWY5O2ZvbnQ6MTNweC8xLjQgQXJpYWwsc2Fucy1zZXJp",
      "ZjtkaXNwbGF5OmZsZXg7ZmxleC13cmFwOndyYXA7YWxpZ24taXRlbXM6Y2VudGVyO2dhcDo4cHh9CiAgICAgICNwcmludC10b29scyBidXR0b257cGFkZGluZzo2cHggMTBweH0jbWVhc3VyZXtwb3NpdGlvbjphYnNvbHV0ZTt3aWR0aDoxbW07aGVpZ2h0OjFtbTt2aXNpYmlsaXR5OmhpZGRlbn0KICAgICAgQG1lZGlhIHNjcmVlbnsjcmVwb3J0e3BhZGRpbmc6Nm1tIDB9Ym9keXtiYWNrZ3JvdW5kOiNmYWZhZmF9I3JlcG9ydHtiYWNrZ3JvdW5kOndoaXRlfX0KICAgICAgQG1lZGlhIHByaW50eyNwcmludC10b29scywjbWVhc3VyZXtkaXNwbGF5Om5vbmUhaW1wb3J0YW50fSNyZXBvcnR7cGFkZGluZzowfWh0bWwsYm9keXt3aWR0aDphdXRvO2hlaWdodDphdXRvO292ZXJmbG93OnZpc2libGV9fQogICAgPC9zdHlsZT48L2hlYWQ+PGJvZHk+PGRpdiBpZD0icHJpbnQtdG9vbHMiPjxidXR0b24gaWQ9InByaW50Ij5WeXRpc2tub3V0IC8gdWxvxb5pdCBQREY8L2J1dHRvbj48YnV0dG9uIGlkPSJjbG9zZSI+WmF2xZnDrXQ8L2J1dHRvbj48c3BhbiBpZD0icHJpbnQtc3RhdHVzIiByb2xlPSJzdGF0dXMiPlDFmWlwcmF2dWppIMO6c3Bvcm7DvSB0aXNr4oCmPC9zcGFuPjwvZGl2PjxpIGlkPSJtZWFzdXJlIj48L2k+PG1haW4gaWQ9InJlcG9ydCI+JHtjb250ZW50fTwvbWFpbj48c2NyaXB0PgogICAgICAoYXN5bmMoKT0+ewogICAgICAgIGNvbnN0IHJlcG9ydD1kb2N1bWVudC5nZXRFbGVtZW50QnlJZCgncmVwb3J0Jyksc3RhdHVzPWRvY3VtZW50LmdldEVs",
      "ZW1lbnRCeUlkKCdwcmludC1zdGF0dXMnKTsKICAgICAgICBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgncHJpbnQnKS5vbmNsaWNrPSgpPT53aW5kb3cucHJpbnQoKTtkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnY2xvc2UnKS5vbmNsaWNrPSgpPT53aW5kb3cuY2xvc2UoKTsKICAgICAgICBpZihkb2N1bWVudC5mb250cylhd2FpdCBkb2N1bWVudC5mb250cy5yZWFkeTsKICAgICAgICBhd2FpdCBQcm9taXNlLmFsbChbLi4ucmVwb3J0LnF1ZXJ5U2VsZWN0b3JBbGwoJ2ltZycpXS5tYXAoaW1nPT5pbWcuY29tcGxldGU/bnVsbDpuZXcgUHJvbWlzZShyZXNvbHZlPT57aW1nLm9ubG9hZD1pbWcub25lcnJvcj1yZXNvbHZlO3NldFRpbWVvdXQocmVzb2x2ZSwzMDAwKTt9ICkpKTsKICAgICAgICBjb25zdCBtbT1kb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnbWVhc3VyZScpLmdldEJvdW5kaW5nQ2xpZW50UmVjdCgpLmhlaWdodCxhdmFpbGFibGU9MjcxKm1tOwogICAgICAgIGxldCBzaXplPSR7c2l6ZX07CiAgICAgICAgY29uc3QgbWVhc3VyZT0oKT0+e3JlcG9ydC5zdHlsZS5zZXRQcm9wZXJ0eSgnLS1yZXBvcnQtZm9udCcsc2l6ZSsncHQnKTtyZXR1cm4gcmVwb3J0LmdldEJvdW5kaW5nQ2xpZW50UmVjdCgpLmhlaWdodC0xMiptbTt9OwogICAgICAgIGxldCBoZWlnaHQ9bWVhc3VyZSgpO3doaWxlKGhlaWdodD5hdmFpbGFibGUmJnNpemU+OSl7c2l6ZT1NYXRoLm1heCg5LHNpemUtLjUpO2hlaWdodD1tZWFzdXJlKCk7fQogICAgICAgIC8vIFNjcmVlbi1v",
      "bmx5IHBhZGRpbmcgaXMgZXhjbHVkZWQgZnJvbSB0aGUgbWVhc3VyZW1lbnQuIE5vIGNvbnRlbnQgaXMKICAgICAgICAvLyBjbGlwcGVkIGFuZCBtdWx0aS1wYWdlIGZsb3cgaXMgcmV0YWluZWQgYXQgdGhlIG1pbmltdW0gcmVhZGFibGUgc2l6ZS4KICAgICAgICBjb25zdCBmaXRzPWhlaWdodDw9YXZhaWxhYmxlOwogICAgICAgIHJlcG9ydC5kYXRhc2V0LmZpdD1maXRzPydvbmUtcGFnZSc6J211bHRpcGxlLXBhZ2VzJztyZXBvcnQuZGF0YXNldC5mb250PVN0cmluZyhzaXplKTsKICAgICAgICBzdGF0dXMudGV4dENvbnRlbnQ9J1DDrXNtbyAnK3NpemUrJyBiLiAnKyhmaXRzPydSb3p2csW+ZW7DrSBwcm8gamVkZW4gbGlzdCBBNC4nOidacHLDoXZhIGplIGRlbMWhw60gbmXFviBqZWRlbiBsaXN0IEE0OyB2eXRpc2tuZSBzZSBjZWzDoSBuYSB2w61jZSBzdHJhbsOhY2guJyk7CiAgICAgICAgZG9jdW1lbnQuZG9jdW1lbnRFbGVtZW50LmRhdGFzZXQucmVhZHk9J3RydWUnOwogICAgICAgIGlmKGZpdHMpc2V0VGltZW91dCgoKT0+d2luZG93LnByaW50KCksMTUwKTsKICAgICAgfSkoKTsKICAgIDwvc2NyaXB0PjwvYm9keT48L2h0bWw+YDsKICB9CiAgZG9jdW1lbnQuYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLGV2ZW50PT57CiAgICBjb25zdCBidXR0b249ZXZlbnQudGFyZ2V0LmNsb3Nlc3Q/LignYnV0dG9uJyk7aWYoIWJ1dHRvbilyZXR1cm47CiAgICBmb3IoY29uc3QgcmVjb3JkIG9mIHJlY29yZHMudmFsdWVzKCkpaWYocmVjb3JkLmNvbnRhaW5l",
      "ci5jb250YWlucyhidXR0b24pJiZbJ3Z5dGlza25vdXQnLCd1bG96aXQnLCdvZGVzbGF0IHBhY2llbnRvdmknXS5pbmNsdWRlcyh0ZXh0T2YoYnV0dG9uKSkpY2xlYW5FZGl0b3IocmVjb3JkLHRydWUpOwogICAgY29uc3QgcmVjb3JkPXJlY29yZHMuZ2V0KGJ1dHRvbik7CiAgICBpZighcmVjb3JkfHwhcmVjb3JkLm1hcmtlci5pc0Nvbm5lY3RlZHx8IXNldHRpbmdzLmVuYWJsZWR8fGJ1dHRvbi5kaXNhYmxlZClyZXR1cm47CiAgICBldmVudC5wcmV2ZW50RGVmYXVsdCgpO2V2ZW50LnN0b3BJbW1lZGlhdGVQcm9wYWdhdGlvbigpOwogICAgdHJ5ewogICAgICBjb25zdCBlZGl0b3I9cmVjb3JkLmNvbnRhaW5lci5xdWVyeVNlbGVjdG9yKCcucS1lZGl0b3JfX2NvbnRlbnQnKTtpZighZWRpdG9yKXRocm93IEVycm9yKCdUZXh0IHpwcsOhdnkgbmVuw60gbmHEjXRlbsO9LicpOwogICAgICBjb25zdCB1cmw9VVJMLmNyZWF0ZU9iamVjdFVSTChuZXcgQmxvYihbZG9jdW1lbnRIdG1sKHByaW50Q29udGVudChlZGl0b3IpLHNldHRpbmdzLnNpemUpXSx7dHlwZTondGV4dC9odG1sO2NoYXJzZXQ9dXRmLTgnfSkpOwogICAgICBjb25zdCBwb3B1cD13aW5kb3cub3Blbih1cmwsJ19ibGFuaycpO3NldFRpbWVvdXQoKCk9PlVSTC5yZXZva2VPYmplY3RVUkwodXJsKSw2MDAwMCk7CiAgICAgIHJlY29yZC5ub3RlLnRleHRDb250ZW50PXBvcHVwPycnOidQcm9obMOtxb5lxI0gemFibG9rb3ZhbCB0aXNrb3bDqSBva25vLiBQb3ZvbHRlIHZ5c2tha292YWPDrSBva25h",
      "IHBybyBGeXppb24uJzsKICAgIH1jYXRjaChfKXtyZWNvcmQubm90ZS50ZXh0Q29udGVudD0nw5pzcG9ybsO9IHRpc2sgc2UgbmVwb2RhxZlpbG8gcMWZaXByYXZpdC4gVnlwbsSbdGUgamVqIGEgcG91xb5panRlIHDFr3ZvZG7DrSB0aXNrIEZ5emlvbnUuJzt9CiAgfSx0cnVlKTsKICBkb2N1bWVudC5hZGRFdmVudExpc3RlbmVyKCdpbnB1dCcsZXZlbnQ9PntpZighZXZlbnQuaXNUcnVzdGVkKXJldHVybjtmb3IoY29uc3QgcmVjb3JkIG9mIHJlY29yZHMudmFsdWVzKCkpaWYocmVjb3JkLmNvbnRhaW5lci5xdWVyeVNlbGVjdG9yKCcucS1lZGl0b3JfX2NvbnRlbnQnKT8uY29udGFpbnMoZXZlbnQudGFyZ2V0KSlyZWNvcmQudXNlckVkaXRlZD10cnVlO30sdHJ1ZSk7CiAgZnVuY3Rpb24gc3luYygpewogICAgaWYoIW1vZHVsZUNvbnRyb2w/LmlzQ29ubmVjdGVkKXsKICAgICAgY29uc3Qgcm9vdD1bLi4uZG9jdW1lbnQuZG9jdW1lbnRFbGVtZW50LmNoaWxkcmVuXS5tYXAobm9kZT0+bm9kZS5zaGFkb3dSb290KS5maW5kKHJvb3Q9PnJvb3Q/LnF1ZXJ5U2VsZWN0b3IoJyNwbHVzLWJvb2tpbmdNb2R1bGUnKSk7CiAgICAgIGNvbnN0IG1vZHVsZXM9cm9vdD8ucXVlcnlTZWxlY3RvcignI3BsdXMtYm9va2luZ01vZHVsZScpPy5jbG9zZXN0KCdkZXRhaWxzJyk/LnF1ZXJ5U2VsZWN0b3IoJy5wbHVzLXN3aXRjaGVzJyk7CiAgICAgIGlmKG1vZHVsZXMpe2NvbnN0IGxhYmVsPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2xhYmVsJyk7bW9kdWxlQ29udHJvbD1k",
      "b2N1bWVudC5jcmVhdGVFbGVtZW50KCdpbnB1dCcpO21vZHVsZUNvbnRyb2wudHlwZT0nY2hlY2tib3gnO21vZHVsZUNvbnRyb2wuaWQ9J3BsdXMtcmVwb3J0UHJpbnQnO21vZHVsZUNvbnRyb2wuY2hlY2tlZD1zZXR0aW5ncy5lbmFibGVkOwogICAgICAgIG1vZHVsZUNvbnRyb2wub25jaGFuZ2U9KCk9PntzZXR0aW5ncy5lbmFibGVkPW1vZHVsZUNvbnRyb2wuY2hlY2tlZDtzYXZlKCk7fTtsYWJlbC5hcHBlbmQobW9kdWxlQ29udHJvbCwnIMOac3Bvcm7DvSB0aXNrIHrDoXbEm3JlxI1uw6kgenByw6F2eSAoQTQpJyk7bW9kdWxlcy5pbnNlcnRCZWZvcmUobGFiZWwsbW9kdWxlcy5xdWVyeVNlbGVjdG9yKCdmaWVsZHNldCcpKTsKICAgICAgICBjb25zdCBjbGVhbnVwTGFiZWw9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnbGFiZWwnKTtjbGVhbnVwQ29udHJvbD1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdpbnB1dCcpO2NsZWFudXBDb250cm9sLnR5cGU9J2NoZWNrYm94JztjbGVhbnVwQ29udHJvbC5pZD0ncGx1cy1yZXBvcnRDbGVhbnVwJztjbGVhbnVwQ29udHJvbC5jaGVja2VkPXNldHRpbmdzLmNsZWFuRWRpdG9yO2NsZWFudXBDb250cm9sLm9uY2hhbmdlPSgpPT57c2V0dGluZ3MuY2xlYW5FZGl0b3I9Y2xlYW51cENvbnRyb2wuY2hlY2tlZDtzYXZlKCk7aWYoc2V0dGluZ3MuY2xlYW5FZGl0b3IpZm9yKGNvbnN0IHJlY29yZCBvZiByZWNvcmRzLnZhbHVlcygpKWNsZWFuRWRpdG9yKHJlY29yZCx0cnVlKTt9O2NsZWFudXBMYWJlbC5hcHBlbmQoY2xl",
      "YW51cENvbnRyb2wsJyBaw6F2xJtyZcSNbsOhIHpwcsOhdmEgYmV6IHRlcm3DrW7FryBhIHBvemRyYXZ1Jyk7bW9kdWxlcy5pbnNlcnRCZWZvcmUoY2xlYW51cExhYmVsLG1vZHVsZXMucXVlcnlTZWxlY3RvcignZmllbGRzZXQnKSk7fQogICAgfQogICAgZm9yKGNvbnN0IFtidXR0b24scl1vZiByZWNvcmRzKWlmKCFidXR0b24uaXNDb25uZWN0ZWR8fCFyLmNvbnRhaW5lci5pc0Nvbm5lY3RlZHx8IXIubWFya2VyLmlzQ29ubmVjdGVkKXtyLmNvbnRyb2xzLnJlbW92ZSgpO3JlY29yZHMuZGVsZXRlKGJ1dHRvbik7fQogICAgLy8gVGhpcyBzdXBwb3J0IHRleHQgYmVsb25ncyBzcGVjaWZpY2FsbHkgdG8gVmlzaXRzUmVwb3J0UHJpbnRFZGl0U2VjdGlvbiwKICAgIC8vIG5vdCB0byByZWNlaXB0cywgYXBwb2ludG1lbnQgbGlzdHMgb3IgaW5kaXZpZHVhbCB2aXNpdCBwcmludG91dHMuCiAgICBmb3IoY29uc3QgbWFya2VyIG9mIGRvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGwoJy5jb3J0ZXgtaGlkZGVuJykpewogICAgICBpZighY2xlYW4obWFya2VyLnRleHRDb250ZW50KS5pbmNsdWRlcygnamlub3Ugc2FibG9udSBwcm8gdHV0byB6cHJhdnUnKSljb250aW51ZTsKICAgICAgbGV0IGNvbnRhaW5lcj1tYXJrZXIucGFyZW50RWxlbWVudDsKICAgICAgZm9yKGxldCBkZXB0aD0wO2NvbnRhaW5lciYmZGVwdGg8ODtkZXB0aCsrLGNvbnRhaW5lcj1jb250YWluZXIucGFyZW50RWxlbWVudCl7CiAgICAgICAgaWYoY29udGFpbmVyLnF1ZXJ5U2VsZWN0b3JBbGwo",
      "Jy5xLWVkaXRvcl9fY29udGVudCcpLmxlbmd0aCE9PTEpY29udGludWU7CiAgICAgICAgY29uc3QgYnV0dG9ucz1bLi4uY29udGFpbmVyLnF1ZXJ5U2VsZWN0b3JBbGwoJ2J1dHRvbicpXS5maWx0ZXIoYj0+dGV4dE9mKGIpPT09J3Z5dGlza25vdXQnKTsKICAgICAgICBpZihidXR0b25zLmxlbmd0aCE9PTEpY29udGludWU7CiAgICAgICAgY29uc3QgYnV0dG9uPWJ1dHRvbnNbMF07aWYocmVjb3Jkcy5oYXMoYnV0dG9uKSlicmVhazsKICAgICAgICBjb25zdCBjb250cm9scz1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdkaXYnKTtjb250cm9scy5kYXRhc2V0LmZ5emlvblJlcG9ydFByaW50PSd0cnVlJztjb250cm9scy5zdHlsZS5jc3NUZXh0PSdkaXNwbGF5OmZsZXg7ZmxleC13cmFwOndyYXA7YWxpZ24taXRlbXM6Y2VudGVyO2dhcDo2cHggMTBweDtmb250OjEycHgvMS40IEFyaWFsLHNhbnMtc2VyaWY7bWFyZ2luOjdweCAwO2NvbG9yOiM1MjYxNmInOwogICAgICAgIGNvbnN0IGxhYmVsPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2xhYmVsJyksZW5hYmxlZD1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdpbnB1dCcpO2VuYWJsZWQudHlwZT0nY2hlY2tib3gnO2VuYWJsZWQuY2hlY2tlZD1zZXR0aW5ncy5lbmFibGVkO2xhYmVsLmFwcGVuZChlbmFibGVkLCcgw5pzcG9ybsO9IHRpc2sgesOhdsSbcmXEjW7DqSB6cHLDoXZ5IG5hIEE0Jyk7CiAgICAgICAgY29uc3Qgc2l6ZT1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdzZWxlY3QnKTtzaXplLnNldEF0dHJp",
      "YnV0ZSgnYXJpYS1sYWJlbCcsJ1ZlbGlrb3N0IHDDrXNtYSB0aXNrb3bDqSB6cHLDoXZ5Jyk7CiAgICAgICAgZm9yKGNvbnN0IG4gb2YgWzksOS41LDEwLDEwLjUsMTEsMTJdKXtjb25zdCBvcHRpb249ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnb3B0aW9uJyk7b3B0aW9uLnZhbHVlPVN0cmluZyhuKTtvcHRpb24udGV4dENvbnRlbnQ9bisnIGIuJztzaXplLmFwcGVuZChvcHRpb24pO31zaXplLnZhbHVlPVN0cmluZyhzZXR0aW5ncy5zaXplKTsKICAgICAgICBjb25zdCBub3RlPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3NwYW4nKTtub3RlLnNldEF0dHJpYnV0ZSgncm9sZScsJ3N0YXR1cycpOwogICAgICAgIGNvbnN0IGNsZWFudXBMYWJlbD1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdsYWJlbCcpLGNsZWFuZXI9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnaW5wdXQnKTtjbGVhbmVyLnR5cGU9J2NoZWNrYm94JztjbGVhbmVyLmNoZWNrZWQ9c2V0dGluZ3MuY2xlYW5FZGl0b3I7Y2xlYW51cExhYmVsLmFwcGVuZChjbGVhbmVyLCcgT2RzdHJhbml0IHRlcm3DrW55IG7DoXbFoXTEm3YgYSDigJ5TIHBvemRyYXZlbeKAnCcpOwogICAgICAgIGNvbnN0IHVuZG89ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnYnV0dG9uJyk7dW5kby50eXBlPSdidXR0b24nO3VuZG8udGV4dENvbnRlbnQ9J1Zyw6F0aXQgb2RzdHJhbsSbbsOpIMSNw6FzdGknO3VuZG8uZGlzYWJsZWQ9dHJ1ZTsKICAgICAgICBlbmFibGVkLm9uY2hhbmdlPSgpPT57c2V0dGluZ3MuZW5hYmxlZD1l",
      "bmFibGVkLmNoZWNrZWQ7c2F2ZSgpO307c2l6ZS5vbmNoYW5nZT0oKT0+e3NldHRpbmdzLnNpemU9TnVtYmVyKHNpemUudmFsdWUpO3NhdmUoKTt9OwogICAgICAgIGNvbnRyb2xzLmFwcGVuZChsYWJlbCxzaXplLGNsZWFudXBMYWJlbCx1bmRvLG5vdGUpO2xldCByb3c9YnV0dG9uO3doaWxlKHJvdy5wYXJlbnRFbGVtZW50IT09Y29udGFpbmVyKXJvdz1yb3cucGFyZW50RWxlbWVudDtjb250YWluZXIuaW5zZXJ0QmVmb3JlKGNvbnRyb2xzLHJvdyk7CiAgICAgICAgY29uc3QgcmVjb3JkPXtjb250YWluZXIsY29udHJvbHMsZW5hYmxlZCxzaXplLG5vdGUsbWFya2VyLGNsZWFuZXIsdW5kb307CiAgICAgICAgY2xlYW5lci5vbmNoYW5nZT0oKT0+e3NldHRpbmdzLmNsZWFuRWRpdG9yPWNsZWFuZXIuY2hlY2tlZDtzYXZlKCk7aWYoc2V0dGluZ3MuY2xlYW5FZGl0b3IpY2xlYW5FZGl0b3IocmVjb3JkLHRydWUpO307CiAgICAgICAgdW5kby5vbmNsaWNrPSgpPT57Y29uc3QgZWRpdG9yPWNvbnRhaW5lci5xdWVyeVNlbGVjdG9yKCcucS1lZGl0b3JfX2NvbnRlbnQnKTtpZighZWRpdG9yfHwhcmVjb3JkLm9yaWdpbmFsKXJldHVybjsKICAgICAgICAgIGlmKGVkaXRvci5pbm5lckhUTUwhPT1yZWNvcmQuY2xlYW5lZCl7bm90ZS50ZXh0Q29udGVudD0nVGV4dCBieWwgbWV6aXTDrW0gcnXEjW7EmyB1cHJhdmVuLiBBdXRvbWF0aWNrw6kgdnLDoWNlbsOtIGJ5IGplaiBwxZllcHNhbG87IHDFr3ZvZG7DrSDEjcOhc3RpIHrFr3N0w6F2YWrDrSB1Y2hvdmFuw6kg",
      "ZG8gemF2xZllbsOtIHpwcsOhdnkuJztyZXR1cm47fQogICAgICAgICAgc2V0dGluZ3MuY2xlYW5FZGl0b3I9ZmFsc2U7c2F2ZSgpO2VkaXRvci5pbm5lckhUTUw9cmVjb3JkLm9yaWdpbmFsO2VkaXRvci5kaXNwYXRjaEV2ZW50KG5ldyBJbnB1dEV2ZW50KCdpbnB1dCcse2J1YmJsZXM6dHJ1ZSxpbnB1dFR5cGU6J2hpc3RvcnlVbmRvJ30pKTt1bmRvLmRpc2FibGVkPXRydWU7bm90ZS50ZXh0Q29udGVudD0nUMWvdm9kbsOtIMSNw6FzdGkgb2Jub3Zlbnk7IGF1dG9tYXRpY2vDqSDEjWnFoXTEm27DrSB2eXBudXRvLic7fTsKICAgICAgICByZWNvcmRzLnNldChidXR0b24scmVjb3JkKTticmVhazsKICAgICAgfQogICAgfQogICAgZm9yKGNvbnN0IHJlY29yZCBvZiByZWNvcmRzLnZhbHVlcygpKWNsZWFuRWRpdG9yKHJlY29yZCk7CiAgfQogIGxldCBxdWV1ZWQ9ZmFsc2U7CiAgY29uc3Qgc2NoZWR1bGU9KCk9PntpZihxdWV1ZWQpcmV0dXJuO3F1ZXVlZD10cnVlO3NldFRpbWVvdXQoKCk9PntxdWV1ZWQ9ZmFsc2U7c3luYygpO30sODApO307CiAgZnVuY3Rpb24gc3RhcnQoKXtuZXcgTXV0YXRpb25PYnNlcnZlcihzY2hlZHVsZSkub2JzZXJ2ZShkb2N1bWVudC5ib2R5LHtjaGlsZExpc3Q6dHJ1ZSxzdWJ0cmVlOnRydWV9KTtzeW5jKCk7fQogIGlmKGRvY3VtZW50LnJlYWR5U3RhdGU9PT0nbG9hZGluZycpZG9jdW1lbnQuYWRkRXZlbnRMaXN0ZW5lcignRE9NQ29udGVudExvYWRlZCcsc3RhcnQse29uY2U6dHJ1ZX0pO2Vsc2Ugc3RhcnQoKTsKfSkoKTsK",
      "CigoKSA9PiB7CiAgJ3VzZSBzdHJpY3QnOwogIGlmKHR5cGVvZiB3aW5kb3c9PT0ndW5kZWZpbmVkJ3x8d2luZG93Ll9fZnl6aW9uRnRPdmVydmlld0luc3RhbGxlZClyZXR1cm47CiAgd2luZG93Ll9fZnl6aW9uRnRPdmVydmlld0luc3RhbGxlZD10cnVlOwogIGNvbnN0IGNsZWFuPXRleHQ9PlN0cmluZyh0ZXh0fHwnJykubm9ybWFsaXplKCdORkQnKS5yZXBsYWNlKC9bXHUwMzAwLVx1MDM2Zl0vZywnJykudG9Mb3dlckNhc2UoKS5yZXBsYWNlKC9ccysvZywnICcpLnRyaW0oKTsKICBjb25zdCBwYXRpZW50PSgpPT4vXlwvcGF0aWVudHNcLyg/OmRldGFpbFwvKT8oWzAtOV0rfFswLTlhLWYtXXszNn0pKD86XC98JCkvaS5leGVjKGxvY2F0aW9uLnBhdGhuYW1lKT8uWzFdfHxudWxsOwogIGNvbnN0IGNhY2hlPW5ldyBNYXAoKSxyb3dzPW5ldyBNYXAoKSxoaW50cz1uZXcgTWFwKCksS0VZPSdmeXppb24tcGx1cy1mdC1vdmVydmlldy12MSc7CiAgbGV0IHByZWZzPXtjb3VudDp0cnVlLGRlYWRsaW5lOnRydWV9LHF1ZXVlZD1mYWxzZSxsYXN0UGF0aWVudD1wYXRpZW50KCksY291bnRDb250cm9sPW51bGwsZGVhZGxpbmVDb250cm9sPW51bGw7CiAgdHJ5e2NvbnN0IHZhbHVlPUpTT04ucGFyc2UobG9jYWxTdG9yYWdlLmdldEl0ZW0oS0VZKXx8J251bGwnKTtpZih2YWx1ZSYmdHlwZW9mIHZhbHVlLmNvdW50PT09J2Jvb2xlYW4nJiZ0eXBlb2YgdmFsdWUuZGVhZGxpbmU9PT0nYm9vbGVhbicpcHJlZnM9dmFsdWU7fWNhdGNoKF8pe30KICBmdW5jdGlvbiBz",
      "YXZlKCl7dHJ5e2xvY2FsU3RvcmFnZS5zZXRJdGVtKEtFWSxKU09OLnN0cmluZ2lmeShwcmVmcykpO31jYXRjaChfKXt9c2NoZWR1bGUoKTt9CiAgZnVuY3Rpb24gcGFyc2VEYXRlKHJhdyl7CiAgICBsZXQgZGF0ZT1TdHJpbmcocmF3fHwnJykudHJpbSgpO2NvbnN0IG1hdGNoPS9eKFxkezEsMn0pXC5ccyooXGR7MSwyfSlcLlxzKihcZHs0fSkkLy5leGVjKGRhdGUpOwogICAgaWYobWF0Y2gpZGF0ZT1tYXRjaFszXSsnLScrbWF0Y2hbMl0ucGFkU3RhcnQoMiwnMCcpKyctJyttYXRjaFsxXS5wYWRTdGFydCgyLCcwJyk7CiAgICBpZighL15cZHs0fS1cZHsyfS1cZHsyfSQvLnRlc3QoZGF0ZSl8fGRhdGUuc3RhcnRzV2l0aCgnMDAwMCcpKXJldHVybiBudWxsOwogICAgY29uc3QgbXM9RGF0ZS5wYXJzZShkYXRlKydUMTI6MDA6MDBaJyk7cmV0dXJuIE51bWJlci5pc0Zpbml0ZShtcykmJm5ldyBEYXRlKG1zKS50b0lTT1N0cmluZygpLnNsaWNlKDAsMTApPT09ZGF0ZT97ZGF0ZSxtc306bnVsbDsKICB9CiAgZnVuY3Rpb24gdG9kYXkoKXtyZXR1cm4gbmV3IEludGwuRGF0ZVRpbWVGb3JtYXQoJ3N2LVNFJyx7dGltZVpvbmU6J0V1cm9wZS9QcmFndWUnLHllYXI6J251bWVyaWMnLG1vbnRoOicyLWRpZ2l0JyxkYXk6JzItZGlnaXQnfSkuZm9ybWF0KERhdGUubm93KCkpO30KICBjb25zdCBsYWJlbERhdGU9ZGF0ZT0+e2NvbnN0IFt5LG0sZF09ZGF0ZS5zcGxpdCgnLScpO3JldHVybiBOdW1iZXIoZCkrJy4gJytOdW1iZXIobSkrJy4gJyt5O307CiAgZnVuY3Rp",
      "b24gY291bnRWaXNpdHMoYWN0aW9ucyl7CiAgICBpZighQXJyYXkuaXNBcnJheShhY3Rpb25zKSlyZXR1cm4gbnVsbDtjb25zdCBpZHM9bmV3IFNldCgpOwogICAgZm9yKGNvbnN0IHJvdyBvZiBhY3Rpb25zKXtpZighcm93fHx0eXBlb2Ygcm93IT09J29iamVjdCcpcmV0dXJuIG51bGw7Y29uc3QgaWQ9cm93LnZpc2l0X2lkOwogICAgICBpZihpZD09bnVsbHx8aWQ9PT0nJyl7aWYocm93LnZpc2l0X2RhdGUpcmV0dXJuIG51bGw7Y29udGludWU7fQogICAgICBpZighWydzdHJpbmcnLCdudW1iZXInXS5pbmNsdWRlcyh0eXBlb2YgaWQpfHwhU3RyaW5nKGlkKS50cmltKCl8fFN0cmluZyhpZCkubGVuZ3RoPjIwMClyZXR1cm4gbnVsbDtpZHMuYWRkKFN0cmluZyhpZCkpOwogICAgfXJldHVybiBpZHMuc2l6ZTsKICB9CiAgZnVuY3Rpb24gZW5kcG9pbnQocmF3LG1ldGhvZCl7dHJ5e2NvbnN0IHVybD1uZXcgVVJMKHJhdyxsb2NhdGlvbi5ocmVmKTtpZih1cmwub3JpZ2luIT09J2h0dHBzOi8vYXBpLmZ5emlvbi5jeicpcmV0dXJuIG51bGw7CiAgICBjb25zdCBtYXRjaD0vXlwvdjFcL2Z0LXRpY2tldHNcLyhbMC05XSt8WzAtOWEtZi1dezM2fSkoPzpcLyhbMC05XSt8WzAtOWEtZi1dezM2fSkpP1wvJC9pLmV4ZWModXJsLnBhdGhuYW1lKTsKICAgIGlmKG1ldGhvZCE9PSdHRVQnKXtpZigvXlwvdjFcLyg/OmZ0LXRpY2tldHN8ZnQtYWN0aW9uLXZpc2l0c3x2aXNpdHMpXC8vLnRlc3QodXJsLnBhdGhuYW1lKXx8L2xvZ291dC8udGVzdCh1cmwucGF0aG5hbWUp",
      "KXtjYWNoZS5jbGVhcigpO3NjaGVkdWxlKCk7fXJldHVybiBudWxsO30KICAgIHJldHVybiBtYXRjaD97cGF0aWVudElkOm1hdGNoWzFdLHRpY2tldElkOm1hdGNoWzJdfHxudWxsfTpudWxsOwogIH1jYXRjaChfKXtyZXR1cm4gbnVsbDt9fQogIGZ1bmN0aW9uIGFic29yYihpbmZvLHN0YXR1cyxib2R5KXsKICAgIGNvbnN0IGN1cnJlbnQ9cGF0aWVudCgpO2lmKGluZm8ucGF0aWVudElkIT09Y3VycmVudClyZXR1cm47CiAgICBpZihjdXJyZW50IT09bGFzdFBhdGllbnQpe2NhY2hlLmNsZWFyKCk7bGFzdFBhdGllbnQ9Y3VycmVudDt9CiAgICBpZihzdGF0dXMhPT0yMDApe2NhY2hlLmRlbGV0ZShpbmZvLnBhdGllbnRJZCk7c2NoZWR1bGUoKTtyZXR1cm47fQogICAgY29uc3QgbGlzdD1pbmZvLnRpY2tldElkP1tib2R5XTpib2R5O2lmKCFBcnJheS5pc0FycmF5KGxpc3QpKXtjYWNoZS5kZWxldGUoaW5mby5wYXRpZW50SWQpO3NjaGVkdWxlKCk7cmV0dXJuO30KICAgIGxldCB0aWNrZXRzPWluZm8udGlja2V0SWQ/KGNhY2hlLmdldChpbmZvLnBhdGllbnRJZCl8fFtdKTpbXTsKICAgIGZvcihjb25zdCBpdGVtIG9mIGxpc3Qpe2lmKCFpdGVtfHwhaXRlbS5pZCljb250aW51ZTtjb25zdCByYXc9U3RyaW5nKGl0ZW0uaXNzdWVfZGF0ZXx8JycpOwogICAgICBjb25zdCBsb2NhbERhdGU9cmF3LmluY2x1ZGVzKCdUJykmJk51bWJlci5pc0Zpbml0ZShEYXRlLnBhcnNlKHJhdykpP25ldyBJbnRsLkRhdGVUaW1lRm9ybWF0KCdzdi1TRScse3RpbWVab25lOidF",
      "dXJvcGUvUHJhZ3VlJyx5ZWFyOidudW1lcmljJyxtb250aDonMi1kaWdpdCcsZGF5OicyLWRpZ2l0J30pLmZvcm1hdChuZXcgRGF0ZShyYXcpKTpyYXc7CiAgICAgIGNvbnN0IGlzc3VlZD1wYXJzZURhdGUobG9jYWxEYXRlKTsKICAgICAgY29uc3QgZW50cnk9e2lkOlN0cmluZyhpdGVtLmlkKSxkYXRlOmlzc3VlZD8uZGF0ZXx8bnVsbCxkaWFnbm9zaXM6Y2xlYW4oaXRlbS5kaWFnbm9zaXM/LmNvZGVfd2l0aF9kb3R8fGl0ZW0uZGlhZ25vc2lzPy5jb2RlKS5yZXBsYWNlKC9cLi9nLCcnKSxpY3A6U3RyaW5nKGl0ZW0uaW5zdXJhbmNlX3dvcmtzcGFjZT8uaWNwfHwnJyksYWN0aW9uczppdGVtLmFjdGlvbnNfY291bnRfdG90YWwsY291bnQ6Y291bnRWaXNpdHMoaXRlbS5mdF9hY3Rpb25zKSxsb2FkZWQ6RGF0ZS5ub3coKX07CiAgICAgIHRpY2tldHM9dGlja2V0cy5maWx0ZXIodGlja2V0PT50aWNrZXQuaWQhPT1lbnRyeS5pZCk7dGlja2V0cy5wdXNoKGVudHJ5KTsKICAgIH0KICAgIGNhY2hlLnNldChpbmZvLnBhdGllbnRJZCx0aWNrZXRzKTtpZihjYWNoZS5zaXplPjUpY2FjaGUuZGVsZXRlKGNhY2hlLmtleXMoKS5uZXh0KCkudmFsdWUpO3NjaGVkdWxlKCk7CiAgfQogIGNvbnN0IG9yaWdpbmFsRmV0Y2g9d2luZG93LmZldGNoOwogIHdpbmRvdy5mZXRjaD1mdW5jdGlvbihpbnB1dCxpbml0KXtjb25zdCBpbmZvPWVuZHBvaW50KHR5cGVvZiBpbnB1dD09PSdzdHJpbmcnfHxpbnB1dCBpbnN0YW5jZW9mIFVSTD9TdHJpbmcoaW5wdXQpOmlucHV0LnVy",
      "bCxTdHJpbmcoaW5pdD8ubWV0aG9kfHxpbnB1dD8ubWV0aG9kfHwnR0VUJykudG9VcHBlckNhc2UoKSk7CiAgICBjb25zdCByZXN1bHQ9b3JpZ2luYWxGZXRjaC5hcHBseSh0aGlzLGFyZ3VtZW50cyk7aWYoaW5mbylyZXN1bHQudGhlbihyZXNwb25zZT0+cmVzcG9uc2UuY2xvbmUoKS5qc29uKCkudGhlbihib2R5PT5hYnNvcmIoaW5mbyxyZXNwb25zZS5zdGF0dXMsYm9keSksKCk9PmFic29yYihpbmZvLHJlc3BvbnNlLnN0YXR1cyxudWxsKSksKCk9Pnt9KTtyZXR1cm4gcmVzdWx0OwogIH07CiAgY29uc3Qgb3Blbj1YTUxIdHRwUmVxdWVzdC5wcm90b3R5cGUub3BlbixzZW5kPVhNTEh0dHBSZXF1ZXN0LnByb3RvdHlwZS5zZW5kLHJlcXVlc3RzPW5ldyBXZWFrTWFwKCk7CiAgWE1MSHR0cFJlcXVlc3QucHJvdG90eXBlLm9wZW49ZnVuY3Rpb24obWV0aG9kLHVybCl7cmVxdWVzdHMuc2V0KHRoaXMsZW5kcG9pbnQoU3RyaW5nKHVybCksU3RyaW5nKG1ldGhvZCkudG9VcHBlckNhc2UoKSkpO3JldHVybiBvcGVuLmFwcGx5KHRoaXMsYXJndW1lbnRzKTt9OwogIFhNTEh0dHBSZXF1ZXN0LnByb3RvdHlwZS5zZW5kPWZ1bmN0aW9uKCl7Y29uc3QgaW5mbz1yZXF1ZXN0cy5nZXQodGhpcyk7aWYoaW5mbyl0aGlzLmFkZEV2ZW50TGlzdGVuZXIoJ2xvYWRlbmQnLCgpPT57bGV0IGJvZHk9bnVsbDt0cnl7Ym9keT10aGlzLnJlc3BvbnNlVHlwZT09PSdqc29uJz90aGlzLnJlc3BvbnNlOkpTT04ucGFyc2UodGhpcy5yZXNwb25zZVRleHQpO31jYXRjaChfKXt9YWJz",
      "b3JiKGluZm8sdGhpcy5zdGF0dXMsYm9keSk7fSx7b25jZTp0cnVlfSk7cmV0dXJuIHNlbmQuYXBwbHkodGhpcyxhcmd1bWVudHMpO307CiAgZnVuY3Rpb24gc2V0VGV4dChub2RlLHRleHQpe2lmKG5vZGUudGV4dENvbnRlbnQhPT10ZXh0KW5vZGUudGV4dENvbnRlbnQ9dGV4dDt9CiAgZnVuY3Rpb24gc3luY0NvdW50cygpewogICAgZm9yKGNvbnN0IFtkZXRhaWxzLHJvd11vZiByb3dzKWlmKCFkZXRhaWxzLmlzQ29ubmVjdGVkfHwhcHJlZnMuY291bnQpe3Jvdy5yZW1vdmUoKTtyb3dzLmRlbGV0ZShkZXRhaWxzKTt9CiAgICBpZighcHJlZnMuY291bnQpcmV0dXJuOwogICAgZm9yKGNvbnN0IGRldGFpbHMgb2YgZG9jdW1lbnQucXVlcnlTZWxlY3RvckFsbCgnLmZ0LXRpY2tldC1kZXRhaWxzJykpewogICAgICBsZXQgcm93PXJvd3MuZ2V0KGRldGFpbHMpO2NvbnN0IHNvdXJjZT1bLi4uZGV0YWlscy5xdWVyeVNlbGVjdG9yQWxsKCd0cicpXS5maW5kKHJvdz0+Y2xlYW4ocm93LmNlbGxzWzBdPy50ZXh0Q29udGVudCkucmVwbGFjZSgvOiQvLCcnKT09PSdwb2NldCB2eWtvbnUnKTsKICAgICAgaWYoIXNvdXJjZSljb250aW51ZTsKICAgICAgaWYoIXJvdyl7cm93PWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3RyJyk7cm93LmRhdGFzZXQuZnl6aW9uRnRWaXNpdENvdW50PSd0cnVlJztjb25zdCBsYWJlbD1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCd0ZCcpLHZhbHVlPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3RkJyksc3Ryb25nPWRvY3VtZW50LmNyZWF0",
      "ZUVsZW1lbnQoJ3N0cm9uZycpO2xhYmVsLnRleHRDb250ZW50PSdQb8SNZXQgbsOhdsWhdMSbdjonO3ZhbHVlLmFwcGVuZChzdHJvbmcpO3Jvdy5hcHBlbmQobGFiZWwsdmFsdWUpO3NvdXJjZS5hZnRlcihyb3cpO3Jvd3Muc2V0KGRldGFpbHMscm93KTt9CiAgICAgIGNvbnN0IGNhcmQ9ZGV0YWlscy5jbG9zZXN0KCcucS1leHBhbnNpb24taXRlbScpLHRpdGxlPWNhcmQ/LnF1ZXJ5U2VsZWN0b3IoJy5mdC10aXRsZScpPy50ZXh0Q29udGVudHx8JycsZGF0ZU1hdGNoPS8oXGR7MSwyfVwuXHMqXGR7MSwyfVwuXHMqXGR7NH0pLy5leGVjKHRpdGxlKSxpc3N1ZWQ9ZGF0ZU1hdGNoP3BhcnNlRGF0ZShkYXRlTWF0Y2hbMV0pOm51bGw7CiAgICAgIGNvbnN0IGljcFJvdz1bLi4uZGV0YWlscy5xdWVyeVNlbGVjdG9yQWxsKCd0cicpXS5maW5kKHJvdz0+Y2xlYW4ocm93LmNlbGxzWzBdPy50ZXh0Q29udGVudCkucmVwbGFjZSgvOiQvLCcnKT09PSdpY3AnKSxpY3A9aWNwUm93Py5jZWxsc1sxXT8udGV4dENvbnRlbnQudHJpbSgpOwogICAgICBjb25zdCBub3JtYWxpemVkVGl0bGU9Y2xlYW4odGl0bGUpLnJlcGxhY2UoL1wuL2csJycpLGFjdGlvbnM9TnVtYmVyKHNvdXJjZS5jZWxsc1sxXT8udGV4dENvbnRlbnQudHJpbSgpKTsKICAgICAgY29uc3QgY2FuZGlkYXRlcz0oY2FjaGUuZ2V0KHBhdGllbnQoKSl8fFtdKS5maWx0ZXIodGlja2V0PT50aWNrZXQuZGF0ZT09PWlzc3VlZD8uZGF0ZSYmdGlja2V0LmljcD09PWljcCYmdGlja2V0LmRpYWdub3NpcyYmbm9y",
      "bWFsaXplZFRpdGxlLnNwbGl0KC9bXmEtejAtOV0rLykuaW5jbHVkZXModGlja2V0LmRpYWdub3NpcykmJnRpY2tldC5hY3Rpb25zPT09YWN0aW9ucyk7CiAgICAgIGNvbnN0IHZhbHVlPXJvdy5xdWVyeVNlbGVjdG9yKCdzdHJvbmcnKTsKICAgICAgaWYoY2FuZGlkYXRlcy5sZW5ndGg9PT0xJiZjYW5kaWRhdGVzWzBdLmNvdW50IT09bnVsbCl7c2V0VGV4dCh2YWx1ZSxTdHJpbmcoY2FuZGlkYXRlc1swXS5jb3VudCkpO3Jvdy50aXRsZT0nSmVkaW5lxI1uw6kgbsOhdsWhdMSbdnkgcyBhbGVzcG/FiCBqZWRuw61tIHphcHNhbsO9bSB2w71rb25lbSB0b2hvdG8gRlQgcG91a2F6dS4gVsOtY2UgdsO9a29uxa8gcMWZaSBqZWRuw6kgbsOhdsWhdMSbdsSbIHNlIHBvxI3DrXTDoSBqZWRub3UuIFN0YXYgcG9kbGUgcG9zbGVkbsOtaG8gbmHEjXRlbsOtIHBvdWthenUuJzt9CiAgICAgIGVsc2V7c2V0VGV4dCh2YWx1ZSwnTmVsemUgb3bEm8WZaXQnKTtyb3cudGl0bGU9Y2FuZGlkYXRlcy5sZW5ndGg+MT8nUG91a2F6IG5lbHplIGplZG5vem5hxI1uxJsgcMWZacWZYWRpdC4nOidQcm8gb3bEm8WZZW7DrSBwb8SNdHUgb2Jub3Z0ZSDDumRhamUgcG91a2F6xa8gdmUgRnl6aW9udS4gTsOhdsWhdMSbdnkgYmV6IHDFmWnFmWF6ZW7DvWNoIHbDvWtvbsWvIHNlIG5lemFwb8SNw610w6F2YWrDrS4nO30KICAgIH0KICB9CiAgZnVuY3Rpb24gc3luY0RlYWRsaW5lcygpewogICAgZm9yKGNvbnN0IFtmaWVsZCxoaW50XW9mIGhpbnRzKWlmKCFmaWVsZC5pc0Nvbm5lY3Rl",
      "ZHx8IXByZWZzLmRlYWRsaW5lKXtoaW50LnJlbW92ZSgpO2hpbnRzLmRlbGV0ZShmaWVsZCk7fQogICAgaWYoIXByZWZzLmRlYWRsaW5lKXJldHVybjsKICAgIGZvcihjb25zdCBmb3JtIG9mIGRvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGwoJ2Zvcm0ucS1mb3JtJykpewogICAgICBjb25zdCBmaWVsZHM9Wy4uLmZvcm0ucXVlcnlTZWxlY3RvckFsbCgnbGFiZWwucS1maWVsZCcpXTsKICAgICAgaWYoIWZpZWxkcy5zb21lKGZpZWxkPT5jbGVhbihmaWVsZC5xdWVyeVNlbGVjdG9yKCcucS1maWVsZF9fYmVmb3JlIHAnKT8udGV4dENvbnRlbnQpLnJlcGxhY2UoL1wqL2csJycpLnRyaW0oKT09PSdpY3AgemFkYXRlbGUnKXx8IWZpZWxkcy5zb21lKGZpZWxkPT5jbGVhbihmaWVsZC5xdWVyeVNlbGVjdG9yKCcucS1maWVsZF9fYmVmb3JlIHAnKT8udGV4dENvbnRlbnQpLnJlcGxhY2UoL1wqL2csJycpLnRyaW0oKT09PSdkYXR1bSBleHBpcmFjZScpKWNvbnRpbnVlOwogICAgICBjb25zdCBpc3N1ZT1maWVsZHMuZmlsdGVyKGZpZWxkPT5jbGVhbihmaWVsZC5xdWVyeVNlbGVjdG9yKCcucS1maWVsZF9fYmVmb3JlIHAnKT8udGV4dENvbnRlbnQpLnJlcGxhY2UoL1wqL2csJycpLnRyaW0oKT09PSdkYXR1bSB2eXN0YXZlbmknKTtpZihpc3N1ZS5sZW5ndGghPT0xKWNvbnRpbnVlOwogICAgICBjb25zdCBmaWVsZD1pc3N1ZVswXSxpbnB1dD1maWVsZC5xdWVyeVNlbGVjdG9yKCdpbnB1dC5xLWZpZWxkX19uYXRpdmUnKTtpZighaW5wdXQpY29udGludWU7CiAgICAg",
      "IGxldCBoaW50PWhpbnRzLmdldChmaWVsZCk7aWYoIWhpbnQpe2hpbnQ9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgncCcpO2hpbnQuZGF0YXNldC5meXppb25GdERlYWRsaW5lPSd0cnVlJztoaW50LnNldEF0dHJpYnV0ZSgncm9sZScsJ3N0YXR1cycpO2hpbnQuc3R5bGUuY3NzVGV4dD0nYm94LXNpemluZzpib3JkZXItYm94O3dpZHRoOjEwMCU7bWFyZ2luOjRweCAwIDEwcHg7cGFkZGluZzo1cHggOHB4O2JvcmRlci1sZWZ0OjJweCBzb2xpZCAjZGNlNGU4O2NvbG9yOiM1MjY1NzE7Zm9udDoxMnB4LzEuNDUgQXJpYWwsc2Fucy1zZXJpZic7bGV0IGFuY2hvcj1maWVsZDt3aGlsZShhbmNob3IucGFyZW50RWxlbWVudCE9PWZvcm0mJmFuY2hvci5wYXJlbnRFbGVtZW50Py5jbGFzc0xpc3QuY29udGFpbnMoJ3JvdycpKWFuY2hvcj1hbmNob3IucGFyZW50RWxlbWVudDthbmNob3IuYWZ0ZXIoaGludCk7aGludHMuc2V0KGZpZWxkLGhpbnQpO30KICAgICAgY29uc3QgZGF0ZT1wYXJzZURhdGUoaW5wdXQudmFsdWUpLG5vdz1wYXJzZURhdGUodG9kYXkoKSk7bGV0IHdhcm5pbmc9ZmFsc2UsdGV4dDsKICAgICAgaWYoIWlucHV0LnZhbHVlLnRyaW0oKSl0ZXh0PSdQbyB6YWTDoW7DrSBkYXRhIHZ5c3RhdmVuw60gem9icmF6w61tIDQwZGVubsOtIGxoxa90dSBwcm8gcHJ2bsOtIG7DoXbFoXTEm3Z1Lic7CiAgICAgIGVsc2UgaWYoIWRhdGUpe3dhcm5pbmc9dHJ1ZTt0ZXh0PSdEYXR1bSB2eXN0YXZlbsOtIG5lbsOtIHBsYXRuw6kuIExoxa90dSBuZWx6ZSB2eXBv",
      "xI3DrXRhdC4nO30KICAgICAgZWxzZXtjb25zdCBkYXlzPU1hdGgucm91bmQoKG5vdy5tcy1kYXRlLm1zKS84NjQwMDAwMCksbGFzdD1sYWJlbERhdGUobmV3IERhdGUoZGF0ZS5tcys0MCo4NjQwMDAwMCkudG9JU09TdHJpbmcoKS5zbGljZSgwLDEwKSk7d2FybmluZz1kYXlzPDB8fGRheXM+NDA7CiAgICAgICAgdGV4dD1kYXlzPDA/J0RhdHVtIHZ5c3RhdmVuw60gamUgdiBidWRvdWNub3N0aS4gWmtvbnRyb2x1anRlIGplai4nOmRheXM+NDA/J09kIHZ5c3RhdmVuw60gJytkYXlzKycgZG7DrS4gTGjFr3RhIDQwIGRuw60gcHJvIHBydm7DrSBuw6F2xaF0xJt2dSBza29uxI1pbGEgJytsYXN0KycgKHDFmWVrcm/EjWVuYSBvICcrKGRheXMtNDApKycgZG7DrSkuJzpkYXlzPT09NDA/J0RuZXMgamUgcG9zbGVkbsOtIGRlbiA0MGRlbm7DrSBsaMWvdHkgcHJvIHBydm7DrSBuw6F2xaF0xJt2dSAoJytsYXN0KycpLic6J09kIHZ5c3RhdmVuw60gJytkYXlzKycgZG7DrSB6IDQwLiBQcnZuw60gbsOhdsWhdMSbdmEgbmVqcG96ZMSbamkgJytsYXN0Kyc7IHpiw712w6EgJysoNDAtZGF5cykrJyBkbsOtLic7CiAgICAgIH0KICAgICAgc2V0VGV4dChoaW50LHRleHQpO2hpbnQuZGF0YXNldC53YXJuaW5nPVN0cmluZyh3YXJuaW5nKTtoaW50LnN0eWxlLmNvbG9yPXdhcm5pbmc/JyNhMzNkMmMnOicjNTI2NTcxJztoaW50LnN0eWxlLmJvcmRlckNvbG9yPXdhcm5pbmc/JyNkNjk3ODknOicjZGNlNGU4JzsKICAgIH0KICB9CiAgZnVuY3Rpb24gbW9kdWxlcygpewog",
      "ICAgaWYoY291bnRDb250cm9sPy5pc0Nvbm5lY3RlZCYmZGVhZGxpbmVDb250cm9sPy5pc0Nvbm5lY3RlZClyZXR1cm47CiAgICBjb25zdCByb290PVsuLi5kb2N1bWVudC5kb2N1bWVudEVsZW1lbnQuY2hpbGRyZW5dLm1hcChub2RlPT5ub2RlLnNoYWRvd1Jvb3QpLmZpbmQocm9vdD0+cm9vdD8ucXVlcnlTZWxlY3RvcignI3BsdXMtYm9va2luZ01vZHVsZScpKTsKICAgIGNvbnN0IGdyb3VwPXJvb3Q/LnF1ZXJ5U2VsZWN0b3IoJyNwbHVzLWJvb2tpbmdNb2R1bGUnKT8uY2xvc2VzdCgnZGV0YWlscycpPy5xdWVyeVNlbGVjdG9yKCcucGx1cy1zd2l0Y2hlcycpO2lmKCFncm91cClyZXR1cm47CiAgICBmb3IoY29uc3QgW2tleSxpZCx0ZXh0XW9mIFtbJ2NvdW50JywncGx1cy1mdFZpc2l0Q291bnQnLCdQb8SNZXQgbsOhdsWhdMSbdiB1IEZUIHBvdWthenUnXSxbJ2RlYWRsaW5lJywncGx1cy1mdEFjY2VwdGFuY2VEZWFkbGluZScsJ0xoxa90YSA0MCBkbsOtIHDFmWkgcMWZaWpldMOtIEZUIHBvdWthenUnXV0pewogICAgICBjb25zdCBsYWJlbD1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdsYWJlbCcpLGlucHV0PWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2lucHV0Jyk7aW5wdXQudHlwZT0nY2hlY2tib3gnO2lucHV0LmlkPWlkO2lucHV0LmNoZWNrZWQ9cHJlZnNba2V5XTtpbnB1dC5vbmNoYW5nZT0oKT0+e3ByZWZzW2tleV09aW5wdXQuY2hlY2tlZDtzYXZlKCk7fTtsYWJlbC5hcHBlbmQoaW5wdXQsJyAnK3RleHQpO2dyb3VwLmluc2VydEJlZm9yZShs",
      "YWJlbCxncm91cC5xdWVyeVNlbGVjdG9yKCdmaWVsZHNldCcpKTtpZihrZXk9PT0nY291bnQnKWNvdW50Q29udHJvbD1pbnB1dDtlbHNlIGRlYWRsaW5lQ29udHJvbD1pbnB1dDsKICAgIH0KICB9CiAgZnVuY3Rpb24gc3luYygpe3F1ZXVlZD1mYWxzZTtjb25zdCBjdXJyZW50PXBhdGllbnQoKTtpZihjdXJyZW50IT09bGFzdFBhdGllbnQpe2NhY2hlLmNsZWFyKCk7bGFzdFBhdGllbnQ9Y3VycmVudDt9bW9kdWxlcygpO3N5bmNDb3VudHMoKTtzeW5jRGVhZGxpbmVzKCk7fQogIGZ1bmN0aW9uIHNjaGVkdWxlKCl7aWYocXVldWVkKXJldHVybjtxdWV1ZWQ9dHJ1ZTtzZXRUaW1lb3V0KHN5bmMsODApO30KICBmdW5jdGlvbiBzdGFydCgpe25ldyBNdXRhdGlvbk9ic2VydmVyKHNjaGVkdWxlKS5vYnNlcnZlKGRvY3VtZW50LmJvZHkse2NoaWxkTGlzdDp0cnVlLHN1YnRyZWU6dHJ1ZX0pO2RvY3VtZW50LmFkZEV2ZW50TGlzdGVuZXIoJ2lucHV0JyxzY2hlZHVsZSx0cnVlKTtkb2N1bWVudC5hZGRFdmVudExpc3RlbmVyKCdjaGFuZ2UnLHNjaGVkdWxlLHRydWUpO3NldEludGVydmFsKHNjaGVkdWxlLDEwMDApO3N5bmMoKTt9CiAgaWYoZG9jdW1lbnQucmVhZHlTdGF0ZT09PSdsb2FkaW5nJylkb2N1bWVudC5hZGRFdmVudExpc3RlbmVyKCdET01Db250ZW50TG9hZGVkJyxzdGFydCx7b25jZTp0cnVlfSk7ZWxzZSBzdGFydCgpOwp9KSgpOwoKCi8vIEdyb3VwIHRoZSBleGlzdGluZyBjb250cm9sczsgdGhlaXIgdmFsdWVzIGFuZCBldmVudCBoYW5kbGVycyBz",
      "dGF5IGF0dGFjaGVkLgooKCkgPT4gewogICd1c2Ugc3RyaWN0JzsKICBpZih0eXBlb2YgZG9jdW1lbnQ9PT0ndW5kZWZpbmVkJ3x8d2luZG93Ll9fZnl6aW9uU3RhYmxlTW9kdWxlQ2F0ZWdvcmllcylyZXR1cm47CiAgd2luZG93Ll9fZnl6aW9uU3RhYmxlTW9kdWxlQ2F0ZWdvcmllcz10cnVlOwogIGNvbnN0IGRlZmluaXRpb25zPVsKICAgIFsncGx1cy1zZWFyY2gtbW9kdWxlcycsJ0hsZWTDoW7DrSB0ZXJtw61uxa8nLFsncGx1cy1pbmNsdWRlT3ZlcnRpbWUnLCdwbHVzLXNlcmllc01vZHVsZSddXSwKICAgIFsncGx1cy1icmFuY2gtbW9kdWxlcycsJ0Jsb2thY2UgcG9kbGUgcG9ib8SNa3knLFsncGx1cy1ibG9ja0Jvcm92YW55JywncGx1cy1ibG9ja1RzJ11dLAogICAgWydwbHVzLWJvb2tpbmctbW9kdWxlcycsJ1DFmcOtcHJhdmEgbsOhdsWhdMSbdnknLFsncGx1cy1ib29raW5nTW9kdWxlJywncGx1cy1zaG93UHJlcGFyYXRpb25NZXNzYWdlcyddXSwKICAgIFsncGx1cy1mdC1tb2R1bGVzJywnRlQgcG91a2F6eScsWydwbHVzLXZvdWNoZXJDb3VudGVyJywncGx1cy1mdFZpc2l0Q291bnQnLCdwbHVzLWZ0QWNjZXB0YW5jZURlYWRsaW5lJ11dLAogICAgWydwbHVzLXJlcG9ydC1tb2R1bGVzJywnWsOhdsSbcmXEjW7DqSB6cHLDoXZ5JyxbJ3BsdXMtcmVwb3J0UHJpbnQnLCdwbHVzLXJlcG9ydENsZWFudXAnXV0sCiAgICBbJ3BsdXMtY2FsZW5kYXItbW9kdWxlcycsJ0thbGVuZMOhxZkgYSB0ZXJhcGV1dGknLFsncGx1cy1jYWxlbmRhcldlZWtMYWJl",
      "bCcsJ3BsdXMtdGhlcmFwaXN0c01vZHVsZScsJ3BsdXMtdGhlcmFwaXN0QXV0b0hpZGUnXV0KICBdOwogIGZ1bmN0aW9uIHN5bmMoKXsKICAgIGNvbnN0IHJvb3Q9Wy4uLmRvY3VtZW50LmRvY3VtZW50RWxlbWVudC5jaGlsZHJlbl0ubWFwKG5vZGU9Pm5vZGUuc2hhZG93Um9vdCkuZmluZChyb290PT5yb290Py5nZXRFbGVtZW50QnlJZCgncGx1cy1ib29raW5nTW9kdWxlJykpOwogICAgY29uc3QgcGFyZW50PXJvb3Q/LmdldEVsZW1lbnRCeUlkKCdwbHVzLWJvb2tpbmdNb2R1bGUnKT8uY2xvc2VzdCgnZGV0YWlscycpPy5xdWVyeVNlbGVjdG9yKCcucGx1cy1zd2l0Y2hlcycpOwogICAgaWYoIXBhcmVudClyZXR1cm47CiAgICBpZighcm9vdC5nZXRFbGVtZW50QnlJZCgncGx1cy1jYXRlZ29yeS1zdHlsZScpKXsKICAgICAgY29uc3Qgc3R5bGU9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnc3R5bGUnKTtzdHlsZS5pZD0ncGx1cy1jYXRlZ29yeS1zdHlsZSc7CiAgICAgIHN0eWxlLnRleHRDb250ZW50PScucGx1cy1tb2R1bGUtZ3JvdXB7bWluLXdpZHRoOjA7bWFyZ2luOjEwcHggMDtwYWRkaW5nOjhweCAxMnB4O2JvcmRlcjoxcHggc29saWQgI2Q5ZTFlODtib3JkZXItcmFkaXVzOjhweH0ucGx1cy1tb2R1bGUtZ3JvdXAgbGVnZW5ke3BhZGRpbmc6MCA1cHg7Zm9udC13ZWlnaHQ6NjAwfSc7cm9vdC5hcHBlbmQoc3R5bGUpOwogICAgfQogICAgZGVmaW5pdGlvbnMuZm9yRWFjaCgoW2lkLHRpdGxlLGlkc10saW5kZXgpPT57CiAgICAgIGxldCBncm91cD1y",
      "b290LmdldEVsZW1lbnRCeUlkKGlkKTsKICAgICAgaWYoIWdyb3VwKXtncm91cD1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdmaWVsZHNldCcpO2dyb3VwLmlkPWlkO2dyb3VwLmNsYXNzTmFtZT0ncGx1cy1tb2R1bGUtZ3JvdXAnO2NvbnN0IGxlZ2VuZD1kb2N1bWVudC5jcmVhdGVFbGVtZW50KCdsZWdlbmQnKTtsZWdlbmQudGV4dENvbnRlbnQ9dGl0bGU7Z3JvdXAuYXBwZW5kKGxlZ2VuZCk7cGFyZW50LmFwcGVuZChncm91cCk7fQogICAgICBsZXQgYXQ9MTsKICAgICAgZm9yKGNvbnN0IGNvbnRyb2xJZCBvZiBpZHMpe2NvbnN0IGxhYmVsPXJvb3QuZ2V0RWxlbWVudEJ5SWQoY29udHJvbElkKT8uY2xvc2VzdCgnbGFiZWwnKTtpZihsYWJlbCYmZ3JvdXAuY2hpbGRyZW5bYXRdIT09bGFiZWwpZ3JvdXAuaW5zZXJ0QmVmb3JlKGxhYmVsLGdyb3VwLmNoaWxkcmVuW2F0XXx8bnVsbCk7aWYobGFiZWwpYXQrKzt9CiAgICAgIGlmKHBhcmVudC5jaGlsZHJlbltpbmRleF0hPT1ncm91cClwYXJlbnQuaW5zZXJ0QmVmb3JlKGdyb3VwLHBhcmVudC5jaGlsZHJlbltpbmRleF18fG51bGwpOwogICAgfSk7CiAgfQogIGZ1bmN0aW9uIHN0YXJ0KCl7c3luYygpO3NldEludGVydmFsKHN5bmMsMTAwMCk7fQogIGlmKGRvY3VtZW50LnJlYWR5U3RhdGU9PT0nbG9hZGluZycpZG9jdW1lbnQuYWRkRXZlbnRMaXN0ZW5lcignRE9NQ29udGVudExvYWRlZCcsc3RhcnQse29uY2U6dHJ1ZX0pO2Vsc2Ugc3RhcnQoKTsKfSkoKTs=",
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
      const summary=document.createElement('summary');summary.textContent='Aktualizace Fyzion+ · 2.2';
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
      const linkDrive=document.createElement('a');linkDrive.href='https://drive.google.com/drive/folders/1vqCDi5CqynVrmN6qOq5kyHE6Z-l9rGZX';linkDrive.target='_blank';linkDrive.rel='noopener noreferrer';linkDrive.textContent='Otevřít složku na Google Drive';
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
    const line=reportLines(copy).find(line=>/^s\s*po[zy]dravem(?:\s|[,.:!]|$)/.test(clean(line.text)));
    if(!line)return;
    const first=line.parts[0],range=document.createRange();range.setStart(first.node,first.start);range.setEnd(copy,copy.childNodes.length);range.deleteContents();pruneEmpty(copy);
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
      if(image){try{const url=new URL(image,location.href);if(['https:','blob:'].includes(url.protocol)||/^data:image\/(png|jpeg|gif|webp);base64,/i.test(image))node.setAttribute('src',url.href);}catch(_){} }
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
  function parseDate(raw){
    let date=String(raw||'').trim();const match=/^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})$/.exec(date);
    if(match)date=match[3]+'-'+match[2].padStart(2,'0')+'-'+match[1].padStart(2,'0');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||date.startsWith('0000'))return null;
    const ms=Date.parse(date+'T12:00:00Z');return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===date?{date,ms}:null;
  }
  function today(){return new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague',year:'numeric',month:'2-digit',day:'2-digit'}).format(Date.now());}
  const labelDate=date=>{const [y,m,d]=date.split('-');return Number(d)+'. '+Number(m)+'. '+y;};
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
    const list=info.ticketId?[body]:body;if(!Array.isArray(list)){cache.delete(info.patientId);schedule();return;}
    let tickets=info.ticketId?(cache.get(info.patientId)||[]):[];
    for(const item of list){if(!item||!item.id)continue;const raw=String(item.issue_date||'');
      const localDate=raw.includes('T')&&Number.isFinite(Date.parse(raw))?new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(raw)):raw;
      const issued=parseDate(localDate);
      const entry={id:String(item.id),date:issued?.date||null,diagnosis:clean(item.diagnosis?.code_with_dot||item.diagnosis?.code).replace(/\./g,''),icp:String(item.insurance_workspace?.icp||''),actions:item.actions_count_total,count:countVisits(item.ft_actions),loaded:Date.now()};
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
      if(!source)continue;
      if(!row){row=document.createElement('tr');row.dataset.fyzionFtVisitCount='true';const label=document.createElement('td'),value=document.createElement('td'),strong=document.createElement('strong');label.textContent='Počet návštěv:';value.append(strong);row.append(label,value);source.after(row);rows.set(details,row);}
      const card=details.closest('.q-expansion-item'),title=card?.querySelector('.ft-title')?.textContent||'',dateMatch=/(\d{1,2}\.\s*\d{1,2}\.\s*\d{4})/.exec(title),issued=dateMatch?parseDate(dateMatch[1]):null;
      const icpRow=[...details.querySelectorAll('tr')].find(row=>clean(row.cells[0]?.textContent).replace(/:$/,'')==='icp'),icp=icpRow?.cells[1]?.textContent.trim();
      const normalizedTitle=clean(title).replace(/\./g,''),actions=Number(source.cells[1]?.textContent.trim());
      const candidates=(cache.get(patient())||[]).filter(ticket=>ticket.date===issued?.date&&ticket.icp===icp&&ticket.diagnosis&&normalizedTitle.split(/[^a-z0-9]+/).includes(ticket.diagnosis)&&ticket.actions===actions);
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
    ['plus-branch-modules','Blokace podle pobočky',['plus-blockBorovany','plus-blockTs']],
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

"use strict";

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const motion = matchMedia("(prefers-reduced-motion: reduce)");
const query = new URL(location.href).searchParams;
let zh = query.get("lang") === "zh";
const t = (en, cn) => zh ? cn : en;
const icon = name => '<svg class="icon" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
const clamp = (x, last) => Math.max(0, Math.min(x, last));
const time = s => Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
const frame = (s, duration) => clamp(Math.floor(s * 20 + 1e-4), Math.round(duration * 20) - 1);
const film = $("#film");
const diagram = $("#diagram");
let expanded = null;

function label(node, text) {
  node.setAttribute("aria-label", text);
  if (node.tagName === "BUTTON") node.title = text;
}

function group(selector, selected, update) {
  const el = $(selector);
  const buttons = $$("button", el);
  function select(key) {
    for (const b of buttons) b.setAttribute("aria-pressed", b.dataset.key === key);
  }
  select(selected);
  for (const b of buttons) {
    b.addEventListener("click", () => {
      if (b.getAttribute("aria-pressed") === "true") return;
      select(b.dataset.key);
      update(b.dataset.key);
    });
  }
  el.addEventListener("keydown", arrowNavigate);
}

function arrowNavigate(e) {
  if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
  const options = $$("button", e.currentTarget);
  const index = options.indexOf(e.target);
  if (index < 0) return;
  e.preventDefault();
  const next = options[(index + (e.key === "ArrowRight" ? 1 : -1) + options.length) % options.length];
  next.focus({preventScroll:true});
  next.click();
}

// Each comparison uses one side-by-side film. Both views therefore share every
// seek, pause and playback-rate change, even when the connection stalls.
const bufferedFilms = new Map();
function bufferedSource(file) {
  if (!bufferedFilms.has(file)) {
    const result = fetch(file, {cache:"force-cache"}).then(response => {
      if (!response.ok) throw new Error("Clip unavailable");
      return response.blob();
    }).then(blob => URL.createObjectURL(blob) + "#" + file);
    bufferedFilms.set(file,result);
    result.catch(() => bufferedFilms.delete(file));
  }
  return bufferedFilms.get(file);
}
function makePlayer(id, seconds, step) {
  const el = $(id);
  const video = $("video", el);
  const controls = $(".controls", el);
  const message = $(".player-error", el);
  const big = $(".big-play", el);
  const compare = id === "#pair";
  const button = (name, content) => '<button type="button" data-fn="' + name + '">' + content + '</button>';
  controls.innerHTML = button("play", icon("play")) + button("restart", icon("restart")) +
    '<input type="range" class="seek" step="0.05" min="0" value="0">' +
    '<div class="time"><span></span><small></small></div>' +
    (compare ? button("paths",icon("path") + "<span></span>") : "") +
    button("speed","") + button("expand",icon("expand"));
  const btn = name => $('[data-fn="' + name + '"]', el);
  const seek = $(".seek", controls);
  const pace = [1,1.5,2,.5];
  let speed = 0;
  let duration = seconds;
  let position = 0;
  let playing = !motion.matches && !navigator.connection?.saveData;
  let visible = false;
  let still = true;
  let request = 0;
  let waitingSeek = null;
  let lastFrame = -1;
  let url = video.getAttribute("src");
  let tickID;
  let recovering = false;
  const pausedByPage = () => !visible || document.hidden || film.open || diagram.open || (expanded && expanded !== el);
  function reflect() {
    const running = !video.paused && !video.ended;
    btn("play").innerHTML = icon(running ? "pause" : "play");
    const name = running ? t("Pause", "暂停") : t("Play", "播放");
    label(btn("play"), name);
    label(big, t("Play","播放"));
    big.hidden = running || !video.paused || (!still && position > 0 && !video.ended);
    if (video.error) big.hidden = true;
    label(btn("restart"), t("Replay from the start","从头重播"));
    label(seek, t("Video position","播放位置"));
    const full = expanded === el;
    btn("expand").innerHTML = icon(full ? "contract" : "expand");
    label(btn("expand"), full ? t("Exit large view","退出放大") : t("Large view","放大播放"));
    btn("speed").textContent = pace[speed] + "×";
    label(btn("speed"), t("Playback speed, ","播放速度，") + pace[speed] + t(" times"," 倍"));
    $(".time small",el).textContent = "/ " + time(duration);
  }
  function draw(force = false) {
    if (waitingSeek === null && !still && video.readyState >= 1) position = video.currentTime;
    const i = frame(position,duration);
    if (i === lastFrame && !force) return;
    lastFrame = i;
    seek.max = duration;
    seek.value = position;
    seek.style.setProperty("--played", 100 * position / duration + "%");
    $(".time span",el).textContent = time(position);
    seek.setAttribute("aria-valuetext",time(position) + " / " + time(duration));
    step(i, still);
  }
  function tick() {
    draw();
    if (!video.paused && !video.ended) tickID = requestAnimationFrame(tick);
  }
  function sync() {
    if (!url || recovering || pausedByPage() || !playing) {
      video.pause();
      return;
    }
    if (!video.paused || video.error) return;
    const old = request;
    video.muted = true;
    video.playbackRate = pace[speed];
    video.play().catch(error => {
      if (old !== request || error.name === "AbortError") return;
      playing = false;
      reflect();
    });
  }
  function seekIfReady() {
    if (waitingSeek === null || recovering) return;
    if (video.readyState < 1) {
      video.preload="auto";
      return;
    }
    // Local static servers may omit byte ranges. Buffer only if a real seek
    // needs them. On a host with Range support, the player streams normally.
    const noRanges = video.seekable.length === 0 || video.seekable.end(0) === 0;
    if (waitingSeek > 0 && noRanges && location.protocol !== "file:" && !video.src.startsWith("blob:")) {
      const old = request;
      recovering = true;
      video.pause();
      bufferedSource(url).then(src => {
        if (old !== request) return;
        recovering = false;
        video.src = src;
        video.preload = "auto";
        video.load();
        sync();
      }).catch(() => {
        if (old !== request) return;
        recovering = false;
        waitingSeek = null;
        message.hidden = false;
        message.textContent = t("Unable to seek. Try replaying the clip.", "暂时无法跳转，请从头重播。");
        sync();
      });
      return;
    }
    video.currentTime=waitingSeek;
    waitingSeek=null;
  }
  function jump(value, resume) {
    position = clamp(value, duration);
    still = false;
    waitingSeek=position;
    seekIfReady();
    if (resume !== undefined) playing = resume;
    draw(true);
    reflect();
    sync();
  }
  function toggle() {
    playing = video.paused || video.ended;
    if (playing && video.ended) jump(0,true);
    else sync();
  }
  function change(file, length, poster, keep = false) {
    request++;
    recovering=false;
    const at = keep ? position : 0;
    video.pause();
    message.hidden = true;
    if (poster) video.poster = poster;
    else video.removeAttribute("poster");
    url = file;
    duration = length;
    position = at;
    still = !at && Boolean(poster);
    waitingSeek = at || (!poster ? 0 : null);
    video.src = file;
    video.load();
    reflect();
    draw(true);
    sync();
  }
  function enlarge() {
    const open = expanded !== el;
    el.classList.toggle("expanded",open);
    expanded = open ? el : null;
    if (open) {
      el.setAttribute("role","dialog");
      el.setAttribute("aria-modal","true");
      label(el, compare ? t("Paired demos","配对演示") : t("Sequences","多步执行"));
    } else {
      el.removeAttribute("role");
      el.removeAttribute("aria-modal");
      el.removeAttribute("aria-label");
    }
    for (const other of $$("header,footer,main>*,.paired>.caption,.paired>h2,#plans>h2,#plans>.lead,#sequences,#plan-caption,.skip")) {
      if (!other.contains(el)) other.inert = open;
    }
    reflect();
    btn("expand").focus({preventScroll:true});
    document.dispatchEvent(new Event("playerresize"));
  }
  btn("play").onclick = toggle;
  btn("restart").onclick = () => jump(0,true);
  btn("expand").onclick = enlarge;
  btn("speed").onclick = () => {
    speed = (speed + 1) % pace.length;
    video.playbackRate = pace[speed];
    reflect();
  };
  seek.addEventListener("input", () => jump(Number(seek.value)));
  $(".screen",el).onclick = toggle;
  el.addEventListener("keydown", ev => {
    if (ev.key === "Escape" && expanded === el) enlarge();
    if (ev.key === " " && !ev.target.closest("button,select,input")) {
      ev.preventDefault();toggle();
    }
  });
  video.addEventListener("loadedmetadata", () => {
    if (Number.isFinite(video.duration)) duration = video.duration;
    video.playbackRate = pace[speed];
    seekIfReady();
    reflect();draw(true);
  });
  video.addEventListener("playing", () => {
    still = false;
    reflect();
    cancelAnimationFrame(tickID);
    tick();
  });
  video.addEventListener("seeked", () => draw(true));
  video.addEventListener("pause", () => {
    cancelAnimationFrame(tickID);
    reflect();draw(true);
  });
  video.addEventListener("ended", () => {
    draw(true);
    if (compare && !motion.matches && playing && !pausedByPage()) {
      const current = request;
      setTimeout(() => {
        if (current === request && video.ended && playing && !pausedByPage()) jump(0,true);
      }, 1050);
    } else {
      playing = false;
      reflect();
    }
  });
  video.addEventListener("error", () => {
    if (!url) return;
    message.hidden = false;
    message.innerHTML = '<a href="' + url + '" download>' + t("Download the MP4 recording", "下载 MP4 录像") + '</a>';
    reflect();
  });
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting && entry.intersectionRatio >= .21;
    sync();
  }, {threshold:[0,.21]});
  observer.observe($(".screen",el));
  document.addEventListener("visibilitychange",sync);
  document.addEventListener("playerresize",sync);
  motion.addEventListener("change",() => {if(motion.matches){playing=false;sync()}});
  return {change, jump, sync, refresh() {reflect();draw(true)}, get tracks() {return btn("paths")}};
}

let task = query.get("demo") === "fork" ? "fork" : "swap";
let wrist = false;
let spatial = false;
let pathOn = true;
let trailNodes = [];
const overlay = $(".tracks");

function chooseTracks() {
  overlay.replaceChildren();
  trailNodes = tracks[task].map((track,index) => {
    const [x,y] = track.target;
    const color = ["#ef6338","#00a890"][index];
    const g = document.createElementNS("http://www.w3.org/2000/svg","g");
    g.innerHTML = '<circle cx="'+x+'" cy="'+y+'" r="22" fill="none" stroke="#fff" stroke-width="3.6"/>' +
      '<circle cx="'+x+'" cy="'+y+'" r="22" fill="none" stroke="'+color+'" stroke-width="1.95"/>' +
      '<g stroke-linecap="round" stroke-linejoin="round" fill="none">' +
      '<polyline stroke="#fff" stroke-width="3.9"/><polyline stroke="'+color+'" stroke-width="2.15"/></g>' +
      '<circle r="3.9" fill="'+color+'" stroke="#fff" stroke-width="1.3"/>';
    overlay.append(g);
    return {group:g, lines:$$("polyline",g), point:$("circle:last-child",g), path:track.path};
  });
}

// Reproject a fixed-size wire cube around each logged anchor. The cubes
// visualize point estimates. They do not estimate object extents.
const cubes = $(".cubes");
const cubeCtx = cubes.getContext("2d");
function cube(ctx, center, basis, color, offset) {
  const [x,y,z] = center;
  const vertices = [];
  for (let i=0; i<8; i++) {
    const [dx,dy,dz] = basis.map(row => row.reduce((s,v,k) => s + (i & (1 << k) ? v : -v),0));
    vertices.push([(x*z+dx)/(z+dz)+offset,(y*z+dy)/(z+dz)]);
  }
  ctx.save();
  ctx.lineJoin="round";
  ctx.strokeStyle="white";
  ctx.lineWidth=1.2;
  ctx.shadowColor="rgba(0,0,0,.23)";
  ctx.shadowBlur=2;
  for (let a=0;a<8;a++) {
    for (const axis of [1,2,4]) {
      const b=a|axis;
      if (a===b) continue;
      ctx.setLineDash(a===0?[2,1.8]:[]);
      ctx.beginPath();ctx.moveTo(...vertices[a]);ctx.lineTo(...vertices[b]);ctx.stroke();
    }
  }
  ctx.setLineDash([]);
  ctx.fillStyle=color;
  ctx.beginPath();ctx.arc(x+offset,y,4.45,0,Math.PI*2);ctx.fill();ctx.stroke();
  ctx.restore();
}
function projectFrame(ctx, kind, i) {
  estimates[kind].forEach(({points,basis},side)=>{
    const tick = points[clamp(Math.floor(i/4),points.length-1)];
    cube(ctx,tick[1],basis,"#008e7a",side*256);
    cube(ctx,tick[0],basis,"#e54c21",side*256);
  });
}
function drawPaths(i,poster) {
  cubes.hidden=!spatial || !pathOn;
  if (!cubes.hidden) {
    cubeCtx.setTransform(cubes.width/512,0,0,cubes.height/208,0,0);
    cubeCtx.clearRect(0,0,512,208);
    projectFrame(cubeCtx,task,poster?(task==="swap"?35:41):i);
  }
  overlay.style.display = pathOn && !wrist && !spatial ? "block" : "none";
  if (wrist || spatial || !pathOn) return;
  if (poster) i = task === "swap" ? 35 : 41;
  for (const node of trailNodes) {
    const last = node.path.length - 1, n = Math.min(last,i);
    const opacity = clamp(1 - Math.max(0,i - last - 7) / 16,1);
    node.group.style.opacity = opacity;
    if (opacity === 0) continue;
    const coords = node.path.slice(0,n+1).join(" ");
    for (const line of node.lines) line.setAttribute("points",coords);
    node.point.setAttribute("cx",node.path[n][0]);
    node.point.setAttribute("cy",node.path[n][1]);
  }
}

const pair = makePlayer("#pair",11.05,drawPaths);
function pairText() {
  const swap = task === "swap";
  const sentences = swap ?
    t(["Put the <strong>ketchup bottle</strong> on the plate.","Put the <strong>barbecue sauce bottle</strong> on the plate."],
      ["把<strong>番茄酱瓶</strong>放到盘子上。","把<strong>烧烤酱瓶</strong>放到盘子上。"]) :
    t(["Put the ketchup bottle <strong>on the plate</strong>.","Put the ketchup bottle <strong>in the basket</strong>."],
      ["把番茄酱瓶放到<strong>盘子上</strong>。","把番茄酱瓶放进<strong>篮子里</strong>。"]);
  $$("#pair-words div").forEach((d,i) => {d.innerHTML=sentences[i]});
  const desc = swap ?
    t("Before contact, the two trials start with identical views and robot states. Only the requested object changes.",
      "接触前，两次试验的观测和机器人状态完全相同。指令只改变要抓取的物体。") :
    t("After a stable grasp, both trials resume from the same snapshot. The robot holds the same bottle in the same pose. Only the destination changes.",
      "抓稳后，两次试验都从同一快照恢复。物体、抓姿和运动历史相同，指令只改变放置目标。");
  $("#demo-caption").textContent = desc;
  label($("#twins"),desc+" "+$("#pair-words").innerText);
  pair.tracks.setAttribute("aria-pressed", pathOn);
  pair.tracks.hidden = wrist;
  $(".anchor-key").hidden=!spatial || !pathOn;
  $("#pair-words").classList.toggle("role-colors",spatial);
  if (spatial) {
    $$("#pair-words div").forEach((node,i) => {
      const obj = swap && i ? t("barbecue sauce bottle","烧烤酱瓶") : t("ketchup bottle","番茄酱瓶");
      const dest = !swap && i ? t("in the basket","放进篮子里") : t("on the plate","放到盘子上");
      node.innerHTML=t("Put the ","把")+"<strong>"+obj+"</strong>"+t(" ","")+"<strong>"+dest+"</strong>"+t(".","。");
    });
  }
  const trackText = spatial ? t("Anchors","锚点") : swap ? t("Gripper path","夹爪轨迹") : t("Bottle path","瓶子轨迹");
  $("span",pair.tracks).textContent = trackText;
  label(pair.tracks,trackText);
  pair.refresh();
}
function loadPair(keep) {
  chooseTracks();
  pair.change("media/" + task + (wrist ? "-wrist" : "") + ".mp4",
    task === "swap" ? 11.05 : 6.8, wrist ? null : "media/" + task + ".webp",keep);
  pairText();
}
group("#tasks",task,key => {
  task=key;
  loadPair(false);
});
function camera(view) {
  const switchedCamera = wrist !== (view === "wrist");
  $("#view").value=view;
  for (const b of $$("#lenses button")) b.setAttribute("aria-pressed",b.dataset.key===view);
  wrist=view === "wrist";
  spatial=view === "anchors";
  pathOn=true;
  if (switchedCamera) loadPair(true);
  else pairText();
}
group("#lenses","external",camera);
$("#view").onchange = e => camera(e.target.value);
pair.tracks.onclick = () => {
  pathOn=!pathOn;
  pairText();
};
if (task === "fork") loadPair(false); else chooseTracks();

// Recorded subtask boundaries in control steps. These movies share the same
// 20 Hz clock as the paired clips, without interpolating new robot states.
const sequences = {
  kitchen: {
    boundaries:[0,123,291],duration:22.5,
    labels:() => t(["External view","Wrist view"],["外部相机","腕部相机"]),
    steps:() => t(["Put the wine bottle on top of the cabinet.","Put the cream cheese on the plate.","Put the bowl on the stove."],
      ["把葡萄酒瓶放到柜子上。","把奶油奶酪放到盘子上。","把碗放到炉灶上。"]),
    note:() => t("Two views of one continuous run. The robot completes all three placements in 437 control steps.",
      "两台相机记录了同一次连续操作。机器人在 437 个控制步内依次完成三次放置。")
  },
  packing: {
    boundaries:[0,138],duration:13.85,
    labels:() => t(["Then add tomato sauce","Then add butter"],["接着装入番茄酱","接着装入黄油"]),
    steps:() => t(["Put the soup can in the basket.","Add tomato sauce (left) or butter (right)."],
      ["把汤罐放进篮子。","左边装入番茄酱，右边装入黄油。"]),
    note:() => t("The first 138 control steps are identical. With the soup can already in the basket, the second instruction changes what the robot picks up next.",
      "两次执行的前 138 个控制步完全一致。汤罐入篮后，第二条指令决定机器人接下来拿哪件物体。")
  }
};
let plan = "kitchen";
let loaded = false;
const sequence = makePlayer("#sequence",sequences[plan].duration,i => {
  const active = sequences[plan].boundaries.filter(start => i >= start).length - 1;
  $$(".chapters button").forEach((b,k)=> {
    const on = String(active === k);
    if (b.getAttribute("aria-pressed")!==on) b.setAttribute("aria-pressed",on);
  });
});
function loadPlan() {
  loaded = true;
  sequence.change("media/"+plan+".mp4",sequences[plan].duration,"media/"+plan+".webp");
}
function sequenceText() {
  const current = sequences[plan];
  $$(".sequence-labels span").forEach((node,i) => {node.textContent=current.labels()[i]});
  const container = $(".chapters");
  container.replaceChildren();
  current.steps().forEach((text,i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.innerHTML = "<b>"+(i+1)+"</b> <span>"+text+"</span>";
    b.onclick = () => {
      if (!loaded) loadPlan();
      sequence.jump(current.boundaries[i]/20,true);
    };
    container.append(b);
  });
  $("#plan-caption").textContent = current.note();
  label($("#long"),current.note()+" "+current.steps().join(" "));
  sequence.refresh();
}
group("#sequences",plan,key => {plan=key; loadPlan(); sequenceText()});
$(".chapters").addEventListener("keydown",arrowNavigate);
const nearPlan = new IntersectionObserver(entries => {
  if (entries.some(e=>e.isIntersecting)) {
    if (!loaded) loadPlan();
    nearPlan.disconnect();
  }
},{rootMargin:"380px 0px"});
nearPlan.observe($("#sequence"));

// First observation of each request. Color values are calculated from saved
// model weights, using a common reference maximum within each comparison.
const background = {};
const palette = [[34,42,69],[40,105,154],[56,214,201],[255,255,140],[255,116,59]];
function paint(canvas,base,numbers) {
  const size = Math.sqrt(numbers.length);
  const grid = document.createElement("canvas");
  grid.width=grid.height=size;
  let context = grid.getContext("2d");
  const image = context.createImageData(size,size);
  numbers.forEach((a,i) => {
    const weight = Math.sqrt(a/65535);
    const k = Math.min(3,Math.floor(weight*4));
    const p = weight*4-k;
    for (let c=0;c<3;c++) image.data[i*4+c]=(1-p)*palette[k][c]+p*palette[k+1][c];
    image.data[i*4+3]=Math.round(255*(.40+.51*weight));
  });
  context.putImageData(image,0,0);
  context = canvas.getContext("2d");
  context.clearRect(0,0,512,512);
  context.imageSmoothingEnabled = true;
  context.drawImage(base,0,0,512,512);
  context.drawImage(grid,0,0,512,512);
}
let phase = "swap";
let variant = 0;
const mapValues = () => maps[phase][variant];
function drawMaps() {
  const base = background[phase];
  if (!base?.naturalWidth) return;
  const changes = phase === "swap" ?
    t(["The robot attends to the ketchup bottle on the right. Both requests refer to the same plate.",
       "The robot now attends to the barbecue sauce on the left. The reference stays on the plate."],
      ["动作模块更关注右侧的番茄酱瓶。两条指令的参照物都是盘子。",
       "动作模块转而关注左侧的烧烤酱瓶。参照物仍是同一个盘子。"]) :
    t(["The plate is the reference. The action module also attends to the bottle already in the gripper.",
       "The reference shifts to the basket. The robot still needs to track the bottle in its grasp."],
      ["盘子是参照物。动作模块同时关注夹爪中已经抓稳的瓶子。",
       "参照物转向篮子。机器人仍然需要跟踪手中瓶子的位置。"]);
  const terms = phase === "swap" ?
    t(["ketchup bottle","barbecue sauce bottle"],["番茄酱瓶","烧烤酱瓶"]) :
    t(["plate","basket"],["盘子","篮子"]);
  $$(".map-grid canvas").forEach((canvas,index) => {
    paint(canvas,base,mapValues()[index]);
    label(canvas,$("figcaption",canvas.parentElement).textContent+" · "+terms[variant]);
  });
  $("#observed").textContent=changes[variant];
  $$("#words button").forEach((node,i)=>node.setAttribute("aria-pressed",i===variant));
}
function mapsText() {
  const [before,one,two,after] = phase === "swap" ?
    t(["Put the","ketchup bottle","barbecue sauce bottle","on the plate."],["把","番茄酱瓶","烧烤酱瓶","放到盘子上。"]) :
    t(["Put the ketchup bottle","on the plate","in the basket","."],["把番茄酱瓶","放到盘子上","放进篮子里","。"]);
  const words = $("#words");
  words.innerHTML='<span>'+before+'</span><span class="terms"><button type="button">'+one+
    '</button><button type="button">'+two+'</button></span><span>'+after+'</span>';
  $$("button",words).forEach((b,i)=>{
    b.setAttribute("aria-pressed",i===variant);
    b.onclick = () => {variant=i; drawMaps()};
  });
  drawMaps();
}
for (const key of ["swap","fork"]) {
  const img = background[key] = new Image();
  img.onload=()=>{if(phase===key)drawMaps()};
  img.src = "assets/"+key+"-view.webp";
}
$("#words").addEventListener("keydown",arrowNavigate);
group("#phase",phase,key=>{phase=key;variant=0;mapsText()});

// The chart reads the accessible table directly, so values have a single source.
let metric = "cf";
function renderBars() {
  const standard = metric === "cf";
  const rows = standard ? ["std","cf1","cf2","cf3","cf"] : ["swap","si","fork","fi"];
  const bars = $("#bars");
  bars.replaceChildren();
  bars.dataset.kind=metric;
  $("#metric-label").textContent = standard ? t("Instructed task success (%)","指定任务成功率（%）") : t("Paired scores (0–100)","配对得分（0–100）");
  for (const id of rows) {
    const tr = $('[data-row="'+id+'"]');
    const name = id==="cf" ? t("CF mean","CF 均值") : $("th",tr).textContent;
    const row = document.createElement("div");
    row.className="result"+(id==="cf" ? " highlight" : "");
    const values = $$("td",tr).map((d,i) => {
      const n=d.textContent;
      return '<div class="bar"><span class="sr-only">'+(i?"ANCHOR":"V-JEPA Policy")+' </span>' +
        '<i style="--score:'+n+'%"></i><span class="value">'+n+'</span></div>';
    });
    row.innerHTML='<span class="label">'+name+'</span><div class="bar-group">'+values.join("")+'</div>';
    bars.append(row);
  }
  $("#metric-detail").textContent = standard ?
    t("Each task uses 50 matched starts. The largest difference is on CF-Object, where ANCHOR completes the requested task in 85% of trials and V-JEPA Policy in 25%.",
      "每项任务使用 50 组匹配的初态。两者在 CF-Object 上的差距最大，ANCHOR 和 V-JEPA Policy 完成指定任务的成功率分别为 85% 和 25%。") :
    t("A pair counts only if both instructions succeed from the same state. ANCHOR leads on Swap (128 pairs), while V-JEPA Policy leads on Fork (84 pairs).",
      "同一状态下，两条指令都执行成功才计为配对成功。ANCHOR 在 Swap（128 对）上更好，V-JEPA Policy 在 Fork（84 对）上更好。");
}
group("#metric",metric,key=>{metric=key;renderBars()});

const movie = $("video",film);
for (const box of [film,diagram]) {
  $(".close",box).onclick = () => box.close();
  box.addEventListener("click",e=>{
    const r = box.getBoundingClientRect();
    if (e.target === box && (e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom)) box.close();
  });
  box.addEventListener("close",()=>{
    if (box===film) movie.pause();
    else setZoom(false);
    pair.sync();sequence.sync();
  });
}
function modal(box) {
  box.showModal();
  pair.sync();sequence.sync();
}
function setZoom(on) {
  const b = $(".diagram-body");
  b.classList.toggle("zoomed",on);
  $(".zoom",diagram).textContent = on ? t("Fit to window","适应窗口") : t("Zoom in","放大");
  if (!on) b.scrollTo(0,0);
}
function toggleZoom(event) {
  const b=$(".diagram-body");
  const r=$("img",b).getBoundingClientRect();
  const x = event.target.tagName==="IMG" ? (event.clientX-r.left)/r.width : .5;
  const y = event.target.tagName==="IMG" ? (event.clientY-r.top)/r.height : .5;
  const on=!b.classList.contains("zoomed");
  setZoom(on);
  if(on) b.scrollTo(b.scrollWidth*x-b.clientWidth/2,b.scrollHeight*y-b.clientHeight/2);
}
$("#enlarge").onclick=()=>modal(diagram);
$(".diagram-body img").onclick=toggleZoom;
$(".zoom",diagram).onclick=toggleZoom;
$("#open-film").onclick=()=>{
  modal(film);
  if (!movie.getAttribute("src")) movie.src="media/anchor.mp4";
  movie.currentTime=0;
  if (movie.textTracks.length) movie.textTracks[0].mode=zh?"showing":"disabled";
  movie.play().catch(()=>{});
};

const translations = $$("[data-zh]").map(el=>[el,el.innerHTML,el.dataset.zh]);
const labels = $$("[data-label-zh]").map(el=>[el,el.getAttribute("aria-label"),el.dataset.labelZh]);
const alts = $$("[data-alt-zh]").map(el=>[el,el.alt,el.dataset.altZh]);
function language() {
  document.documentElement.lang = zh?"zh-Hans":"en";
  for (const [node,en,cn] of translations) node.innerHTML=t(en,cn);
  for (const [node,en,cn] of labels) label(node,t(en,cn));
  for (const [node,en,cn] of alts) node.alt=t(en,cn);
  const toggle = $("#language");
  label(toggle, t("切换到中文","Switch to English"));
  const name = $("span",toggle);
  name.lang=t("zh-Hans","en");
  name.textContent=t("中文","EN");
  $("#film-summary").textContent=t(
    "Two instructions can require the same initial reach. Swap changes the requested bottle before contact. Fork changes the destination after a stable grasp. ANCHOR locates the object and its destination in 3D and uses these anchors to guide attention and motion. The policy predicts 16 actions and executes four before it observes again. It places a bottle, a package of cream cheese, and a bowl without resetting the scene. In the matched run, ANCHOR averages 71.13% success across three LIBERO-CF suites, compared with 30.91% for V-JEPA Policy.",
    "最初的伸手动作可以对应不同指令。Swap 在接触前更换指定的瓶子，Fork 在抓稳后更换落点。ANCHOR 将物体和落点定位到三维空间，以锚点引导注意力和运动。策略每次预测 16 步，执行 4 步后重新观察。机器人依次放置酒瓶、奶油奶酪和碗，期间不重置场景。在相同动作示范的对照实验中，ANCHOR 与 V-JEPA Policy 在 LIBERO-CF 三个任务集上的平均成功率分别为 71.13% 和 30.91%。");
  for (const link of $$('a[href^="assets/anchor-brief"]')) {
    link.setAttribute("href",t("assets/anchor-brief.pdf","assets/anchor-brief-zh.pdf"));
  }
  pairText();sequenceText();mapsText();renderBars();
}
$("#language").onclick=()=>{
  zh=!zh;
  language();
  if (location.protocol !== "file:") {
    const u=new URL(location.href);
    if (zh) u.searchParams.set("lang","zh");else u.searchParams.delete("lang");
    history.replaceState(null,"",u);
  }
};
language();

const navItems = $$("nav a");
function scrollState() {
  document.body.classList.toggle("scrolled", scrollY>14);
  const line = Math.min(innerHeight*.27,190);
  const current = navItems.filter(a=>$(a.hash).getBoundingClientRect().top <= line).pop();
  for (const a of navItems) {
    if (a===current) a.setAttribute("aria-current","location");
    else a.removeAttribute("aria-current");
  }
}
window.addEventListener("scroll",scrollState,{passive:true});
window.addEventListener("resize",scrollState);
scrollState();

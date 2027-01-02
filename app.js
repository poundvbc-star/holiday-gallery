(() => {
  'use strict';
  const config = window.GALLERY_CONFIG || {};
  const $ = (id) => document.getElementById(id);
  const grid = $('gallery-grid');
  const countNode = $('photo-count');
  const resultNode = $('result-label');
  const searchInput = $('search-input');
  const variationsGrid = $('variations-grid');
  const emptyState = $('empty-state');
  const lightbox = $('lightbox');
  const lightboxImage = $('lightbox-image');
  const lightboxTitle = $('lightbox-title');
  const lightboxIndex = $('lightbox-index');
  const downloadButton = $('download-button');
  const downloadStatus = $('download-status');
  let photos = [];
  let shown = [];
  let gallerySections = { variations: [] };
  let active = 0;
  let imageRequestId = 0;
  const imageCache = new Map();
  const imageWrap = document.querySelector('.lightbox-image-wrap');
  const imageLoading = $('image-loading');
  const zoomValue = $('zoom-value');
  let zoom = 1, panX = 0, panY = 0;
  let pointers = new Map(), dragStart = null, pinchStart = null, swipeStart = null;

  function applyZoom() {
    zoom = Math.max(1, Math.min(4.5, zoom));
    if (zoom === 1) { panX = 0; panY = 0; }
    lightboxImage.style.transform = `translate3d(${panX}px,${panY}px,0) scale(${zoom})`;
    imageWrap.classList.toggle('is-zoomed', zoom > 1);
    zoomValue.textContent = Math.round(zoom * 100) + '%';
  }
  function setZoom(next, anchorX, anchorY) {
    const old = zoom;
    const rect = imageWrap.getBoundingClientRect();
    const cx = anchorX == null ? rect.left + rect.width / 2 : anchorX;
    const cy = anchorY == null ? rect.top + rect.height / 2 : anchorY;
    const localX = cx - (rect.left + rect.width / 2);
    const localY = cy - (rect.top + rect.height / 2);
    zoom = Math.max(1, Math.min(4.5, next));
    if (zoom !== old) {
      const ratio = zoom / old;
      panX = localX - (localX - panX) * ratio;
      panY = localY - (localY - panY) * ratio;
    }
    applyZoom();
  }
  function resetZoom() {
    zoom = 1; panX = 0; panY = 0; applyZoom();
    pointers.clear(); dragStart = null; pinchStart = null;
  }

  // Soft pointer-following light: desktop only, no effect on touch devices.
  function initCursorEffect() {
    const aura = document.querySelector('.cursor-aura');
    const hasFinePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    if (!aura || !hasFinePointer) return;

    window.addEventListener('pointermove', event => {
      aura.style.setProperty('--pointer-x', event.clientX + 'px');
      aura.style.setProperty('--pointer-y', event.clientY + 'px');
      aura.classList.add('is-visible');
    }, { passive: true });

    window.addEventListener('pointerout', event => {
      if (!event.relatedTarget) aura.classList.remove('is-visible');
    }, { passive: true });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) aura.classList.remove('is-visible');
    });
  }
  initCursorEffect();

  // Batched New Year fireworks: fewer draw calls to prevent frame drops on burst.
  function initFireworks() {
    const canvas=document.querySelector('.fireworks-canvas');
    const hero=document.querySelector('.hero');
    if(!canvas||!hero)return;
    const ctx=canvas.getContext('2d',{alpha:true});
    if(!ctx)return;

    let width=0,height=0,raf=0,nextLaunchAt=0,lastTime=0,rocketTrailLimit=0;
    const particles=[],rockets=[],burstTrails=[];
    const isMobileLayout=window.matchMedia('(max-width: 700px), (pointer: coarse)').matches;
    const palette=[
      'rgba(185,155,98,','rgba(166,83,82,',
      'rgba(73,102,83,','rgba(205,184,137,'
    ];

    // Batched line and glow buffers keep the richer fireworks inexpensive to draw.
    const rocketGlowBuckets=Array.from({length:24},()=>[]);
    const rocketLineBuckets=Array.from({length:24},()=>[]);
    const historyBuckets=Array.from({length:20},()=>[]);
    const streakBuckets=Array.from({length:20},()=>[]);
    const glowBuckets=Array.from({length:20},()=>[]);
    const coreBuckets=Array.from({length:20},()=>[]);
    // Six subtle intensity steps make the rising tail fade in smoothly.
    const rocketGlowAlpha=[.14,.20,.29,.40,.54,.70];
    const rocketLineAlpha=[.035,.055,.085,.13,.20,.29];
    const rocketGlowWidth=[3.8,3.5,3.1,2.7,2.3,1.9];
    const rocketLineWidth=[.75,.9,1.05,1.25,1.5,1.75];
    const trailAlpha=[.035,.065,.11,.19,.30];
    const streakAlpha=[.07,.13,.22,.36,.54];
    const glowAlpha=[.012,.025,.045,.08,.13];
    const coreAlpha=[.16,.28,.43,.64,.86];

    const resize=()=>{
      const rect=hero.getBoundingClientRect();
      const dpr=Math.min(window.devicePixelRatio||1,1.4);
      width=Math.max(1,rect.width);
      height=Math.max(1,rect.height);
      rocketTrailLimit=Math.max(260,height*(isMobileLayout?.64:.84));
      canvas.width=Math.round(width*dpr);
      canvas.height=Math.round(height*dpr);
      canvas.style.width=width+'px';
      canvas.style.height=height+'px';
      ctx.setTransform(dpr,0,0,dpr,0,0);
    };

    const particleTrailLength=isMobileLayout?36:48;
    const makeTail=(x,y)=>{
      const tailX=new Float32Array(particleTrailLength);
      const tailY=new Float32Array(particleTrailLength);
      tailX.fill(x);
      tailY.fill(y);
      return {tailX,tailY};
    };

    const burst=(x,y,colorIndex)=>{
      // Full circular burst; sparks linger longer and leave smooth trailing filaments.
      const count=54+Math.floor(Math.random()*13);
      for(let i=0;i<count;i++){
        const angle=Math.PI*2*i/count+(Math.random()-.5)*.12;
        const speed=1.05+Math.random()*1.65;
        const tail=makeTail(x,y);
        particles.push({
          x,y,px:x,py:y,
          vx:Math.cos(angle)*speed,
          vy:Math.sin(angle)*speed,
          life:1,
          decay:.0075+Math.random()*.0035,
          size:.9+Math.random()*1.2,
          colorIndex,
          tailX:tail.tailX,tailY:tail.tailY
        });
      }
      // A few finer champagne/berry accents add depth without adding many particles.
      const accentIndex=(colorIndex+1)%palette.length;
      for(let i=0;i<9;i++){
        const angle=Math.random()*Math.PI*2;
        const speed=.4+Math.random()*.8;
        const tail=makeTail(x,y);
        particles.push({
          x,y,px:x,py:y,
          vx:Math.cos(angle)*speed,
          vy:Math.sin(angle)*speed,
          life:.82,
          decay:.009+Math.random()*.004,
          size:.55+Math.random()*.65,
          colorIndex:accentIndex,
          tailX:tail.tailX,tailY:tail.tailY
        });
      }
    };

    // Keep launch zones well apart so consecutive bursts alternate across the hero.
    let nextSide='right';
    const launch=(side,now=performance.now())=>{
      const x=width*(side==='left'?.24+Math.random()*.14:.62+Math.random()*.14);
      const colorIndex=Math.floor(Math.random()*palette.length);
      // Use elapsed time instead of frame count so mobile refresh rates cannot speed up the rocket.
      const startY=height*(isMobileLayout?.92:.99);
      const targetY=height*(isMobileLayout?.29+Math.random()*.13:.17+Math.random()*.12);
      rockets.push({
        x,startX:x,y:startY,startY,
        vx:(Math.random()-.5)*.22,
        targetY,
        startTime:now,
        flightDuration:isMobileLayout?1000:1150,
        trail:[],
        age:0,
        colorIndex
      });
      // Schedule the next launch from this rocket's launch time, not from its burst.
      nextLaunchAt=now+(isMobileLayout?2000+Math.random()*500:1600+Math.random()*400);
    };

    const draw=now=>{
      const dt=lastTime?Math.min(1.65,(now-lastTime)/16.67):1;
      lastTime=now;
      ctx.clearRect(0,0,width,height);

      // Keep one rising rocket at a time; launch cadence is timed from the previous launch.
      if(now>=nextLaunchAt&&rockets.length===0){
        launch(nextSide,now);
        nextSide=nextSide==='left'?'right':'left';
      }

      for(let i=0;i<24;i++){
        rocketGlowBuckets[i].length=0;
        rocketLineBuckets[i].length=0;
      }
      let rocketFade=1;

      for(let i=rockets.length-1;i>=0;i--){
        const r=rockets[i];
        const elapsed=Math.max(0,now-r.startTime);
        const progress=Math.min(1,elapsed/r.flightDuration);
        r.age=elapsed/16.67;
        r.x=r.startX+r.vx*(elapsed/16.67);
        r.y=r.startY+(r.targetY-r.startY)*progress;
        r.trail.push({x:r.x,y:r.y});
        // Keep a consistent on-screen trail distance, independent of device frame rate.
        let trailDistance=0;
        let firstKeptPoint=0;
        for(let j=r.trail.length-1;j>0;j--){
          const a=r.trail[j-1],b=r.trail[j];
          trailDistance+=Math.hypot(b.x-a.x,b.y-a.y);
          if(trailDistance>rocketTrailLimit){firstKeptPoint=j;break;}
        }
        if(firstKeptPoint>0)r.trail.splice(0,firstKeptPoint);
        rocketFade=Math.min(1,r.age/10);

        // Draw the rising trail only before the burst. On the burst frame,
        // burstTrails below takes over so the same path is not drawn twice.
        if(progress<1){
          for(let j=1;j<r.trail.length;j++){
            const strength=j/(r.trail.length-1);
            const level=Math.min(5,Math.floor(strength*6));
            const group=r.colorIndex*6+level;
            const a=r.trail[j-1],b=r.trail[j];
            rocketGlowBuckets[group].push(a.x,a.y,b.x,b.y);
            rocketLineBuckets[group].push(a.x,a.y,b.x,b.y);
          }
        }

        if(progress>=1){
          // Keep the rising trail after the burst, then fade it away gently.
          burstTrails.push({
            points:r.trail.slice(),
            life:1,
            decay:.0095,
            colorIndex:r.colorIndex
          });
          burst(r.x,r.y,r.colorIndex);
          rockets.splice(i,1);
        }
      }

      for(let group=0;group<24;group++){
        const glow=rocketGlowBuckets[group];
        const lines=rocketLineBuckets[group];
        if(!glow.length)continue;
        const colorIndex=Math.floor(group/6);
        const level=group%6;

        ctx.beginPath();
        for(let i=0;i<glow.length;i+=4){
          ctx.moveTo(glow[i],glow[i+1]);
          ctx.lineTo(glow[i+2],glow[i+3]);
        }
        ctx.lineCap='round';
        ctx.lineJoin='round';
        ctx.lineWidth=rocketGlowWidth[level];
        ctx.strokeStyle=palette[colorIndex]+'.16)';
        ctx.globalAlpha=rocketGlowAlpha[level]*rocketFade;
        ctx.stroke();

        ctx.beginPath();
        for(let i=0;i<lines.length;i+=4){
          ctx.moveTo(lines[i],lines[i+1]);
          ctx.lineTo(lines[i+2],lines[i+3]);
        }
        ctx.lineWidth=rocketLineWidth[level];
        ctx.strokeStyle=palette[colorIndex]+'.68)';
        ctx.globalAlpha=rocketLineAlpha[level]*rocketFade;
        ctx.stroke();
      }
      ctx.globalAlpha=1;

      // Fading copies let the launch trail remain visible briefly after the explosion.
      let trailWrite=0;
      for(let read=0;read<burstTrails.length;read++){
        const t=burstTrails[read];
        t.life-=t.decay*dt;
        if(t.life<=0)continue;
        burstTrails[trailWrite++]=t;
        if(t.points.length<2)continue;

        // Contract the old launch path toward the burst point as it fades.
        const pointCount=Math.max(2,Math.ceil(t.points.length*t.life));
        const firstPoint=t.points.length-pointCount;
        const tailFade=Math.pow(t.life,1.35);

        ctx.beginPath();
        ctx.moveTo(t.points[firstPoint].x,t.points[firstPoint].y);
        for(let j=firstPoint+1;j<t.points.length;j++)ctx.lineTo(t.points[j].x,t.points[j].y);
        ctx.lineCap='round';
        ctx.lineJoin='round';
        ctx.lineWidth=2.8;
        ctx.strokeStyle=palette[t.colorIndex]+'.14)';
        ctx.globalAlpha=tailFade*.24;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(t.points[firstPoint].x,t.points[firstPoint].y);
        for(let j=firstPoint+1;j<t.points.length;j++)ctx.lineTo(t.points[j].x,t.points[j].y);
        ctx.lineWidth=1.15;
        ctx.strokeStyle=palette[t.colorIndex]+'.62)';
        ctx.globalAlpha=tailFade*.32;
        ctx.stroke();
      }
      burstTrails.length=trailWrite;
      ctx.globalAlpha=1;

      for(let i=0;i<20;i++){
        historyBuckets[i].length=0;
        streakBuckets[i].length=0;
        glowBuckets[i].length=0;
        coreBuckets[i].length=0;
      }

      let write=0;
      for(let read=0;read<particles.length;read++){
        const p=particles[read];
        p.px=p.x;
        p.py=p.y;
        p.x+=p.vx*dt;
        p.y+=p.vy*dt;
        p.vy+=.012*dt;
        p.vx*=Math.pow(.993,dt);
        p.life-=p.decay*dt;
        if(p.life<=0)continue;

        p.tailX.copyWithin(0,1);
        p.tailY.copyWithin(0,1);
        p.tailX[particleTrailLength-1]=p.x;
        p.tailY[particleTrailLength-1]=p.y;
        particles[write++]=p;

        const fade=Math.min(4,Math.floor(p.life*5));
        const group=p.colorIndex*5+fade;
        const history=historyBuckets[group];
        // Start long, then progressively trim the oldest part of each spark trail.
        const tailCount=Math.max(2,Math.ceil(particleTrailLength*p.life));
        const firstTailPoint=particleTrailLength-tailCount;
        for(let j=firstTailPoint+1;j<particleTrailLength;j++){
          history.push(p.tailX[j-1],p.tailY[j-1],p.tailX[j],p.tailY[j]);
        }
        streakBuckets[group].push(p.px,p.py,p.x,p.y);
        glowBuckets[group].push(p.x,p.y,p.size*2.4);
        coreBuckets[group].push(p.x,p.y,p.size*Math.max(.25,p.life));
      }
      particles.length=write;

      // Batched trails, soft glow and bright cores fade in several gentle steps.
      for(let group=0;group<20;group++){
        const history=historyBuckets[group];
        const streaks=streakBuckets[group];
        const glows=glowBuckets[group];
        const cores=coreBuckets[group];
        if(!history.length&&!streaks.length&&!glows.length&&!cores.length)continue;
        const colorIndex=Math.floor(group/5);
        const fade=group%5;

        if(glows.length){
          ctx.beginPath();
          for(let i=0;i<glows.length;i+=3){
            const x=glows[i],y=glows[i+1],radius=glows[i+2];
            ctx.moveTo(x+radius,y);
            ctx.arc(x,y,radius,0,Math.PI*2);
          }
          ctx.fillStyle=palette[colorIndex]+glowAlpha[fade]+')';
          ctx.fill();
        }

        if(history.length){
          // Soft underglow plus a fine bright filament gives each spark a polished tail.
          ctx.beginPath();
          for(let i=0;i<history.length;i+=4){
            ctx.moveTo(history[i],history[i+1]);
            ctx.lineTo(history[i+2],history[i+3]);
          }
          ctx.lineCap='round';
          ctx.lineJoin='round';
          ctx.lineWidth=3.0;
          ctx.strokeStyle=palette[colorIndex]+'.10)';
          ctx.globalAlpha=.72;
          ctx.stroke();

          ctx.beginPath();
          for(let i=0;i<history.length;i+=4){
            ctx.moveTo(history[i],history[i+1]);
            ctx.lineTo(history[i+2],history[i+3]);
          }
          ctx.lineWidth=1.45;
          ctx.strokeStyle=palette[colorIndex]+trailAlpha[fade]+')';
          ctx.globalAlpha=1;
          ctx.stroke();
        }

        if(streaks.length){
          ctx.beginPath();
          for(let i=0;i<streaks.length;i+=4){
            ctx.moveTo(streaks[i],streaks[i+1]);
            ctx.lineTo(streaks[i+2],streaks[i+3]);
          }
          ctx.lineCap='round';
          ctx.lineWidth=1.35;
          ctx.strokeStyle=palette[colorIndex]+streakAlpha[fade]+')';
          ctx.stroke();
        }

        if(cores.length){
          ctx.beginPath();
          for(let i=0;i<cores.length;i+=3){
            const x=cores[i],y=cores[i+1],radius=cores[i+2];
            ctx.moveTo(x+radius,y);
            ctx.arc(x,y,radius,0,Math.PI*2);
          }
          ctx.fillStyle=palette[colorIndex]+coreAlpha[fade]+')';
          ctx.fill();
        }
      }

      raf=requestAnimationFrame(draw);
    };

    resize();
    if('ResizeObserver'in window){
      const observer=new ResizeObserver(resize);
      observer.observe(hero);
    }else{
      window.addEventListener('resize',resize,{passive:true});
    }
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden){
        cancelAnimationFrame(raf);
        raf=0;
        lastTime=0;
      }else if(!raf){
        raf=requestAnimationFrame(draw);
      }
    });
    launch('left');
    nextSide='right';
    raf=requestAnimationFrame(draw);
  }
  initFireworks();

  const formatSize = (bytes) => {
    if (!Number.isFinite(Number(bytes)) || Number(bytes) <= 0) return '';
    const n = Number(bytes);
    return n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`;
  };

  const driveThumb = (id, width = 1800) =>
    `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w${width}`;
  const driveDownload = (id) =>
    `https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}`;
  const driveView = (id) =>
    `https://drive.google.com/file/d/${encodeURIComponent(id)}/view`;

  function showSetupError(message) {
    grid.innerHTML = '';
    const box = document.createElement('div');
    box.className = 'loading-state';
    const icon = document.createElement('div');
    icon.className = 'empty-icon';
    icon.textContent = '✧';
    const text = document.createElement('p');
    text.textContent = message;
    box.append(icon, text);
    grid.append(box);
  }

  function getThumb(photo) {
    return photo.thumbUrl || (photo.driveId ? driveThumb(photo.driveId, 1000) : '');
  }
  function getPreview(photo) {
    return photo.previewUrl || (photo.driveId ? driveThumb(photo.driveId, 2200) : getThumb(photo));
  }
  function getDownload(photo) {
    return photo.downloadUrl || (photo.driveId ? driveDownload(photo.driveId) : photo.viewUrl || '#');
  }
  function getView(photo) {
    return photo.viewUrl || (photo.driveId ? driveView(photo.driveId) : getDownload(photo));
  }
  function getName(photo) {
    return photo.title || photo.file || 'Untitled image';
  }

  function render() {
    const query = searchInput.value.trim().toLocaleLowerCase();
    shown = photos.map((photo, index) => ({ ...photo, originalIndex: index }))
      .filter(photo => !query || getName(photo).toLocaleLowerCase().includes(query));
    resultNode.innerHTML = `ALL PHOTOS <span>—</span> <b>${shown.length}</b>`;
    grid.innerHTML = '';
    emptyState.hidden = shown.length !== 0;
    if (!shown.length) {
      renderCuratedSections();
      return;
    }

    const fragment = document.createDocumentFragment();
    shown.forEach((photo, index) => {
      const card = document.createElement('article');
      card.className = 'photo-card';
      card.tabIndex = 0;
      card.setAttribute('role', 'button');
      card.setAttribute('aria-label', `เปิดภาพ ${getName(photo)}`);
      const frame = document.createElement('div');
      frame.className = 'photo-frame';
      const image = document.createElement('img');
      image.src = getThumb(photo);
      image.alt = getName(photo);
      image.loading = 'lazy';
      image.decoding = 'async';
      image.draggable = false;
      image.onerror = () => {
        image.removeAttribute('src');
        frame.classList.add('image-error');
        const error = document.createElement('span');
        error.className = 'photo-load-error';
        error.textContent = 'ไม่สามารถโหลดภาพตัวอย่างได้';
        frame.append(error);
      };
      const overlay = document.createElement('div'); overlay.className = 'photo-overlay';
      const number = document.createElement('div'); number.className = 'photo-number'; number.textContent = String(photo.originalIndex + 1).padStart(2, '0');
      const view = document.createElement('div'); view.className = 'view-symbol'; view.textContent = '↗';
      frame.append(image, overlay, number, view);
      const info = document.createElement('div'); info.className = 'photo-info';
      const name = document.createElement('div'); name.className = 'photo-name'; name.textContent = getName(photo);
      const size = document.createElement('div'); size.className = 'photo-size'; size.textContent = formatSize(photo.bytes);
      info.append(name, size);
      card.append(frame, info);
      const open = () => openLightbox(photo.originalIndex);
      card.addEventListener('click', open);
      card.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(); } });
      fragment.append(card);
    });
    grid.append(fragment);
    renderCuratedSections();
  }

  function renderCuratedSection(target, photoNumbers) {
    if (!target) return;
    target.innerHTML = '';

    const orderedNumbers = Array.isArray(photoNumbers)
      ? photoNumbers.filter((number, index, list) =>
          Number.isInteger(number) && number >= 1 && number <= photos.length && list.indexOf(number) === index)
      : [];

    if (!orderedNumbers.length) {
      const empty = document.createElement('p');
      empty.className = 'curated-empty';
      empty.textContent = 'ยังไม่มีภาพในหมวดนี้';
      target.append(empty);
      return;
    }

    const fragment = document.createDocumentFragment();
    orderedNumbers.forEach(numberValue => {
      const originalIndex = numberValue - 1;
      const photo = photos[originalIndex];
      const card = document.createElement('article');
      card.className = 'photo-card curated-photo-card';
      card.tabIndex = 0;
      card.setAttribute('role', 'button');
      card.setAttribute('aria-label', `เปิดภาพหมายเลข ${numberValue}: ${getName(photo)}`);

      const frame = document.createElement('div');
      frame.className = 'photo-frame';
      const image = document.createElement('img');
      image.src = getThumb(photo);
      image.alt = getName(photo);
      image.loading = 'lazy';
      image.decoding = 'async';
      image.draggable = false;
      image.onerror = () => {
        image.removeAttribute('src');
        frame.classList.add('image-error');
        const error = document.createElement('span');
        error.className = 'photo-load-error';
        error.textContent = 'ไม่สามารถโหลดภาพตัวอย่างได้';
        frame.append(error);
      };

      const overlay = document.createElement('div');
      overlay.className = 'photo-overlay';
      const number = document.createElement('div');
      number.className = 'photo-number';
      number.textContent = String(numberValue).padStart(2, '0');
      const view = document.createElement('div');
      view.className = 'view-symbol';
      view.textContent = '↗';
      frame.append(image, overlay, number, view);

      const info = document.createElement('div');
      info.className = 'photo-info';
      const name = document.createElement('div');
      name.className = 'photo-name';
      name.textContent = getName(photo);
      const size = document.createElement('div');
      size.className = 'photo-size';
      size.textContent = formatSize(photo.bytes);
      info.append(name, size);
      card.append(frame, info);

      const open = () => openLightbox(originalIndex);
      card.addEventListener('click', open);
      card.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          open();
        }
      });
      fragment.append(card);
    });
    target.append(fragment);
  }

  function renderCuratedSections() {
    renderCuratedSection(variationsGrid, gallerySections.variations);
  }

  // Keep a tiny rolling cache of neighboring previews so next/previous feels immediate.
  function preloadImage(url, priority = 'low') {
    if (!url) return Promise.reject(new Error('Missing image URL'));
    if (imageCache.has(url)) return imageCache.get(url);
    const image = new Image();
    image.decoding = 'async';
    if ('fetchPriority' in image) image.fetchPriority = priority;
    const promise = new Promise((resolve, reject) => {
      let settled = false;
      const done = async () => {
        if (settled) return;
        settled = true;
        try { if (typeof image.decode === 'function') await image.decode(); } catch (_) {}
        resolve(image);
      };
      image.onload = done;
      image.onerror = () => {
        if (settled) return;
        settled = true;
        imageCache.delete(url);
        reject(new Error('Image failed to load'));
      };
      image.src = url;
      if (image.complete && image.naturalWidth > 0) done();
    });
    imageCache.set(url, promise);
    // Retain only the current image and a few nearby images.
    while (imageCache.size > 5) imageCache.delete(imageCache.keys().next().value);
    return promise;
  }

  function preloadNeighbors(index) {
    [-1, 1].forEach(step => {
      const neighbor = (index + step + photos.length) % photos.length;
      const url = getPreview(photos[neighbor]);
      preloadImage(url, 'low').catch(() => {});
    });
  }

  function updateLightboxDetails(index) {
    const photo = photos[index];
    if (!photo) return;
    lightboxTitle.textContent = getName(photo);
    lightboxIndex.textContent = `${String(index + 1).padStart(2, '0')} / ${String(photos.length).padStart(2, '0')}`;
    downloadButton.href = getDownload(photo);
    downloadButton.title = 'ดาวน์โหลดไฟล์ต้นฉบับจาก Google Drive';
    downloadStatus.textContent = 'ภาพตัวอย่างแสดงเพื่อเปิดดูเร็วขึ้น ปุ่มดาวน์โหลดจะเปิดไฟล์ต้นฉบับ';
  }

  async function displayPhoto(index) {
    active = index;
    const photo = photos[active];
    if (!photo) return;
    const requestId = ++imageRequestId;
    const url = getPreview(photo);

    resetZoom();
    updateLightboxDetails(active);
    imageWrap.classList.remove('is-ready', 'is-error');
    imageWrap.classList.add('is-loading');
    imageLoading.setAttribute('aria-label', 'กำลังโหลดภาพ ' + getName(photo));
    imageLoading.querySelector('.loading-label').textContent = 'LOADING IMAGE';

    try {
      await preloadImage(url, 'high');
      if (requestId !== imageRequestId || lightbox.hidden) return;
      lightboxImage.src = url;
      lightboxImage.alt = getName(photo);
      // Let the browser paint the loading dots before fading the decoded image in.
      requestAnimationFrame(() => {
        if (requestId !== imageRequestId) return;
        imageWrap.classList.remove('is-loading');
        imageWrap.classList.add('is-ready');
      });
      preloadNeighbors(active);
    } catch (_) {
      if (requestId !== imageRequestId) return;
      imageWrap.classList.remove('is-loading');
      imageWrap.classList.add('is-error');
      imageLoading.querySelector('.loading-label').textContent = 'ไม่สามารถโหลดภาพนี้ได้ ลองกดภาพถัดไป';
    }
  }

  function openLightbox(index) {
    lightbox.hidden = false;
    lightbox.classList.remove('is-opening');
    void lightbox.offsetWidth;
    lightbox.classList.add('is-opening');
    document.body.classList.add('modal-open');
    displayPhoto(index);
    $('close-lightbox').focus();
  }

  function closeLightbox() {
    imageRequestId++;
    lightbox.hidden = true;
    lightbox.classList.remove('is-opening');
    imageWrap.classList.remove('is-loading', 'is-ready', 'is-error');
    document.body.classList.remove('modal-open');
    lightboxImage.removeAttribute('src');
    resetZoom();
  }

  function move(step) {
    if (!photos.length) return;
    const next = (active + step + photos.length) % photos.length;
    // Update the index and show the loading state immediately; image decoding happens separately.
    displayPhoto(next);
  }

  $('zoom-in').addEventListener('click', () => setZoom(zoom + .25));
  $('zoom-out').addEventListener('click', () => setZoom(zoom - .25));
  $('zoom-reset').addEventListener('click', resetZoom);

  imageWrap.addEventListener('wheel', event => {
    if (lightbox.hidden) return;
    event.preventDefault();
    setZoom(zoom + (event.deltaY < 0 ? .22 : -.22), event.clientX, event.clientY);
  }, { passive: false });

  imageWrap.addEventListener('pointerdown', event => {
    if (lightbox.hidden) return;
    pointers.set(event.pointerId, {x:event.clientX,y:event.clientY});
    if (pointers.size === 1 && zoom === 1) swipeStart = {x:event.clientX,y:event.clientY,time:performance.now()};
    imageWrap.setPointerCapture(event.pointerId);
    if (pointers.size === 1 && zoom > 1) {
      dragStart = {x:event.clientX,y:event.clientY,panX,panY};
      imageWrap.classList.add('is-dragging');
    } else if (pointers.size === 2) {
      const pts = [...pointers.values()];
      pinchStart = {distance:Math.hypot(pts[0].x-pts[1].x,pts[0].y-pts[1].y),zoom};
      dragStart = null;
    }
  });
  imageWrap.addEventListener('pointermove', event => {
    if (!pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, {x:event.clientX,y:event.clientY});
    if (pointers.size === 2 && pinchStart) {
      const pts = [...pointers.values()];
      const distance = Math.hypot(pts[0].x-pts[1].x,pts[0].y-pts[1].y);
      setZoom(pinchStart.zoom * (distance / Math.max(1,pinchStart.distance)));
    } else if (pointers.size === 1 && dragStart && zoom > 1) {
      panX = dragStart.panX + event.clientX - dragStart.x;
      panY = dragStart.panY + event.clientY - dragStart.y;
      applyZoom();
    }
  });
  const finishPointer = event => {
    if (swipeStart && pointers.size === 1 && zoom === 1) { const dx=event.clientX-swipeStart.x,dy=event.clientY-swipeStart.y; if(Math.abs(dx)>48&&Math.abs(dx)>Math.abs(dy)*1.2) move(dx<0?1:-1); }
    swipeStart = null;
    pointers.delete(event.pointerId);
    if (pointers.size < 2) pinchStart = null;
    if (!pointers.size) {
      dragStart = null;
      imageWrap.classList.remove('is-dragging');
    } else if (pointers.size === 1 && zoom > 1) {
      const point = [...pointers.values()][0];
      dragStart = {x:point.x,y:point.y,panX,panY};
    }
  };
  imageWrap.addEventListener('pointerup', finishPointer);
  imageWrap.addEventListener('pointercancel', finishPointer);
  lightboxImage.addEventListener('dblclick', event => {
    event.preventDefault();
    setZoom(zoom > 1 ? 1 : 2, event.clientX, event.clientY);
  });

  downloadButton.addEventListener('click', () => {
    downloadStatus.textContent = 'เปิดลิงก์ดาวน์โหลดต้นฉบับจาก Google Drive แล้ว หากมีหน้าต่างยืนยัน ให้กด Download';
  });
  $('close-lightbox').addEventListener('click', closeLightbox);
  $('prev-photo').addEventListener('click', () => move(-1));
  $('next-photo').addEventListener('click', () => move(1));
  searchInput.addEventListener('input', render);
  lightbox.addEventListener('click', event => { if (event.target === lightbox) closeLightbox(); });
  document.addEventListener('keydown', event => {
    if (lightbox.hidden) return;
    if (event.key === 'Escape') closeLightbox();
    if (event.key === 'ArrowLeft') move(-1);
    if (event.key === 'ArrowRight') move(1);
  });

  async function init() {
    try {
      const manifestUrl = new URL(config.manifestUrl || 'gallery.json', document.baseURI).toString();
      const response = await fetch(manifestUrl, { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      photos = Array.isArray(data.photos) ? data.photos.slice(0, 100) : [];
      const legacyVariationNumbers = [
        ...(Array.isArray(data.sections?.newAngle) ? data.sections.newAngle : []),
        ...(Array.isArray(data.sections?.animClothes) ? data.sections.animClothes : [])
      ];
      gallerySections = {
        variations: [...new Set([
          ...(Array.isArray(data.sections?.variations) ? data.sections.variations : []),
          ...legacyVariationNumbers
        ])]
      };
      countNode.textContent = `${photos.length} PHOTOGRAPHS`;
      if (!photos.length) {
        grid.innerHTML = '';
        emptyState.hidden = false;
        return;
      }
      render();
    } catch (error) {
      countNode.textContent = 'GALLERY UNAVAILABLE';
      showSetupError('ยังโหลดรายการภาพไม่ได้ ตรวจว่ามี gallery.json อยู่ใน Repository และชื่อไฟล์ตรงกัน');
    }
  }
  init();
})();

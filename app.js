(() => {
  'use strict';
  const config = window.GALLERY_CONFIG || {};
  const $ = (id) => document.getElementById(id);
  const grid = $('gallery-grid');
  const countNode = $('photo-count');
  const resultNode = $('result-label');
  const searchInput = $('search-input');
  const emptyState = $('empty-state');
  const lightbox = $('lightbox');
  const lightboxImage = $('lightbox-image');
  const lightboxTitle = $('lightbox-title');
  const lightboxIndex = $('lightbox-index');
  const downloadButton = $('download-button');
  const downloadStatus = $('download-status');
  let photos = [];
  let shown = [];
  let active = 0;
  const imageWrap = document.querySelector('.lightbox-image-wrap');
  const zoomValue = $('zoom-value');
  let zoom = 1, panX = 0, panY = 0;
  let pointers = new Map(), dragStart = null, pinchStart = null;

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

  // Small, occasional New Year fireworks. Drawn only in the hero canvas.
  function initFireworks() {
    const canvas = document.querySelector('.fireworks-canvas');
    const hero = document.querySelector('.hero');
    if (!canvas || !hero) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0, height = 0, lastBurst = 0, raf = 0;
    const particles = [];
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const palette = [
      'rgba(185,155,98,', 'rgba(166,83,82,',
      'rgba(73,102,83,', 'rgba(205,184,137,'
    ];
    const resize = () => {
      const rect = hero.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 1.6);
      width = rect.width; height = rect.height;
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      canvas.style.width = width + 'px';
      canvas.style.height = height + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const burst = (side) => {
      // Keep the title clear; bursts bloom near the outer thirds of the hero.
      const x = width * (side === 'left' ? .18 + Math.random() * .13 : .69 + Math.random() * .13);
      const y = height * (.17 + Math.random() * .34);
      const color = palette[Math.floor(Math.random() * palette.length)];
      const count = 30 + Math.floor(Math.random() * 13);
      const baseSpeed = .75 + Math.random() * .45;
      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + (Math.random() - .5) * .16;
        const speed = baseSpeed + Math.random() * 1.05;
        particles.push({
          x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
          life: 1, decay: .012 + Math.random() * .008,
          size: .85 + Math.random() * 1.15, color
        });
      }
      // A few tiny trailing sparks make each burst feel less like a perfect circle.
      for (let i = 0; i < 8; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = .35 + Math.random() * .9;
        particles.push({
          x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
          life: .85, decay: .016 + Math.random() * .009,
          size: .6 + Math.random() * .7, color
        });
      }
    };
    const draw = now => {
      ctx.clearRect(0, 0, width, height);
      const interval = reducedMotion ? 3400 : 1450 + Math.random() * 950;
      if (now - lastBurst > interval && particles.length < 180) {
        burst(Math.random() < .5 ? 'left' : 'right');
        // Every few moments, add a second smaller bloom on the opposite side.
        if (!reducedMotion && Math.random() < .34) {
          window.setTimeout(() => {
            if (!document.hidden) burst(Math.random() < .5 ? 'left' : 'right');
          }, 240);
        }
        lastBurst = now;
      }
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.x += p.vx; p.y += p.vy; p.vy += .014; p.vx *= .991; p.life -= p.decay;
        if (p.life <= 0) { particles.splice(i, 1); continue; }
        ctx.beginPath();
        ctx.fillStyle = p.color + Math.max(0, p.life * .66) + ')';
        ctx.shadowBlur = 8 * p.life;
        ctx.shadowColor = p.color + '.42)';
        ctx.arc(p.x, p.y, p.size * Math.max(.35, p.life), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.shadowBlur = 0;
      raf = requestAnimationFrame(draw);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(hero);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { cancelAnimationFrame(raf); raf = 0; }
      else if (!raf) { lastBurst = performance.now(); raf = requestAnimationFrame(draw); }
    });
    // Start with a visible but restrained burst instead of waiting several seconds.
    burst('left');
    lastBurst = performance.now();
    raf = requestAnimationFrame(draw);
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
    if (!shown.length) return;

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
      const number = document.createElement('div'); number.className = 'photo-number'; number.textContent = String(index + 1).padStart(2, '0');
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
  }

  function openLightbox(index) {
    active = index;
    const photo = photos[active];
    if (!photo) return;
    resetZoom();
    lightboxImage.src = getPreview(photo);
    lightboxImage.alt = getName(photo);
    lightboxTitle.textContent = getName(photo);
    lightboxIndex.textContent = `${String(active + 1).padStart(2, '0')} / ${String(photos.length).padStart(2, '0')}`;
    downloadButton.href = getDownload(photo);
    downloadButton.title = 'ดาวน์โหลดไฟล์ต้นฉบับจาก Google Drive';
    downloadStatus.textContent = 'ภาพตัวอย่างแสดงเพื่อเปิดดูเร็วขึ้น ปุ่มดาวน์โหลดจะเปิดไฟล์ต้นฉบับ';
    lightbox.hidden = false;
    lightbox.classList.remove('is-opening');
    void lightbox.offsetWidth;
    lightbox.classList.add('is-opening');
    document.body.classList.add('modal-open');
    $('close-lightbox').focus();
  }

  function closeLightbox() {
    lightbox.hidden = true;
    lightbox.classList.remove('is-opening');
    document.body.classList.remove('modal-open');
    lightboxImage.removeAttribute('src');
    resetZoom();
  }
  function move(step) {
    if (!photos.length) return;
    openLightbox((active + step + photos.length) % photos.length);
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

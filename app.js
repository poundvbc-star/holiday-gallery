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
    lightboxImage.src = getPreview(photo);
    lightboxImage.alt = getName(photo);
    lightboxTitle.textContent = getName(photo);
    lightboxIndex.textContent = `${String(active + 1).padStart(2, '0')} / ${String(photos.length).padStart(2, '0')}`;
    downloadButton.href = getDownload(photo);
    downloadButton.title = 'ดาวน์โหลดไฟล์ต้นฉบับจาก Google Drive';
    downloadStatus.textContent = 'ภาพตัวอย่างแสดงเพื่อเปิดดูเร็วขึ้น ปุ่มดาวน์โหลดจะเปิดไฟล์ต้นฉบับ';
    lightbox.hidden = false;
    document.body.classList.add('modal-open');
    $('close-lightbox').focus();
  }

  function closeLightbox() {
    lightbox.hidden = true;
    document.body.classList.remove('modal-open');
    lightboxImage.removeAttribute('src');
  }
  function move(step) {
    if (!photos.length) return;
    openLightbox((active + step + photos.length) % photos.length);
  }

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

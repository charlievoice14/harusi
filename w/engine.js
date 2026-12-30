/* Harusi Wedding Website Builder — shared engine.
   Loaded by the public website (w/index.html) and the editor (w/edit.html), so templates,
   section types and starter content have one definition. No content is hardcoded in the
   renderer: everything visible comes from a site's content object, built from these defaults. */
(function (G) {
  'use strict';
  const T = (sw, en) => ({ sw, en });

  /* ---------- templates: design tokens + defaults for one layout engine ---------- */
  const TEMPLATES = {
    royal: { name: 'Royal Elegance', desc: T('Bluu ya kifalme na dhahabu', 'Royal navy and gold'),
      colors: { bg: '#f7f3ea', surface: '#ffffff', ink: '#1b2240', muted: '#6b6f80', acc: '#b8913f', dark: '#0f1a3a', ond: '#f5efe0', line: '#e7dfcc' },
      fonts: { head: 'Cinzel', body: 'Montserrat', script: 'Great Vibes' }, buttons: 'square', deco: 'filigree', texture: 'none', opening: 'envelope', envelope: '#13214a', seal: '#c9a54b', hero: 'centered', darkSections: ['countdown', 'wishes', 'closing'] },
    blacktie: { name: 'Black Tie', desc: T('Nyeusi, nyeupe na fedha', 'Black, white and silver'),
      colors: { bg: '#ffffff', surface: '#f4f4f2', ink: '#111111', muted: '#6b6b6b', acc: '#8c8c8c', dark: '#0b0b0b', ond: '#f2f2f2', line: '#e2e2e0' },
      fonts: { head: 'Bodoni Moda', body: 'Jost', script: 'Pinyon Script' }, buttons: 'square', deco: 'none', texture: 'none', opening: 'curtain', envelope: '#111111', seal: '#bdbdbd', hero: 'full', darkSections: ['countdown', 'programme', 'closing'] },
    floral: { name: 'Floral Romance', desc: T('Waridi hafifu na maua', 'Blush and blooms'),
      colors: { bg: '#fbf3f0', surface: '#ffffff', ink: '#4a2b33', muted: '#8c6f73', acc: '#c27a86', dark: '#5a2f3a', ond: '#fff3f1', line: '#f0dcd8' },
      fonts: { head: 'Cormorant Garamond', body: 'Lato', script: 'Parisienne' }, buttons: 'pill', deco: 'florals', texture: 'paper', opening: 'envelope', envelope: '#e8c3c3', seal: '#b4505c', hero: 'centered', darkSections: ['closing'] },
    botanical: { name: 'Modern Botanical', desc: T('Kijani cha majani na krimu', 'Sage greenery and cream'),
      colors: { bg: '#f4f3ec', surface: '#ffffff', ink: '#26331f', muted: '#6f7a66', acc: '#6f8a5c', dark: '#24321f', ond: '#eef1e6', line: '#dfe3d3' },
      fonts: { head: 'Marcellus', body: 'Jost', script: 'Allura' }, buttons: 'pill', deco: 'leaves', texture: 'none', opening: 'envelope', envelope: '#7d9468', seal: '#e9e1c8', hero: 'split', darkSections: ['countdown', 'closing'] },
    editorial: { name: 'Editorial Love', desc: T('Ivory, picha kubwa, mtindo wa jarida', 'Ivory, big photos, magazine style'),
      colors: { bg: '#f7f3ee', surface: '#fffdf9', ink: '#33312c', muted: '#7c746b', acc: '#5f6446', dark: '#3c4030', ond: '#f3f1e8', line: '#e4dcd1' },
      fonts: { head: 'Cormorant Garamond', body: 'Montserrat', script: 'Pinyon Script' }, buttons: 'square', deco: 'leaves', texture: 'none', opening: 'curtain', envelope: '#e9e2d6', seal: '#5f6446', hero: 'split', darkSections: ['closing'] },
    rustic: { name: 'Rustic Charm', desc: T('Karatasi ya kahawia na terakota', 'Kraft paper and terracotta'),
      colors: { bg: '#f3ebdd', surface: '#fbf6ec', ink: '#3b2a1e', muted: '#7d6a58', acc: '#b4623d', dark: '#3b2a1e', ond: '#f6eee0', line: '#e3d5bf' },
      fonts: { head: 'Playfair Display', body: 'Lato', script: 'Dancing Script' }, buttons: 'pill', deco: 'leaves', texture: 'paper', opening: 'envelope', envelope: '#c9a77c', seal: '#9b3d2a', hero: 'centered', darkSections: ['countdown'] },
    african: { name: 'African Heritage', desc: T('Mitindo ya kitenge na rangi za ardhi', 'Kitenge patterns and earth tones'),
      colors: { bg: '#fbf1e2', surface: '#fffaf1', ink: '#2a1a10', muted: '#7a6150', acc: '#c4561d', dark: '#0f4f4c', ond: '#fdf3e4', line: '#ecd8bd' },
      fonts: { head: 'DM Serif Display', body: 'Poppins', script: 'Kaushan Script' }, buttons: 'pill', deco: 'pattern', texture: 'none', opening: 'envelope', envelope: '#0f4f4c', seal: '#e0a526', hero: 'split', darkSections: ['countdown', 'wishes', 'closing'] },
    cinematic: { name: 'Cinematic Love', desc: T('Giza la sinema na shaba', 'Dark cinema and copper'),
      colors: { bg: '#f6f2ec', surface: '#fffdfa', ink: '#1d1a17', muted: '#6f6962', acc: '#b58863', dark: '#15130f', ond: '#f3ede4', line: '#e6dfd5' },
      fonts: { head: 'Playfair Display', body: 'Montserrat', script: 'Mrs Saint Delafield' }, buttons: 'square', deco: 'none', texture: 'none', opening: 'curtain', envelope: '#15130f', seal: '#b58863', hero: 'full', darkSections: ['wishes', 'programme', 'closing'] }
  };
  const FONTS = {
    head: ['Cinzel', 'Bodoni Moda', 'Cormorant Garamond', 'Playfair Display', 'Marcellus', 'DM Serif Display', 'Lora', 'Italiana'],
    body: ['Montserrat', 'Jost', 'Lato', 'Poppins', 'Inter', 'DM Sans'],
    script: ['Great Vibes', 'Pinyon Script', 'Parisienne', 'Allura', 'Dancing Script', 'Kaushan Script', 'Mrs Saint Delafield', 'Alex Brush']
  };
  const fontsUrl = f => 'https://fonts.googleapis.com/css2?' + [...new Set([f.head, f.body, f.script])].map(n => 'family=' + n.replace(/ /g, '+') + (n === f.body ? ':wght@300;400;500;600' : n === f.script ? '' : ':ital,wght@0,400;0,500;1,400')).join('&') + '&display=swap';

  /* ---------- section types: what each section holds and how the editor shows it ---------- */
  const F = (k, l, t, extra) => Object.assign({ k, l, t }, extra || {});
  const SECTION_TYPES = {
    hero: { label: T('Ukurasa wa mbele', 'Hero'), layouts: ['full', 'split', 'centered'], fields: [F('title', T('Kichwa', 'Headline'), 'i18n', { h: T('Weka *neno* ndani ya nyota kwa mwandiko wa mkono', 'Put *word* in stars for script lettering') }), F('sub', T('Maelezo mafupi', 'Subtitle'), 'i18n'), F('photo', T('Picha kuu', 'Main photo'), 'media'), F('video', T('Video ya nyuma (hiari, MP4)', 'Background video (optional, MP4)'), 'media', { kind: 'video' })] },
    welcome: { label: T('Karibu', 'Welcome'), layouts: ['split', 'centered'], fields: [F('title', T('Kichwa', 'Title'), 'i18n'), F('text', T('Maelezo', 'Text'), 'i18nArea'), F('photo', T('Picha', 'Photo'), 'media')] },
    couple: { label: T('Wanandoa', 'The couple'), layouts: ['portraits', 'split'], fields: [F('title', T('Kichwa', 'Title'), 'i18n'), F('people', T('Mtu', 'Person'), 'list', { add: { name: '', role: T('', ''), bio: T('', ''), photo: '' }, fields: [F('name', T('Jina', 'Name'), 'text'), F('role', T('Nafasi', 'Role'), 'i18n'), F('bio', T('Maelezo', 'About'), 'i18nArea'), F('photo', T('Picha', 'Photo'), 'media')] })] },
    story: { label: T('Hadithi ya mapenzi', 'Love story'), layouts: ['rows', 'cards'], fields: [F('title', T('Kichwa', 'Title'), 'i18n'), F('items', T('Sura', 'Chapter'), 'list', { add: { yr: '', t: T('', ''), p: T('', ''), photo: '' }, fields: [F('yr', T('Mwaka', 'Year'), 'text'), F('t', T('Kichwa', 'Title'), 'i18n'), F('p', T('Maelezo', 'Text'), 'i18nArea'), F('photo', T('Picha', 'Photo'), 'media')] })] },
    timeline: { label: T('Matukio ya uhusiano', 'Relationship timeline'), layouts: ['line'], fields: [F('title', T('Kichwa', 'Title'), 'i18n'), F('items', T('Tukio', 'Milestone'), 'list', { add: { date: '', t: T('', '') }, fields: [F('date', T('Tarehe / mwaka', 'Date or year'), 'text'), F('t', T('Tukio', 'Milestone'), 'i18n')] })] },
    details: { label: T('Maelezo ya harusi', 'Wedding details'), layouts: ['strip', 'cards'], fields: [F('title', T('Kichwa', 'Title'), 'i18n')], auto: T('Tarehe, ibada, sherehe na mavazi huchukuliwa kutoka kwenye Ratiba.', 'Date, ceremony, reception and dress code come from the Programme.') },
    programme: { label: T('Ratiba', 'Programme'), layouts: ['list', 'cards'], fields: [F('title', T('Kichwa', 'Title'), 'i18n'), F('photo', T('Picha', 'Photo'), 'media')], auto: T('Matukio yanahaririwa kwenye Ratiba ya harusi (juu).', 'Edit the events under Wedding programme (above).') },
    countdown: { label: T('Muda uliobaki', 'Countdown'), layouts: ['band'], fields: [F('title', T('Kichwa', 'Title'), 'i18n'), F('photo', T('Picha ya nyuma', 'Background photo'), 'media')] },
    gallery: { label: T('Picha', 'Photo gallery'), layouts: ['cards', 'masonry'], fields: [F('title', T('Kichwa', 'Title'), 'i18n'), F('albums', T('Albamu', 'Album'), 'list', { add: () => ({ id: 'a' + Math.random().toString(36).slice(2, 8), name: T('Albamu mpya', 'New album'), items: [] }), fields: [F('name', T('Jina la albamu', 'Album name'), 'i18n'), F('items', T('Picha', 'Photo'), 'list', { bulk: true, add: { photo: '', c: T('', '') }, fields: [F('photo', T('Picha', 'Photo'), 'media'), F('c', T('Maelezo', 'Caption'), 'i18n')] })] })] },
    video: { label: T('Video', 'Video gallery'), layouts: ['grid'], fields: [F('title', T('Kichwa', 'Title'), 'i18n'), F('items', T('Video', 'Video'), 'list', { add: { url: '', file: '', c: T('', '') }, fields: [F('url', T('Kiungo cha YouTube au Vimeo', 'YouTube or Vimeo link'), 'text'), F('file', T('Au pakia MP4', 'Or upload an MP4'), 'media', { kind: 'video' }), F('c', T('Maelezo', 'Caption'), 'i18n')] })] },
    rsvp: { label: T('Thibitisha kuhudhuria', 'RSVP'), layouts: ['card'], fields: [F('title', T('Kichwa', 'Title'), 'i18n'), F('note', T('Maelezo', 'Note'), 'i18nArea')], auto: T('Wageni hujibu kwa kiungo chao binafsi. Tarehe ya mwisho iko kwenye Mipangilio ya RSVP.', 'Guests answer through their personal link. The deadline is in RSVP settings.') },
    gifts: { label: T('Zawadi na michango', 'Gifts & contributions'), layouts: ['split'], fields: [F('title', T('Kichwa', 'Title'), 'i18n'), F('text', T('Maelezo', 'Text'), 'i18nArea'), F('acc', T('Namba ya malipo', 'Payment detail'), 'list', { add: { l: '', v: '' }, fields: [F('l', T('Jina (mf. M-Pesa · Peter)', 'Label (e.g. M-Pesa · Peter)'), 'text'), F('v', T('Namba', 'Number'), 'text')] })] },
    dress: { label: T('Mavazi', 'Dress code'), layouts: ['swatches'], fields: [F('title', T('Kichwa', 'Title'), 'i18n'), F('text', T('Maelezo', 'Text'), 'i18nArea'), F('colors', T('Rangi', 'Colours'), 'colors'), F('photo', T('Picha ya mfano', 'Inspiration photo'), 'media')] },
    venue: { label: T('Mahali na maelekezo', 'Venue & directions'), layouts: ['cards'], fields: [F('title', T('Kichwa', 'Title'), 'i18n')], auto: T('Kumbi huchukuliwa kutoka kwenye Ratiba.', 'Venues come from the Programme.') },
    wishes: { label: T('Salamu za wageni', 'Guest wishes'), layouts: ['carousel'], fields: [F('title', T('Kichwa', 'Title'), 'i18n')] },
    closing: { label: T('Mwisho', 'Closing'), layouts: ['band', 'split'], fields: [F('title', T('Kichwa', 'Title'), 'i18n'), F('text', T('Maelezo', 'Text'), 'i18nArea'), F('photo', T('Picha', 'Photo'), 'media')] }
  };
  const SINGLE = ['hero', 'rsvp', 'wishes', 'countdown', 'details', 'programme', 'venue', 'gifts', 'dress'];

  const uid = () => Math.random().toString(36).slice(2, 10);
  function section(type, data) { return Object.assign({ id: type + '-' + uid(), type, on: true, layout: SECTION_TYPES[type].layouts[0], bg: 'auto' }, data || {}); }

  /* ---------- starter content for a new site (clearly marked as a sample) ---------- */
  function starter(o) {
    o = o || {};
    const n1 = o.n1 || 'Neema', n2 = o.n2 || 'Baraka';
    return {
      v: 2, sample: true, template: 'royal', design: {}, lang: { default: 'sw', both: true },
      n1, n2, date: o.date || '', time: o.time || '', city: T(o.city || '', o.city || ''), hashtag: '',
      music: { id: '', title: '' },
      opening: { initials: (n1[0] || '') + '&' + (n2[0] || ''), title: T('Mwaliko wa harusi', 'Wedding invitation'), enter: T('Ingia kwenye tovuti', 'Enter website') },
      events: [
        { id: 'ceremony', icon: 'rings', name: T('Ibada ya ndoa', 'Wedding ceremony'), date: o.date || '', time: '11:00', end: '12:30', venue: '', addr: '', map: '', photo: '', note: T('', '') },
        { id: 'reception', icon: 'cake', name: T('Sherehe', 'Reception'), date: o.date || '', time: '18:00', end: '23:00', venue: '', addr: '', map: '', photo: '', note: T('', '') }
      ],
      rsvp: { deadline: '', diets: ['Vegetarian', 'Halal', 'Child meal', 'Diabetic-friendly'] },
      contacts: [],
      sections: [
        section('hero', { title: T('Siku moja, ahadi ya *milele*', 'One day, a promise for *forever*'), sub: T('Tunakualika kusherehekea nasi', 'We invite you to celebrate with us'), photo: '', video: '' }),
        section('countdown', { title: T('Siku zimebaki', 'Counting down'), photo: '' }),
        section('welcome', { title: T('Karibu kwenye *safari* yetu', 'Welcome to our *journey*'), text: T('Hapa utapata hadithi yetu, picha zetu na kila unachohitaji kujua kuhusu siku yetu kuu.', 'Here you will find our story, our photos and everything you need to know about our big day.'), photo: '' }),
        section('couple', { title: T('Wanandoa', 'The couple'), people: [{ name: n1, role: T('Bibi harusi', 'The bride'), bio: T('', ''), photo: '' }, { name: n2, role: T('Bwana harusi', 'The groom'), bio: T('', ''), photo: '' }] }),
        section('story', { title: T('Hadithi *yetu*', 'Our *story*'), items: [{ yr: '2019', t: T('Tulipokutana', 'How we met'), p: T('Andika hapa jinsi mlivyokutana.', 'Write here how you met.'), photo: '' }, { yr: '2025', t: T('Aliniposa', 'The proposal'), p: T('Andika hapa kuhusu siku ya uchumba.', 'Write here about the proposal.'), photo: '' }] }),
        section('timeline', { on: false, title: T('Safari yetu', 'Our journey'), items: [] }),
        section('details', { title: T('Siku yetu kwa *ufupi*', 'Our day at a *glance*') }),
        section('programme', { title: T('Ratiba ya *siku*', 'The *programme*'), photo: '' }),
        section('gallery', { title: T('Picha *zetu*', 'Our *photos*'), albums: [{ id: 'a1', name: T('Uchumba', 'Engagement'), items: [] }] }),
        section('video', { on: false, title: T('Video', 'Videos'), items: [] }),
        section('dress', { title: T('Mavazi', 'Dress code'), text: T('Rasmi.', 'Formal.'), colors: [], photo: '' }),
        section('venue', { title: T('Mahali na *maelekezo*', 'Venue & *directions*') }),
        section('rsvp', { title: T('Thibitisha *kuhudhuria*', 'Kindly *respond*'), note: T('', '') }),
        section('gifts', { title: T('Zawadi na *michango*', 'Gifts & *contributions*'), text: T('Uwepo wako ndio zawadi kubwa.', 'Your presence is the greatest gift.'), acc: [] }),
        section('wishes', { title: T('Salamu za *upendo*', 'Kind *words*') }),
        section('closing', { title: T('Tutaonana *siku hiyo*', 'See you *there*'), text: T('Tunasubiri kwa hamu kusherehekea pamoja nawe.', 'We cannot wait to celebrate with you.'), photo: '' })
      ],
      private: { guests: [], share: T('Habari {name}! 💌 Tunakualika kwenye harusi ya {couple}, {date}. Fungua mwaliko wako: {link}', 'Hello {name}! 💌 You are invited to the wedding of {couple} on {date}. Open your invitation: {link}') }
    };
  }

  /* merged design = template defaults + the couple's overrides */
  function design(c) {
    const t = TEMPLATES[c && c.template] || TEMPLATES.royal, d = (c && c.design) || {};
    return { tpl: t, colors: Object.assign({}, t.colors, d.colors || {}), fonts: Object.assign({}, t.fonts, d.fonts || {}), buttons: d.buttons || t.buttons, deco: d.deco || t.deco, texture: d.texture || t.texture, opening: d.opening || t.opening, anim: d.anim || 'full', envelope: d.envelope || t.envelope, seal: d.seal || t.seal, darkSections: t.darkSections };
  }

  /* every translatable text in a content object, for completion indicators and the translation manager */
  function i18nFields(c) {
    const out = [];
    const isI = v => v && typeof v === 'object' && !Array.isArray(v) && ('sw' in v || 'en' in v) && Object.keys(v).every(k => k === 'sw' || k === 'en');
    const walk = (o, path) => {
      if (!o || typeof o !== 'object') return;
      if (isI(o)) { out.push({ path, sw: o.sw || '', en: o.en || '' }); return; }
      for (const k of Object.keys(o)) { if (k === 'private') continue; walk(o[k], path ? path + '.' + k : k); }
    };
    walk(c, '');
    return out;
  }

  G.HarusiEngine = { TEMPLATES, FONTS, SECTION_TYPES, SINGLE, fontsUrl, section, starter, design, i18nFields, T };
})(window);

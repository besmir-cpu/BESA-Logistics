/* First-party campaign attribution for enquiries. No cookies, storage or pixels.
 * Never capture arbitrary URL queries, search terms, contact data or identifiers.
 */
(() => {
  'use strict';
  const current = new URL(window.location.href);
  const campaignKeys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'];
  const clean = value => String(value || '').replace(/[^a-zA-Z0-9 ._\/-]/g, '').trim().slice(0, 100);
  const campaign = new Map(campaignKeys.map(key => [key, clean(current.searchParams.get(key))]));
  let referrerHost = '';
  try {
    const referrer = new URL(document.referrer);
    if (referrer.origin !== current.origin) referrerHost = referrer.hostname.replace(/^www\./, '').slice(0, 120);
  } catch { /* An empty referrer is normal. */ }
  const passedReferrer = current.searchParams.get('referrer_host') || '';
  if (!referrerHost && /^[a-zA-Z0-9.-]{1,120}$/.test(passedReferrer)) referrerHost = passedReferrer;
  const passedPath = current.searchParams.get('landing_path') || '';
  const landingPath = /^\/[a-zA-Z0-9/_.-]{0,159}$/.test(passedPath) ? passedPath : current.pathname.slice(0, 160);

  // Carry campaign details through the homepage-to-application link without storage.
  document.querySelectorAll('a[href]').forEach(link => {
    const target = new URL(link.href, current);
    if (target.origin !== current.origin || !/\/drivers\/?$/.test(target.pathname)) return;
    for (const [key, value] of campaign) if (value && !target.searchParams.has(key)) target.searchParams.set(key, value);
    if (referrerHost && !target.searchParams.has('referrer_host')) target.searchParams.set('referrer_host', referrerHost);
    if ((referrerHost || [...campaign.values()].some(Boolean)) && !target.searchParams.has('landing_path')) target.searchParams.set('landing_path', landingPath);
    link.href = target.href;
  });

  function configureNotificationContact(form, subjectPrefix) {
    const notificationSubject = form.elements.namedItem('subject');
    const whatsappContact = form.elements.namedItem('whatsapp-contact');
    const interest = form.elements.namedItem('interest');
    const mobileField = form.elements.namedItem('mobile');
    const mobileRequirement = form.querySelector('[data-mobile-requirement]');
    const contactText = value => String(value || '').replace(/\s+/g, ' ').trim().slice(0, 100);
    function updateNotificationContact() {
      const name = contactText(form.elements.namedItem('name').value);
      const mobile = contactText(mobileField.value).slice(0, 25);
      notificationSubject.value = [subjectPrefix, name, mobile].filter(Boolean).join(' — ');
      if (interest) {
        mobileField.required = interest.value === 'Driver opportunities';
        if (mobileRequirement) mobileRequirement.textContent = mobileField.required ? '(required)' : '(optional)';
      }
      let digits = mobile.replace(/\D/g, '');
      if (digits.startsWith('00')) digits = digits.slice(2);
      else if (digits.startsWith('0') && digits.length === 11) digits = '44' + digits.slice(1);
      else if (!mobile.startsWith('+') && !/^44\d{10}$/.test(digits)) digits = '';
      if (whatsappContact) whatsappContact.value = /^\d{8,15}$/.test(digits) ? 'https://wa.me/' + digits : '';
    }
    form.addEventListener('input', updateNotificationContact);
    form.addEventListener('change', updateNotificationContact);
    form.addEventListener('submit', updateNotificationContact);
    window.addEventListener('pageshow', updateNotificationContact);
    updateNotificationContact();
  }

  const enquiryForm = document.querySelector('form[name="besa-contact"]');
  if (enquiryForm) configureNotificationContact(enquiryForm, 'BESA website enquiry');

  const form = document.querySelector('form[name="driver-application"]');
  if (form) {
    for (const [key, value] of campaign) if (form.elements.namedItem(key)) form.elements.namedItem(key).value = value;
    form.elements.namedItem('referrer-host').value = referrerHost;
    form.elements.namedItem('landing-path').value = landingPath;
    configureNotificationContact(form, 'BESA driver application');
    const button = form.querySelector('button[type="submit"]');
    const label = button.textContent;
    form.addEventListener('submit', () => { button.disabled = true; button.textContent = 'Sending your details…'; button.setAttribute('aria-busy', 'true'); });
    window.addEventListener('pageshow', () => { button.disabled = false; button.textContent = label; button.removeAttribute('aria-busy'); });
  }

  const source = campaign.get('utm_source');
  const sourceNames = { facebook:'Facebook', instagram:'Instagram', google:'Google', referral:'a recommendation', van:'a BESA van', indeed:'Indeed' };
  const sourceName = sourceNames[(source || '').toLowerCase()];
  const message = sourceName
    ? `Hi BESA, I'm interested in delivery driving from Aylesford. I found you through ${sourceName} and visited your website. Please tell me about current opportunities.`
    : "Hi BESA, I'm interested in delivery driving from Aylesford after visiting your website. Please tell me about current opportunities.";
  document.querySelectorAll('[data-driver-whatsapp]').forEach(link => {
    const target = new URL(link.href);
    if (target.hostname === 'wa.me') { target.searchParams.set('text', message); link.href = target.href; }
  });

  const mobileActions = document.querySelector('.recruitment-mobile-actions');
  if (form && mobileActions && 'IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => { mobileActions.hidden = entries[0].isIntersecting; }, { threshold:0 });
    observer.observe(form);
  }
})();

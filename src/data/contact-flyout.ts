// The "Contact us" side panel sap.com opens from the floating button at the
// bottom right of every page (Flyout). sap.com only renders it on click, so it
// is not part of any captured page; this is its markup as live shows it, with
// the three icons it loads. Captured page CSS styles it once it is inserted
// inside .captured-body.
const icon = (src: string) =>
  `<div class="Image__imageInContactModule--Zhb0M"><div class="Image__wrapper--g1IpI"><div><picture class="Image__pictureAlignment--ceI11" style="position: static;"><img loading="lazy" class="" src="https://www.sap.com${src}" alt="" role="presentation" aria-hidden="true"></picture></div></div></div>`;

const item = (iconSrc: string, title: string, text: string, href?: string, advisor = false, action?: string) =>
  `<div class="InContactModule__item--hZMKr${advisor ? " advisor" : ""}"><div class="InContactModule__row--R5A2l"><div class="">${icon(iconSrc)}</div><div class="InContactModule__textContainer--YWBYl">` +
  (action
    ? `<button type="button" class="Title__onlineInContactModule--CkMtv fontRegular fontBP contact-us-link linkComponent Link__normal--oV3V8" data-contact-action="${action}">`
    : href
      ? `<a class="Title__onlineInContactModule--CkMtv fontRegular fontBP contact-us-link linkComponent Link__normal--oV3V8" tabindex="0" href="${href}" target="_self" rel="nofollow">`
      : `<span class="Title__onlineInContactModule--CkMtv fontRegular fontBP linkComponent Link__normal--oV3V8" tabindex="0" role="link">`) +
  `<span class="Link__text--aW2kR"><p class="Body__root--FCOOV Title__footerText--NRkCg Body__body-s--Qs841 Body__color--Aj694">${title}</p></span>` +
  (action ? "</button>" : href ? "</a>" : "</span>") +
  `<p class="Body__root--FCOOV Text__textInContactModule--Fu0qt Body__body-xs--rC7EP Body__color--Aj694">${text}</p></div></div></div>`;

export const CONTACT_FLYOUT_CONTENT =
  `<div class=""><div class="Content__row--MeiRF"><div class="Content__call--He4u5"><div class="InContactModule__container--aYoj8">` +
  `<div class="Body__root--FCOOV InContactModule__title--ULcnR Body__body-xl--qUg5q Body__color--Aj694">Call us at</div>` +
  `<p class="Body__root--FCOOV Country__countryInContactModule--JOu6P Body__body-xs--rC7EP Body__color--Aj694">Pakistan</p>` +
  `<div class="Phone__phoneInContactModule--NwJKX"><a class="linkComponent Link__normal--oV3V8" tabindex="0" href="tel:+922135824900" target="_self" aria-label="+922135824900 - 3 phone number"><span class="Link__text--aW2kR"><h5 class="Headline__root--lKpRX Phone__numberInContactModule--tRDaJ Headline__headline-s--cO80X Headline__medium--irDyM Headline__color--A3sZu">+922135824900 - 3</h5></span></a></div>` +
  `<p class="Body__root--FCOOV CountrySecond__countrySecondInContactModule--vL2ma Body__body-xs--rC7EP Body__color--Aj694">United States</p>` +
  `<div class="fontMedium Phone__numberInContactModule--tRDaJ PhoneSecond__phoneSecondInContactModule--cIFa5"><a class="linkComponent Link__normal--oV3V8" tabindex="0" href="tel:+18008721727" target="_self" aria-label="+1-800-872-1727 phone number"><span class="Link__text--aW2kR"><p class="Headline__root--lKpRX PhoneSecond__phoneSecondInContactModule--cIFa5 Headline__headline-xxs--MKrVj Headline__medium--irDyM Headline__color--A3sZu">+1-800-872-1727</p></span></a></div>` +
  // sap.com builds this as <p><span><p>; written as HTML that nesting would be
  // split by the parser (an extra empty line), so the outer element is a div.
  `<div class="Body__root--FCOOV PhoneAfter__phoneAfterTextInContactModule--VJDiy fontLight Body__body-xs--rC7EP Body__color--Aj694"><span><p>Or see our complete list of <a href="/about/company/office-locations" target="_self">local country numbers</a></p></span></div>` +
  `</div></div><div class="Content__service--vHjEz"><div class="ServiceContainer__containerInContactModule--nH4_Y"><div class="InContactModule__container--_9jjk">` +
  item("/dam/application/imagelibrary/icons/301000/301103-da-icon.svg/301103-da-icon.svg", "Ask Joule", "Chat with AI assistant Joule to get quick answers now.", undefined, true, "joule") +
  item("/dam/application/imagelibrary/icons/298000/298855-headset-icon-grey8.svg/298855-headset-icon-grey8.svg", "Call me now", "SAP can call you to discuss any questions you have.", undefined, false, "call") +
  item("/dam/application/imagelibrary/icons/299000/299250-email-icon-grey8.svg/299250-email-icon-grey8.svg", "Contact us", "Send us your comments, questions, or feedback.", "/registration/contact") +
  `</div></div></div></div></div>`;

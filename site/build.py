#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Builds the سنان dental clinic site — static multi-page, one shared stylesheet."""
import os, shutil, sys
from data import CFG, CLINIC, NAV, DOCTORS, TREATMENTS, FAQS, SVC_IMG, DOC_IMG

ROOT = os.path.dirname(os.path.abspath(__file__))
# Output directory: first argument, else SITE_OUT, else the local build folder.
OUT = (sys.argv[1] if len(sys.argv) > 1 else os.environ.get('SITE_OUT')
       or os.path.expanduser('~/dl/out/dental-site'))
OUT = os.path.abspath(OUT)
# The phone/WhatsApp number is a fictional demo number, so there is deliberately
# no tel:/wa.me link anywhere: those controls render as disabled, labelled
# non-links (class "demo-off") until a real clinic supplies a real number.
DEMO_TAG = '<span class="demo-tag">تجريبي</span>'



TOOTH = """<svg class="tooth" viewBox="0 0 300 380" role="img" aria-label="سن">
<defs>
  <linearGradient id="tBody" x1="0.15" y1="0.02" x2="0.9" y2="1">
    <stop offset="0" stop-color="#FFFFFF"/><stop offset="0.35" stop-color="#FBFEFD"/>
    <stop offset="0.62" stop-color="#E6F7F2"/><stop offset="0.85" stop-color="#CCF0E6"/>
    <stop offset="1" stop-color="#A7E8D8"/>
  </linearGradient>
  <linearGradient id="tRim" x1="1" y1="0.1" x2="0" y2="0.9">
    <stop offset="0" stop-color="#2DD4BF" stop-opacity="0.45"/>
    <stop offset="0.35" stop-color="#FFFFFF" stop-opacity="0.1"/>
    <stop offset="1" stop-color="#FFFFFF" stop-opacity="0.85"/>
  </linearGradient>
  <radialGradient id="tHi" cx="0.3" cy="0.2" r="0.55">
    <stop offset="0" stop-color="#FFFFFF" stop-opacity="1"/>
    <stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="tRoot" cx="0.5" cy="0.42" r="0.62">
    <stop offset="0" stop-color="#5EEAD4" stop-opacity="0"/>
    <stop offset="0.72" stop-color="#5EEAD4" stop-opacity="0.12"/>
    <stop offset="1" stop-color="#14B8A6" stop-opacity="0.5"/>
  </radialGradient>
  <linearGradient id="tDrop" x1="0" y1="0" x2="0.6" y2="1">
    <stop offset="0" stop-color="#FFFFFF" stop-opacity="0.95"/>
    <stop offset="1" stop-color="#5EEAD4" stop-opacity="0.8"/>
  </linearGradient>
</defs>
<path d="M60,140 C56,100 76,66 104,58 C114,55 120,66 128,66 C138,66 142,54 152,54
         C162,54 166,66 176,66 C184,66 190,55 200,58 C228,66 248,100 244,140
         C241,168 232,182 230,206 C228,232 238,266 228,306 C222,332 200,336 194,312
         C186,280 196,252 186,230 C178,212 168,204 150,204 C132,204 122,212 114,230
         C104,252 114,280 106,312 C100,336 78,332 72,306 C62,266 72,232 70,206
         C68,182 59,168 60,140 Z" fill="url(#tBody)"/>
<path d="M60,140 C56,100 76,66 104,58 C114,55 120,66 128,66 C138,66 142,54 152,54
         C162,54 166,66 176,66 C184,66 190,55 200,58 C228,66 248,100 244,140
         C241,168 232,182 230,206 C228,232 238,266 228,306 C222,332 200,336 194,312
         C186,280 196,252 186,230 C178,212 168,204 150,204 C132,204 122,212 114,230
         C104,252 114,280 106,312 C100,336 78,332 72,306 C62,266 72,232 70,206
         C68,182 59,168 60,140 Z" fill="url(#tRim)" opacity="0.7"/>
<path d="M60,140 C56,100 76,66 104,58 C114,55 120,66 128,66 C138,66 142,54 152,54
         C162,54 166,66 176,66 C184,66 190,55 200,58 C228,66 248,100 244,140
         C241,168 232,182 230,206 C228,232 238,266 228,306 C222,332 200,336 194,312
         C186,280 196,252 186,230 C178,212 168,204 150,204 C132,204 122,212 114,230
         C104,252 114,280 106,312 C100,336 78,332 72,306 C62,266 72,232 70,206
         C68,182 59,168 60,140 Z" fill="url(#tRoot)"/>
<ellipse cx="112" cy="112" rx="52" ry="42" fill="url(#tHi)"/>
<path d="M96,74 C110,64 124,60 138,60" fill="none" stroke="#FFFFFF" stroke-width="8"
      stroke-linecap="round" opacity="0.95"/>
<path d="M196,80 C210,92 218,108 220,126" fill="none" stroke="#FFFFFF" stroke-width="4.5"
      stroke-linecap="round" opacity="0.55"/>
<path d="M150,204 C150,222 150,240 150,252" fill="none" stroke="#5EEAD4" stroke-width="3"
      stroke-linecap="round" opacity="0.35"/>
<g fill="url(#tDrop)">
  <ellipse cx="46" cy="150" rx="5" ry="7.5" opacity="0.9"/>
  <ellipse cx="34" cy="186" rx="3.4" ry="5" opacity="0.75"/>
  <ellipse cx="56" cy="216" rx="4" ry="6" opacity="0.6"/>
  <ellipse cx="252" cy="156" rx="4.4" ry="6.4" opacity="0.85"/>
  <ellipse cx="266" cy="196" rx="3" ry="4.6" opacity="0.7"/>
  <ellipse cx="240" cy="232" rx="3.6" ry="5.2" opacity="0.55"/>
  <circle cx="86" cy="66" r="3.2" opacity="0.85"/><circle cx="218" cy="60" r="2.4" opacity="0.7"/>
</g>
<g stroke="#FFFFFF" stroke-width="2.6" stroke-linecap="round" opacity="0.9">
  <path d="M40,128 l0,-13 M33.5,121.5 l13,0"/><path d="M258,134 l0,-11 M252.5,128.5 l11,0"/>
</g>
</svg>"""


def stars(n=5):
    return "".join('<svg viewBox="0 0 24 24"><use href="#i-star"/></svg>' for _ in range(n))


def slot_photo(h=None, label="صورة عينة", src=None, alt=""):
    """A photo slot. With `src` it holds a bundled local image; without one it stays a
    labelled sample composition, so a slot with no suitable photo is never faked."""
    st = f' style="height:{h}px"' if h else ''
    if src:
        return (f'<div class="ph-img"{st}>'
                f'<img src="assets/img/{src}" alt="{alt}"></div>')
    return (f'<div class="ph-img"{st}><span class="mk">'
            f'<svg viewBox="0 0 24 24"><use href="#i-tooth"/></svg><em>{label}</em></span></div>')


def av(label=""):
    return f'<span class="av" title="{label}"><svg viewBox="0 0 24 24"><use href="#i-user"/></svg></span>'

SPRITE = """<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
<symbol id="i-check" viewBox="0 0 16 16"><path d="M3.2 8.6l3.1 3.1L12.9 4.9" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></symbol>
<symbol id="i-lock" viewBox="0 0 16 16"><rect x="3.7" y="7.1" width="8.6" height="6.4" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M5.9 7.1V5.7a2.1 2.1 0 0 1 4.2 0v1.4" fill="none" stroke="currentColor" stroke-width="1.4"/></symbol>
<symbol id="i-wa" viewBox="0 0 16 16"><path d="M8 1.6a6.3 6.3 0 0 0-5.4 9.6L1.7 14.3l3.2-.9A6.3 6.3 0 1 0 8 1.6z" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M5.6 5.1c.2-.1.5 0 .6.2l.6 1c.1.2 0 .4-.1.5l-.4.4c-.1.1-.1.3 0 .4.4.6 1 1.2 1.6 1.5.1.1.3.1.4 0l.4-.4c.1-.1.3-.2.5-.1l1 .6c.2.1.3.4.2.6-.2.6-.8 1-1.4 1-1.7 0-3.9-2.1-3.9-3.8 0-.6.4-1.2 1-1.4z" fill="currentColor"/></symbol>
<symbol id="i-tel" viewBox="0 0 24 24"><path d="M6.6 3.5c.5-.5 1.3-.4 1.7.2l1.6 2.4c.3.5.2 1.1-.2 1.5l-.9.8c-.3.3-.3.7-.1 1 1 1.7 2.4 3.1 4.1 4.1.3.2.7.2 1-.1l.8-.9c.4-.4 1-.5 1.5-.2l2.4 1.6c.6.4.7 1.2.2 1.7-1.4 1.5-3.3 2-5.1 1.3-3.6-1.4-6.6-4.4-8-8-.7-1.8-.2-3.7 1.3-5.1z" fill="currentColor"/></symbol>
<symbol id="i-tooth" viewBox="0 0 24 24"><path d="M12 3c3.6 0 6 2.2 6.3 5.6.2 2-.7 3.3-1 5-.3 1.7.3 3.6-.6 5.4-.6 1.2-2 1.2-2.5 0-.6-1.6-.2-3.3-.9-4.7-.4-.9-1-1.2-1.3-1.2s-.9.3-1.3 1.2c-.7 1.4-.3 3.1-.9 4.7-.5 1.2-1.9 1.2-2.5 0-.9-1.8-.3-3.7-.6-5.4-.3-1.7-1.2-3-1-5C6 5.2 8.4 3 12 3z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></symbol>
<symbol id="i-shield" viewBox="0 0 24 24"><path d="M12 3.2l7 2.5v6c0 4.2-2.9 7.5-7 8.9-4.1-1.4-7-4.7-7-8.9v-6z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M9 11.9l2.1 2.1 4-4.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></symbol>
<symbol id="i-clock" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.3" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M12 7.4V12l3.2 1.9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></symbol>
<symbol id="i-users" viewBox="0 0 24 24"><circle cx="9.4" cy="8.4" r="3.3" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M3.4 19.4c0-3.1 2.7-5.1 6-5.1s6 2 6 5.1" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M16.4 6.1a3.1 3.1 0 0 1 0 5.9M17.6 14.7c1.9.5 3.2 2.1 3.2 4.4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></symbol>
<symbol id="i-cal" viewBox="0 0 24 24"><rect x="3.6" y="5.4" width="16.8" height="15" rx="2.6" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M3.6 9.9h16.8M8.4 3.6v3.4M15.6 3.6v3.4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></symbol>
<symbol id="i-pin" viewBox="0 0 24 24"><path d="M12 21c4.2-4.6 6.3-7.6 6.3-10.4A6.3 6.3 0 0 0 5.7 10.6C5.7 13.4 7.8 16.4 12 21z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><circle cx="12" cy="10.4" r="2.3" fill="none" stroke="currentColor" stroke-width="1.5"/></symbol>
<symbol id="i-star" viewBox="0 0 24 24"><path d="M12 2.6l2.9 5.9 6.5.9-4.7 4.6 1.1 6.4L12 17.4 6.2 20.4l1.1-6.4L2.6 9.4l6.5-.9z" fill="currentColor"/></symbol>
<symbol id="i-user" viewBox="0 0 24 24"><circle cx="12" cy="8.6" r="3.7" fill="currentColor"/><path d="M4.6 20.2c0-3.6 3.3-5.9 7.4-5.9s7.4 2.3 7.4 5.9z" fill="currentColor"/></symbol>
<symbol id="i-arrow" viewBox="0 0 24 24"><path d="M14.5 5.5L8 12l6.5 6.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></symbol>
<symbol id="i-spark" viewBox="0 0 24 24"><path d="M12 3.4l1.7 5 5 1.7-5 1.7-1.7 5-1.7-5-5-1.7 5-1.7z" fill="currentColor"/></symbol>
</defs></svg>"""


def head(title, depth=""):
    return f"""<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title} — {CFG['name']} · {CFG['tag']}</title>
<meta name="description" content="سنان في المنصورة. أسعار معلنة، تسعة أطباء، وابتسامة طبيعية.">
<link rel="stylesheet" href="{depth}assets/fonts3.css">
<link rel="stylesheet" href="{depth}assets/site3.css">
</head>
<body>
{SPRITE}"""


def header(active):
    parts = []
    for h, t, short in NAV:
        cls = ' class="on"' if h == active else ''
        parts.append(f'<a href="{h}"{cls}>{short}</a>')
    return f"""<div class="demo-bar">نسخة عرض: العيادة دي مثال مش عيادة حقيقية. الأسماء والأطباء والتقييمات والأسعار كلها نماذج، والتليفون والواتساب مش شغالين. بيانات العرض بترجع للحالة الأولى مع كل إعادة تشغيل، ومفيش دفع حقيقي.</div><header class="hd"><div class="wrap hd-in">
  <a class="brand" href="index.html">
    <span class="mk"><svg viewBox="0 0 40 40"><defs>
      <linearGradient id="lg1" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#14B8A6"/><stop offset="1" stop-color="#0F766E"/>
      </linearGradient></defs>
      <rect x="1" y="1" width="38" height="38" rx="12" fill="#E6F7F2"/>
      <path d="M20 9c5 0 8.4 3 8.8 7.6.2 2.6-1 4.3-1.4 6.5-.4 2.2.4 4.7-.8 7-.8 1.6-2.6 1.6-3.3 0-.8-2.1-.3-4.3-1.2-6.1-.5-1.1-1.3-1.5-2.1-1.5s-1.6.4-2.1 1.5c-.9 1.8-.4 4-1.2 6.1-.7 1.6-2.5 1.6-3.3 0-1.2-2.3-.4-4.8-.8-7-.4-2.2-1.6-3.9-1.4-6.5C11.6 12 15 9 20 9z"
        fill="url(#lg1)"/>
      <path d="M12.4 26.6c3 2.2 12.2 2.2 15.2 0" fill="none" stroke="#F7B500" stroke-width="2.1" stroke-linecap="round"/>
    </svg></span>
    <span><span class="wm">{CFG['name']}</span><span class="en">DENTAL CLINIC</span>
    <span class="tg">{CFG['tag']}</span></span>
  </a>
  <div class="hd-cta">
    <span class="hd-tel demo-off" aria-disabled="true" title="رقم تجريبي للعرض، مش شغال">
      <span class="pi"><svg viewBox="0 0 24 24"><use href="#i-tel"/></svg></span>
      <span><span class="k">الحجز والاستفسار</span><b class="num">{CFG['tel']}</b></span>
      {DEMO_TAG}
    </span>
    <a class="btn sm" href="booking.html">احجز الميعاد</a>
  </div>
  <nav class="nav">{"".join(parts)}</nav>
</div></header>
<main>"""


def footer():
    l1 = "".join(f'<li><a href="{h}">{t}</a></li>' for h, t, _ in NAV[:4])
    l2 = "".join(f'<li><a href="{h}">{t}</a></li>' for h, t, _ in NAV[4:])
    br = (f'<li><b>{CLINIC["addr"]}</b><br><span class="dim">{CLINIC["land"]} · '
          f'{CLINIC["detail"]}</span></li>')
    return f"""</main>
<footer class="ft"><div class="wrap">
  <div class="ft-in">
    <div>
      <a class="brand" href="index.html"><span class="mk"><svg viewBox="0 0 40 40">
        <rect x="1" y="1" width="38" height="38" rx="12" fill="#E6F7F2"/>
        <path d="M20 9c5 0 8.4 3 8.8 7.6.2 2.6-1 4.3-1.4 6.5-.4 2.2.4 4.7-.8 7-.8 1.6-2.6 1.6-3.3 0-.8-2.1-.3-4.3-1.2-6.1-.5-1.1-1.3-1.5-2.1-1.5s-1.6.4-2.1 1.5c-.9 1.8-.4 4-1.2 6.1-.7 1.6-2.5 1.6-3.3 0-1.2-2.3-.4-4.8-.8-7-.4-2.2-1.6-3.9-1.4-6.5C11.6 12 15 9 20 9z"
          fill="url(#lg1)"/>
        <path d="M12.4 26.6c3 2.2 12.2 2.2 15.2 0" fill="none" stroke="#F7B500" stroke-width="2.1" stroke-linecap="round"/>
      </svg></span><span><span class="wm">{CFG['name']}</span></span></a>
      <p class="tg">سنان في المنصورة من {CFG['since']}. أسعار معلنة، وتسعة أطباء بتخصصات،
      وكنت خايفة... الحجز على واتساب وبيتأكد في نفس اليوم.</p>
      <p class="tg" style="margin-top:8px"><span class="num">{CFG['rating']}</span> من <span class="num">5</span> · <span class="num">{CFG['reviews']}</span> تقييم · أرقام عينة للعرض</p>
      <div class="soc">
        <span class="demo-off" role="img" aria-label="واتساب: رقم تجريبي، مش شغال" title="رقم تجريبي للعرض، مش شغال"><svg viewBox="0 0 16 16"><use href="#i-wa"/></svg></span>
        <span class="demo-off" role="img" aria-label="التليفون: رقم تجريبي، مش شغال" title="رقم تجريبي للعرض، مش شغال"><svg viewBox="0 0 24 24"><use href="#i-tel"/></svg></span>
        <a href="contact.html" aria-label="العنوان والمواعيد"><svg viewBox="0 0 24 24"><use href="#i-pin"/></svg></a>
      </div>
    </div>
    <div><h4>الصفحات</h4><ul>{l1}</ul></div>
    <div><h4>وكمان</h4><ul>{l2}</ul></div>
    <div>
      <h4>مواعيد العمل</h4>
      <ul><li>السبت – الخميس · <span class="num">10:00</span> ص – <span class="num">9:00</span> م</li>
      <li>الجمعة · <span class="num">4:00</span> م – <span class="num">9:00</span> م</li></ul>
      <h4 style="margin-top:14px">العنوان</h4>
      <ul>{br}</ul>
      <ul style="margin-top:10px"><li><span class="big num demo-off" aria-disabled="true" title="رقم تجريبي للعرض، مش شغال">{CFG['tel']}</span> {DEMO_TAG}</li></ul>
    </div>
  </div>
  <div class="ft-bar">
    <p>© <span class="num">2026</span> {CFG['name']} · {CFG['tag']}</p>
    <p>موقع تجريبي: أسماء الأطباء والتقييمات والحالات وكل الأرقام بيانات عرض. الأسعار المعروضة أسعار عينة وبتتأكد في الكشف.</p>
  </div>
</div></footer>
</body></html>"""


def page(slug, title, body, active, extra_body="", depth=""):
    doc = head(title, depth) + header(active) + body + footer() + extra_body
    with open(os.path.join(OUT, slug), "w", encoding="utf-8") as f:
        f.write(doc)


def plist(rows, head=True):
    out = ['<ul class="plist">']
    if head:
        out.append('<li class="phead"><span>الخدمة</span><span>السعر · ج.م</span></li>')
    for name, sub, price in rows:
        s = f'<span class="sub">{sub}</span>' if sub else ''
        out.append(f'<li><span class="pname">{name}{s}</span><span class="leader"></span>'
                   f'<span class="pprice num">{price}</span></li>')
    out.append('</ul>')
    return "".join(out)


def clinic_block():
    b = CLINIC
    return f"""<div class="branches"><div class="br">
      <div class="k">عيادة سنان · المنصورة</div>
      <div class="v">{b['addr']}</div>
      <div class="s">{b['land']}</div>
      <div class="s dim">{b['detail']} · {b['note']}</div>
      <div class="hours-sm">{b['hours']}</div>
      <div class="br-f"><span class="btn sm demo-off" aria-disabled="true" title="رقم تجريبي للعرض، مش شغال">احجز على واتساب {DEMO_TAG}</span>
      <span class="link num demo-off" aria-disabled="true" title="رقم تجريبي للعرض، مش شغال">{b['tel']} {DEMO_TAG}</span></div>
    </div></div>"""


# ------------------------------------------------------------------ home
def home():
    top = TREATMENTS[:6]
    svc = "".join(
        f"""<a class="svc" href="{t['slug']}.html">
      {slot_photo(104, src=SVC_IMG.get(t['slug']), alt='عيادة أسنان — صورة توضيحية')}
      <span class="ic"><svg viewBox="0 0 24 24"><use href="#i-tooth"/></svg></span>
      <span class="t">{t['name']}</span>
      <span class="d">{t['lede']}</span>
      <span class="price"><i>من</i><span class="num">{t['from_']}</span> <span class="u">ج.م</span></span>
      <span class="tags"><span class="tag">{t['unit']}</span></span>
      <span class="go">احجز الآن</span>
    </a>""" for t in top)

    docs3 = "".join(f"""<div class="doc">
      {slot_photo(None, 'عينة', src=DOC_IMG.get(d[0]), alt='طبيب أسنان — صورة توضيحية')}
      <div>
        <div class="nm">{d[0]}</div>
        <div class="sp">{d[1]}</div>
        <div class="ex">{d[2]}</div>
      </div>
    </div>""" for d in DOCTORS[:4])

    faq4 = "".join(f"""<details class="qa"><summary><span class="pm">+</span>{q}</summary>
      <div class="a">{a}</div></details>""" for q, a in FAQS[:4])

    return f"""
<div class="wrap">
  <section class="hero">
    <div class="txt">
      <span class="eb"><i></i>سنان · المنصورة · من {CFG['since']}</span>
      <h1>من الخوف<br><span class="hl">للحظة المراية.<svg viewBox="0 0 200 10"
        preserveAspectRatio="none"><path d="M3,7 C40,2 78,9 118,5 C148,2 174,7 197,4"
        fill="none" stroke="#F7B500" stroke-width="3.4" stroke-linecap="round"/></svg></span></h1>
      <p class="lede">الكشف <span class="num">150</span> جنيه، والعلاج بيبدأ بعد ما تعرف خطته وسعره.
      الأسعار منشورة، ومفيش سعر بيتغير في الاستقبال.</p>
      <div class="acts">
        <a class="btn" href="booking.html">احجز الميعاد</a>
        <a class="btn ghost" href="services.html">شوف الخدمات</a>
      </div>
      <div class="rate">
        <span class="stars">{stars()}</span>
        <b class="num">{CFG['rating']}</b>
        <span class="sm">من <span class="num">5</span> · <span class="num">{CFG['reviews']}</span> تقييم · أرقام عينة للعرض</span>
        <span class="avwrap"><span class="avs">{av()}{av()}{av()}{av()}</span>
        <span class="cap">صور توضيحية</span></span>
      </div>
      <a class="slotmini" href="booking.html">
        <span class="ic"><svg viewBox="0 0 24 24"><use href="#i-cal"/></svg></span>
        <span><em>أقرب ميعاد فاضي</em><b data-nearest-slot>شوف المواعيد المتاحة</b></span>
        <span class="go">اختار</span>
      </a>
    </div>

    <div class="toothbox">
      <span class="glow"></span>
      {TOOTH}
      <span class="ripple"></span>
      <div class="badge-f b1"><span class="ic"><svg viewBox="0 0 16 16"><use href="#i-wa"/></svg></span>
        <span><b>ابتسامة طبيعية</b><span>نتائج تدوم لسنوات</span></span></div>
      <div class="badge-f b2"><span class="ic"><svg viewBox="0 0 24 24"><use href="#i-shield"/></svg></span>
        <span><b>تقويم وزراعة</b><span>بخطط تقسيط ميسرة</span></span></div>
      <div class="badge-f b3"><span class="ic"><svg viewBox="0 0 24 24"><use href="#i-pin"/></svg></span>
        <span><b>كنت خايفة..</b><span>بس التجربة كانت مريحة جدًا</span></span></div>
    </div>

    <div class="feats">
      <div><span class="ic"><svg viewBox="0 0 24 24"><use href="#i-cal"/></svg></span>
        <b>خطة وسعر</b><span>قبل البدء</span></div>
      <div><span class="ic"><svg viewBox="0 0 16 16"><use href="#i-wa"/></svg></span>
        <b>تأكيد واتساب</b><span>في نفس اليوم</span></div>
      <div><span class="ic"><svg viewBox="0 0 24 24"><use href="#i-pin"/></svg></span>
        <b>عنوان واحد</b><span>شارع الجمهورية</span></div>
    </div>
  </section>

  <section class="trust">
    <div><span class="ic"><svg viewBox="0 0 24 24"><use href="#i-cal"/></svg></span>
      <span class="tx"><b class="num">12</b><span class="lb">سنة في المنصورة</span></span></div>
    <div><span class="ic"><svg viewBox="0 0 24 24"><use href="#i-users"/></svg></span>
      <span class="tx"><b class="num">24</b><span class="lb">ساعة لإلغاء مجاني</span></span></div>
    <div><span class="ic"><svg viewBox="0 0 24 24"><use href="#i-tooth"/></svg></span>
      <span class="tx"><b class="num">9</b><span class="lb">أطباء بتخصصات</span></span></div>
    <div><span class="ic"><svg viewBox="0 0 24 24"><use href="#i-pin"/></svg></span>
      <span class="tx"><b class="num">150</b><span class="lb">جنيه الكشف</span></span></div>
  </section>

  <section>
    <div class="sh">
      <div>
        <span class="k">خدماتنا والأسعار</span>
        <h2>الخدمات والأسعار</h2>
        <p class="sub">ستة من أكتر العلاجات اللي بنشوفها. كل سعر جنبه وحدته، واللي مش بنعمله بنقولك عليه.</p>
      </div>
      <div class="side"><a class="link" href="services.html">كل الخدمات</a></div>
    </div>
    <div class="svc-row">{svc}</div>
    <p class="fine" style="margin-top:12px"><span class="sample">أسعار عينة</span>
      السعر النهائي بيتحدد بعد الكشف وبيتكتب لك قبل ما نبدأ.</p>
  </section>

  <section>
    <div class="sh">
      <div><span class="k">الأسعار</span><h2>قائمة قصيرة، وكلها معلنة.</h2>
        <p class="sub">الكشف بيتخصم من العلاج لو عملته في نفس الزيارة.</p></div>
      <span class="sample">أسعار عينة</span>
    </div>
    <div class="split">
      <div>
        {plist([("كشف أول مرة","30 دقيقة","150"),("حشو كومبوزيت","السن","700"),
                ("علاج عصب","الجلسة","900"),("تنظيف جير","الجلسة","600"),
                ("تاج زيركون","السن","4,500"),("فينير","السن","5,500")])}
        <p style="margin-top:14px"><a class="link" href="services.html">القائمة الكاملة والوحدات</a></p>
      </div>
      <div class="sidenote">
        <p class="fine">كل سعر مكتوب جنبه الوحدة: للسن، للجلسة، للفك. يعني فينير <span class="num">5,500</span>
        مش ابتسامة كاملة، وده اللي بيمنع الخلاف في الاستقبال.</p>
        <p class="fine" style="margin-top:12px">السعر النهائي بيتحدد بعد الكشف، وبنكتبه لك قبل ما نبدأ.
        لو الخطة اتغيرت في النص، بنقولك قبلها.</p>
        <p class="fine" style="margin-top:12px">مفيش عروض ولا خصومات. السعر واحد لكل حد.</p>
      </div>
    </div>
  </section>

  <section>
    <div class="sh"><div><span class="k">إزاي بنشتغل</span><h2>تلات خطوات، ومفيش مفاجآت في النص.</h2></div></div>
    <div class="steps">
      <div class="st"><div class="k">01 · الحجز</div><h3>تحجز من الموقع</h3>
        <p>اختار الخدمة والوقت، وادفع عربون صغير أونلاين. بنأكد في نفس اليوم، ولو الميعاد اتاخد بنقترح بديل قريب.</p></div>
      <div class="st"><div class="k">02 · الكشف</div><h3>تيجي تتكشف</h3>
        <p>أشعة لو محتاجة، وكلام قبل أي شغل. الكشف <span class="num">30</span> دقيقة.</p></div>
      <div class="st"><div class="k">03 · الخطة</div><h3>تعرف السعر قبل ما نبدأ</h3>
        <p>خطة مكتوبة وسعر نهائي. لو اتغير حاجة، بنقولك قبلها مش بعدها.</p></div>
    </div>
  </section>

  <section class="dband">
    <div class="sh"><div><span class="k">فريقنا الطبي</span><h2>أطباء بتخصصات واضحة.</h2></div></div>
    {docs3}
    <p class="imgnote">الصور نماذج توضيحية.</p>
    <div class="more"><a class="btn ghost sm" href="doctors.html">كل الأطباء</a></div>
  </section>

  <div class="two">
    <section>
      <div class="sh"><div><span class="k">آراء المرضى</span><h2>شكل صفحة الآراء.</h2>
        <p class="sub">آراء عينة مكتوبة للعرض، مش آراء مرضى حقيقيين.</p></div></div>
      <div class="rvs">
        <blockquote><span class="stars">{stars()}</span>
          <p>«كنت بخاف من دكتور الأسنان من وأنا صغير. قعدوا يشرحوا لي كل خطوة قبل ما يعملوها.»</p>
          <cite>{av()}<span><b>محمد ع.</b><span>تقويم شفاف</span></span></cite></blockquote>
        <blockquote><span class="stars">{stars()}</span>
          <p>«السعر اللي قالوه في الأول هو اللي دفعته. مفيش حاجة زادت في النص.»</p>
          <cite>{av()}<span><b>سارة إ.</b><span>حشو وعلاج عصب</span></span></cite></blockquote>
        <blockquote><span class="stars">{stars()}</span>
          <p>«حجزت على واتساب بالليل، وردوا عليّ الصبح وثبتوا الميعاد.»</p>
          <cite>{av()}<span><b>كريم م.</b><span>تنظيف جير</span></span></cite></blockquote>
      </div>
      <p style="margin-top:12px"><a class="link" href="reviews.html">آراء أكتر (عينة)</a></p>
    </section>

    <section>
      <div class="sh"><div><span class="k">أسئلة شائعة</span><h2>اللي بتسأل عنه قبل ما تحجز.</h2></div></div>
      <div class="faqs">{faq4}</div>
      <p style="margin-top:12px"><a class="link" href="faq.html">كل الأسئلة</a></p>
    </section>
  </div>

  <section>
    <div class="sh"><div><span class="k">العنوان</span><h2>عنوان الشارع لوحده مش كفاية.</h2>
      <p class="sub">بنقولك فوق إيه وجنب إيه، وامتى بيفتح.</p></div></div>
    {clinic_block()}
  </section>
</div>

<section class="ref-exp"><div><p class="eyebrow">تجربة مختلفة</p><h2>تجربة مختلفة من أول دخولك العيادة</h2><p>أحدث الأجهزة، تعقيم كامل، فريق متخصص، وخطط تقسيط ميسرة — كل ده في مكان واحد، وبخطة مكتوبة قبل ما نبدأ.</p><p>بيانات عرض تجريبية</p><a class="btn" href="booking.html">احجز الميعاد</a></div><img src="/assets/img/band-cta.jpg" alt="داخل عيادة أسنان — صورة توضيحية" loading="lazy"></section><section class="band"><div class="wrap band-in">
  <div>{slot_photo(150, 'صورة عينة', src='band-cta.jpg', alt='داخل عيادة أسنان — صورة توضيحية')}</div>
  <div>
    <h2>جاهز تبدأ رحلة ابتسامتك؟</h2>
    <p>ابعت لنا على واتساب وقولنا إيه اللي حاسس بيه. مش لازم تعرف اسم العلاج ولا تعرف تسعّر حاجة.</p>
    <div class="acts">
      <span class="btn demo-off" aria-disabled="true" title="رقم تجريبي للعرض، مش شغال"><svg class="wa-i" viewBox="0 0 16 16"><use href="#i-wa"/></svg>واتساب · <span class="num">{CFG['tel']}</span> {DEMO_TAG}</span>
      <span class="btn ghost demo-off" aria-disabled="true" title="رقم تجريبي للعرض، مش شغال">كلّمنا {DEMO_TAG}</span>
    </div>
  </div>
</div></section>
"""


# ------------------------------------------------------------------ services hub
def services_hub():
    fams = {}
    for t in TREATMENTS:
        fams.setdefault(t['fam'], []).append(t)
    blocks = []
    for fam, items in fams.items():
        rows = "".join(
            f"""<a class="trow" href="{t['slug']}.html">
          <span class="t">{t['name']}</span>
          <span class="d">{t['lede']}</span>
          <span class="p"><i>من</i><span class="num">{t['from_']}</span> <span class="u">{t['unit']}</span></span>
        </a>""" for t in items)
        blocks.append(f"""<section class="fam">
      <div class="cblock"><div class="k">{fam}</div></div>
      {rows}
    </section>""")
    return f"""
<div class="wrap">
  <div class="ph">
    <div class="eyebrow">الخدمات والأسعار</div>
    <h1>اللي بنعمله، وبكام.</h1>
    <p class="lede">كل علاج له صفحة فيها السعر والوحدة واللي متضمن واللي مش متضمن. الأسعار أسعار عينة
    بنحدّثها، والسعر النهائي بيتحدد بعد الكشف وبيتكتب قبل ما نبدأ.</p>
    <div class="meta">
      <span class="sample">أسعار عينة</span>
      <span class="fine">آخر تحديث <span class="num">ديسمبر 2026</span> · <span class="num">12</span> علاج</span>
    </div>
  </div>
  <div class="fams">{"".join(blocks)}</div>

  <section>
    <div class="sh"><h2>حاجات لازم تعرفها قبل ما تحجز</h2>
      <p class="sub">دي مش شروط، دي الحاجات اللي بتفرق في الفلوس والوقت.</p></div>
    <div class="steps">
      <div class="st"><div class="k">الكشف</div><h3>بيتخصم من العلاج</h3>
        <p>لو عملت العلاج في نفس الزيارة، الـ <span class="num">150</span> بيتخصموا من الفاتورة.</p></div>
      <div class="st"><div class="k">التقسيط</div><h3>لحد <span class="num">6</span> شهور</h3>
        <p>على كروت الائتمان من البنوك المصرية، للعلاج اللي فوق <span class="num">3,000</span> جنيه.</p></div>
      <div class="st"><div class="k">التأمين</div><h3>فاتورة وتقرير، مش تعاقد</h3>
        <p>مفيش تعاقد مباشر مع شركات التأمين. بنطلع فاتورة مختومة وتقرير طبي تقدمه للشركة.</p></div>
    </div>
  </section>
</div>

<section class="band"><div class="wrap band-in">
  <div><h2>عايز تعرف حالتك محتاجة إيه؟</h2>
    <p>ابعت صورة أو قولنا الشكوى على واتساب، وإحنا نقولك تيجي لكشف ولا تستنى.</p></div>
  <div class="acts"><span class="btn lg demo-off" aria-disabled="true" title="رقم تجريبي للعرض، مش شغال"><svg class="wa-i" viewBox="0 0 16 16"><use href="#i-wa"/></svg>واتساب · <span class="num">{CFG['tel']}</span> {DEMO_TAG}</span></div>
</div></section>
"""


# ------------------------------------------------------------------ treatment page
def treatment(t):
    rows = plist(t['rows'])
    inc = "".join(f"<li>{x}</li>" for x in t['inc'])
    others = [x for x in TREATMENTS if x['slug'] != t['slug']][:3]
    rel = "".join(f'<a class="trow" href="{o["slug"]}.html"><span class="t">{o["name"]}</span>'
                  f'<span class="p"><i>من</i><span class="num">{o["from_"]}</span> <span class="u">ج.م</span></span></a>' for o in others)
    return f"""
<div class="wrap">
  <div class="ph">
    <div class="eyebrow">{t['fam']} · من <span class="num">{t['from_']}</span> {t['unit']}</div>
    <h1>{t['name']}</h1>
    <p class="lede">{t['lede']}</p>
    <p class="lede" style="margin-top:8px"><b>لمين:</b> {t['who']}</p>
    <div class="meta">
      <span class="btn demo-off" aria-disabled="true" title="رقم تجريبي للعرض، مش شغال">
        <svg class="wa-i" viewBox="0 0 16 16"><use href="#i-wa"/></svg>اسأل على واتساب {DEMO_TAG}</span>
      <a class="btn ghost" href="booking.html">احجز كشف</a>
      <span class="sample">أسعار عينة</span>
    </div>
  </div>

  <div class="tgrid">
    <div>
      <div class="cblock" style="margin-top:0"><div class="k">السعر</div>
        <div class="s">كل سطر مكتوب جنبه الوحدة، واللي متضمن فيه.</div></div>
      {rows}
      <p class="fine" style="margin-top:14px">السعر النهائي بعد الكشف. لو الحالة محتاجة خطوة زيادة، بنقولك قبل ما نعملها.</p>
    </div>
    <aside>
      <div class="cblock" style="margin-top:0"><div class="k">بيتضمن إيه</div></div>
      <ul class="ticks">{inc}</ul>
      <div class="cblock"><div class="k">الوقت</div><div class="s">{t['time']}</div></div>
      <div class="cblock"><div class="k">المكان</div>
        <div class="s">فيه الأشعة والمعمل، والدور التاني بأسانسير. <a class="link" href="contact.html">العنوان</a></div></div>
    </aside>
  </div>

  <section>
    <div class="sh"><h2>علاجات تانية</h2><a class="link" href="services.html">كل الخدمات</a></div>
    <div class="rel">{rel}</div>
  </section>
</div>

<section class="band"><div class="wrap band-in">
  <div><h2>محتاج تعرف التكلفة بالظبط؟</h2>
    <p>الكشف <span class="num">150</span> جنيه، وبيتخصم من العلاج. ابعت لنا على واتساب وإحنا نحدد معاك.</p></div>
  <div class="acts"><span class="btn lg demo-off" aria-disabled="true" title="رقم تجريبي للعرض، مش شغال"><svg class="wa-i" viewBox="0 0 16 16"><use href="#i-wa"/></svg>واتساب · <span class="num">{CFG['tel']}</span> {DEMO_TAG}</span></div>
</div></section>
"""


# ------------------------------------------------------------------ booking
def booking():
    return f"""
<div class="wrap">
  <div class="ph">
    <div class="eyebrow">الحجز</div>
    <h1>احجز ميعاد في دقيقة.</h1>
    <p class="lede">اختار الخدمة والوقت، وسيب رقمك. الميعاد بيتأكد بعربون صغير أونلاين، وشروط الاسترجاع بتظهر قبل الدفع.</p>
  </div>

  <div class="bk">
    <div>
      <div class="step-h"><span class="k num">01</span><h2>الخدمة</h2><span class="sample">أسعار عينة</span></div>
      <div class="opts" id="svcList">
        <button class="opt on" type="button" aria-pressed="true" data-slug="consultation" data-dur="30">
          <span class="l"><span class="rd"></span><span class="t">كشف أول مرة<span class="d">30 دقيقة · أشعة لو محتاجة</span></span></span>
          <span class="p"><span class="num">150</span> <i class="u">ج.م</i></span></button>
        <button class="opt" type="button" aria-pressed="false" data-slug="composite-filling" data-dur="45">
          <span class="l"><span class="rd"></span><span class="t">حشو كومبوزيت<span class="d">45 دقيقة · جلسة واحدة</span></span></span>
          <span class="p"><span class="num">700</span> <i class="u">ج.م</i></span></button>
        <button class="opt" type="button" aria-pressed="false" data-slug="root-canal" data-dur="60">
          <span class="l"><span class="rd"></span><span class="t">علاج عصب<span class="d">60 دقيقة · الجلسة الأولى</span></span></span>
          <span class="p"><span class="num">900</span> <i class="u">ج.م</i></span></button>
        <button class="opt" type="button" aria-pressed="false" data-slug="cleaning" data-dur="40">
          <span class="l"><span class="rd"></span><span class="t">تنظيف جير<span class="d">40 دقيقة</span></span></span>
          <span class="p"><span class="num">600</span> <i class="u">ج.م</i></span></button>
      </div>

      <div class="step-h"><span class="k num">02</span><h2>الميعاد</h2><span class="sample" id="slotBadge"></span></div>
      <div class="days strip" id="dayStrip" aria-busy="true" aria-label="أيام الأسبوع"></div>
      <div class="bk-date" id="dayHead"></div>
      <div id="slotArea" aria-busy="true" aria-live="polite"></div>

      <div class="step-h"><span class="k num">03</span><h2>بياناتك</h2></div>
      <div class="fields">
        <label class="fld"><span>الاسم</span><input id="fName" type="text" placeholder="اسمك زي ما تحب نناديك" autocomplete="name"></label>
        <label class="fld"><span>الموبايل</span><input id="fTel" type="tel" placeholder="01X XXXX XXXX" dir="ltr" style="text-align:start" autocomplete="tel"></label>
        <label class="fld wide"><span>حاجة تحب تقولها قبل ما تيجي؟ (اختياري)</span>
          <textarea id="fNote" placeholder="مثلاً: السن بياكلني بليل، أو جاي بس عشان أشعة"></textarea></label>
      </div>
      <p class="fine">بنستخدم الرقم للتأكيد والتذكير بس. مفيش رسايل دعاية.</p>

      <div class="bstate err" id="formErr" role="alert" hidden></div>
      <button class="btn wide" id="submitBk" type="button" disabled>تأكيد الميعاد</button>
      <span class="btn wide demo-off" id="sendWa" aria-disabled="true" title="رقم تجريبي للعرض، مش شغال" hidden>
        <svg class="wa-i" viewBox="0 0 16 16"><use href="#i-wa"/></svg>ابعت الحجز على واتساب {DEMO_TAG}</span>
    </div>

    <aside class="sum">
      <div class="k">ملخص الحجز</div>
      <div class="big" id="sumSvc">كشف أول مرة</div>
      <div class="rows">
        <div class="row"><span class="l">اليوم</span><span class="v" id="sumDay">—</span></div>
        <div class="row"><span class="l">الساعة</span><span class="v num" id="sumTime">—</span></div>
        <div class="row"><span class="l">المدة</span><span class="v" id="sumDur">30 دقيقة</span></div>
        <div class="row" id="rowDep"><span class="l">العربون</span><span class="v"><span class="num" id="sumDep">—</span> ج.م</span></div>
      </div>
      <div class="total"><span class="l">السعر التقديري</span><span class="v"><span class="num" id="sumPrice">150</span> ج.م</span></div>
      <p class="note" id="depositNote">العربون بيتدفع أونلاين عشان الميعاد يتأكد، وشروط الاسترجاع بتظهر قبل الدفع. باقي الحساب في العيادة، والسعر النهائي بعد الكشف.</p>
    </aside>
  </div>
</div>
"""


BOOKING_JS = ('<script src="assets/api.js"></script>\n'
              '<script src="assets/booking.js"></script>')


# The nearest free appointment is a fact about the clinic's calendar, not about the day
# the site was built: a baked date is wrong the morning after the build, and a past date
# is worse than no date. The line ships as a neutral label and is filled from the API.
HOME_JS = """<script>
(function () {
  var el = document.querySelector('[data-nearest-slot]');
  if (!el || !window.fetch) return;
  var WD = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  var MO = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function today() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function get(u) {
    return fetch(u, { headers: { Accept: 'application/json' } }).then(function (r) {
      if (!r.ok) throw new Error('http');
      return r.json();
    });
  }
  get('/api/catalog').then(function (c) {
    var svc = (c.services || [])[0];
    if (!svc) throw new Error('no service');
    return get('/api/availability/days?service=' + encodeURIComponent(svc.slug) + '&days=7');
  }).then(function (j) {
    var day = ((j && j.days) || []).filter(function (x) {
      return x.isOpen && x.availableCount > 0 && x.date >= today();
    })[0];
    if (!day) throw new Error('no day');
    return get('/api/availability?service=' + encodeURIComponent(j.service.slug) + '&date=' + day.date)
      .then(function (a) {
        var slot = ((a && a.slots) || []).filter(function (x) { return x.state === 'available'; })[0];
        if (!slot) throw new Error('no slot');
        var p = day.date.split('-');
        var dt = new Date(+p[0], +p[1] - 1, +p[2]);
        el.innerHTML = WD[dt.getDay()] + ' <span class="num">' + dt.getDate() + '</span> ' +
          MO[dt.getMonth()] + ' · <span class="num">' + slot.start + '</span>';
      });
  }).catch(function () { /* the label it shipped with is the fallback */ });
})();
</script>"""


# ------------------------------------------------------------------ contact
def contact():
    brs = clinic_block()
    return f"""
<div class="wrap">
  <div class="ph">
    <div class="eyebrow">اتصل بنا</div>
    <h1>عيادة سنان في المنصورة،<br>وبتفتح الجمعة.</h1>
    <p class="lede">العنوان لوحده مش كفاية، فبنقولك فوق إيه وجنب إيه. ولو مش عارف تيجي إزاي،
    كلّمنا وإحنا نمشي معاك.</p>
    <div class="meta">
      <span class="btn demo-off" aria-disabled="true" title="رقم تجريبي للعرض، مش شغال"><svg class="wa-i" viewBox="0 0 16 16"><use href="#i-wa"/></svg>واتساب · <span class="num">{CFG['tel']}</span> {DEMO_TAG}</span>
      <span class="btn ghost demo-off" aria-disabled="true" title="رقم تجريبي للعرض، مش شغال">كلّمنا {DEMO_TAG}</span>
    </div>
  </div>

  {brs}

  <div class="cgrid">
    <div>
      <div class="cblock"><div class="k">المواعيد</div>
        <table class="hours">
          <tr><td>السبت – الخميس</td><td><span class="num">10:00</span> ص – <span class="num">9:00</span> م</td></tr>
          <tr><td>الجمعة</td><td><span class="num">4:00</span> م – <span class="num">9:00</span> م</td></tr>
          <tr><td>رمضان</td><td><span class="num">10:00</span> ص – <span class="num">4:00</span> م، وبعد التراويح لحد <span class="num">11:00</span></td></tr>
        </table>
        <div class="s" style="margin-top:10px">آخر ميعاد بنستقبله <span class="num">8:30</span> بالليل.</div>
      </div>
      <div class="cblock"><div class="k">إزاي توصل</div>
        <div class="s" style="margin-top:8px">
          من ميدان الشناوي خد شارع الجمهورية، الصيدلية على إيدك اليمين بعد
          <span class="num">150</span> متر. الدور التاني، فيه أسانسير.<br>
          الركن: قدام العيادة فيه ركن على الجنب بعد <span class="num">6</span> بالليل.
        </div>
      </div>
      <div class="cblock"><div class="k">التأمين والتقسيط</div>
        <div class="s" style="margin-top:8px">مفيش تعاقد مباشر مع شركات التأمين. بنطلع فاتورة مختومة
        وتقرير طبي تقدمه للشركة وهي اللي بترجع لك الفلوس.<br>
        التقسيط على كروت الائتمان من البنوك المصرية، لحد <span class="num">6</span> شهور على العلاج
        اللي فوق <span class="num">3,000</span> جنيه. بنأكد لك البنك والشروط في الاستقبال.</div>
      </div>
    </div>
    <div>
      <div class="map"><div class="pin"></div><div class="tag">سنان · شارع الجمهورية</div>
        <div class="cap">خريطة توضيحية</div></div>
      <div class="cblock" style="margin-top:30px"><div class="k">للمرضى من بره المنصورة</div>
        <div class="s" style="margin-top:8px">لو جاي من محافظة تانية أو من بره مصر، ابعت لنا على واتساب
        قبلها وقولنا المدة اللي هتقعدها، وإحنا نظبط الخطة على زيارتك في أقل عدد جلسات.</div>
      </div>
    </div>
  </div>
</div>
"""


# ------------------------------------------------------------------ build
def main():
    if os.path.isdir(OUT):
        shutil.rmtree(OUT)
    os.makedirs(os.path.join(OUT, 'assets'))
    shutil.copy(os.path.join(ROOT, 'site3.css'), os.path.join(OUT, 'assets', 'site3.css'))
    for js in ('api.js', 'booking.js'):
        shutil.copy(os.path.join(ROOT, js), os.path.join(OUT, 'assets', js))
    # The Cairo face is part of the site's own assets (site/fonts3.css, base64 woff2), so a
    # fresh clone can rebuild the site without anything from anyone's home directory.
    font_src = os.path.join(ROOT, 'fonts3.css')
    if not os.path.exists(font_src):
        font_src = os.path.expanduser('~/dl/fonts/cairo.css')
    if not os.path.exists(font_src):
        raise SystemExit('site/fonts3.css is missing: the site cannot be rebuilt without its font')
    shutil.copy(font_src, os.path.join(OUT, 'assets', 'fonts3.css'))
    img_src = os.path.join(ROOT, 'img')
    if os.path.isdir(img_src):
        shutil.copytree(img_src, os.path.join(OUT, 'assets', 'img'))
    for extra in ('README.md', os.path.join('docs', 'assets-licenses', 'index.md')):
        src = os.path.join(ROOT, extra)
        if os.path.exists(src):
            dst = os.path.join(OUT, extra)
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            shutil.copy(src, dst)

    page('index.html', 'سنان — طب وتجميل الأسنان في المنصورة', home(), 'index.html',
         extra_body=HOME_JS)
    page('services.html', 'الخدمات والأسعار', services_hub(), 'services.html')
    page('booking.html', 'احجز ميعاد', booking(), 'booking.html',
         extra_body=BOOKING_JS)
    page('contact.html', 'اتصل بنا', contact(), 'contact.html')
    for t in TREATMENTS:
        page(t['slug'] + '.html', t['name'], treatment(t), 'services.html')

    import pages2
    pages2.build(page, FAQS, DOCTORS, CLINIC, CFG, DEMO_TAG, plist)
    print('built', len(os.listdir(OUT)), 'files')


if __name__ == '__main__':
    main()

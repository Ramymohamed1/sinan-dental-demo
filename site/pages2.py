# -*- coding: utf-8 -*-
from data import DOC_IMG
"""The four pages the brief unblocked: doctors, about, reviews, faq."""


def doctors(page, FAQS, DOCTORS, CLINIC, CFG, DEMO_TAG, plist):
    cards = "".join(f"""<div class="doc">
      <div class="ph-img"><img src="assets/img/{DOC_IMG.get(d[0], '')}" alt="طبيب أسنان — صورة توضيحية"></div>
      <div class="nm">{d[0]}</div>
      <div class="sp">{d[1]}</div>
      <div class="ex">{d[2]}</div>
      <span class="lnk demo-off" aria-disabled="true" title="رقم تجريبي للعرض، مش شغال">احجز مع {d[0]} {DEMO_TAG}</span>
    </div>""" for d in DOCTORS)
    body = f"""
<div class="wrap">
  <div class="ph">
    <div class="eyebrow">الأطباء</div>
    <h1>تسعة أطباء،<br>وكل واحد له تخصص.</h1>
    <p class="lede">في السوق ده المريض بيختار دكتور مش براند. فكل دكتور هنا مكتوب تخصصه وسنينه،
    ومين اللي بيتابع الحالة من أولها لآخرها.</p>
  </div>
  <div class="docs">{cards}</div>
  <p class="imgnote">الصور نماذج توضيحية.</p>
  <section>
    <div class="sh"><h2>مين اللي هيتابعك؟</h2>
      <p class="sub">الحالة اللي بتاخد أكتر من جلسة بيفضل عليها نفس الدكتور، إلا لو إنت طلبت غير كده.</p></div>
    <div class="steps">
      <div class="st"><div class="k">التقويم</div><h3>د. هالة شعبان</h3>
        <p>بتتابع كل مريض تقويم من أول استشارة لحد المثبت.</p></div>
      <div class="st"><div class="k">الزراعة</div><h3>د. طارق فتحي</h3>
        <p>هو اللي بيعمل التخطيط والجراحة والمتابعة بعد الزرعة.</p></div>
      <div class="st"><div class="k">مش عارف مين؟</div><h3>ابعت لنا</h3>
        <p>قولنا الشكوى على واتساب وإحنا نرشح لك الدكتور المناسب قبل الحجز.</p></div>
    </div>
  </section>
</div>

<section class="band"><div class="wrap band-in">
  <div><h2>عايز تحجز مع دكتور معين؟</h2><p>اكتب اسمه في رسالة الواتساب وإحنا نظبط الميعاد على جدوله.</p></div>
  <div class="acts"><span class="btn lg demo-off" aria-disabled="true" title="رقم تجريبي للعرض، مش شغال">واتساب · <span class="num">{CFG['tel']}</span> {DEMO_TAG}</span></div>
</div></section>
"""
    page('doctors.html', 'الأطباء', body, 'doctors.html')


def about(page, FAQS, DOCTORS, CLINIC, CFG, DEMO_TAG, plist):
    body = f"""
<div class="wrap">
  <div class="ph">
    <div class="eyebrow">عن العيادة</div>
    <h1>بدأنا سنة {CFG['since']}<br>بكرسي واحد.</h1>
    <p class="lede">دلوقتي بقينا تسعة أطباء في مكان واحد، بس الطريقة ما اتغيرتش: الكشف الأول،
    بعدها خطة مكتوبة، بعدها شغل.</p>
  </div>

  <div class="cgrid">
    <div>
      <div class="cblock" style="margin-top:0"><div class="k">البداية</div>
        <div class="s">العيادة فتحت سنة {CFG['since']} في شارع الجمهورية بكرسي واحد وطبيب واحد.
        أول سنتين كان أغلب الشغل حشو وخلع. الزراعة والتقويم جو بعدها لما انضم دكاترة متخصصين.</div>
      </div>
      <div class="cblock"><div class="k">الطريقة</div>
        <div class="s">مفيش علاج بيبدأ في نفس جلسة الكشف إلا لو الحالة بسيطة وإنت موافق.
        الخطة بتتكتب، والسعر بيتحدد قبل الشغل، ولو اتغير حاجة في النص بنقولك قبلها.</div>
      </div>
      <div class="cblock"><div class="k">التعقيم</div>
        <div class="s">أدوات كل مريض بتتعقم في أوتوكلاف منفصل، والأكياس بتتفتح قدامك.
        الحاجة اللي بتستخدم مرة واحدة بتترمي، مش بتتعاد.</div>
      </div>
      <div class="cblock"><div class="k">الأرقام</div>
        <div class="s">سنان في المنصورة من {CFG['since']} · <span class="num">9</span> أطباء ·
        أسعار منشورة · أرقام عينة للعرض.</div>
      </div>
    </div>
    <div>
      <div class="cblock" style="margin-top:0"><div class="k">بنقول الحقيقة حتى لو مش في صالحنا</div>
        <div class="s">الكشف مش بيترجع فلوسه، وبيتخصم من العلاج بس لو عملته في نفس الزيارة.
        مفيش تعاقد مع شركات التأمين. مفيش عروض ولا خصومات، والسعر واحد لكل حد.
        وفيه أوقات استقبال بتستنى فيها من <span class="num">30</span> لـ <span class="num">60</span> دقيقة،
        وبنقولك من دلوقتي.</div>
      </div>
      <div class="cblock"><div class="k">مين بيشتغل هنا</div>
        <div class="s">تسعة أطباء بتخصصات: زراعة، تقويم، عصب، تجميل، لثة، جراحة، تركيبات، أطفال، وأشعة.
        <a class="link" href="doctors.html">شوفهم كلهم</a></div>
      </div>
      <div class="cblock"><div class="k">المكان والمواعيد</div>
        <div class="s">في شارع الجمهورية، الدور التاني، وفيه الأشعة والمعمل. بيفتح من
        <span class="num">10</span> الصبح لـ <span class="num">9</span> بالليل، والجمعة من
        <span class="num">4</span> العصر.
        <a class="link" href="contact.html">العنوان والعلامات</a></div>
      </div>
    </div>
  </div>
</div>

<section class="band"><div class="wrap band-in">
  <div><h2>تحب تشوف العيادة الأول؟</h2><p>تعالى كشف من غير أي شغل، ولو مش مقتنع مش لازم تكمل.</p></div>
  <div class="acts"><span class="btn lg demo-off" aria-disabled="true" title="رقم تجريبي للعرض، مش شغال">واتساب · <span class="num">{CFG['tel']}</span> {DEMO_TAG}</span></div>
</div></section>
"""
    page('about.html', 'عن العيادة', body, 'about.html')


REVIEWS = [
    ("محمد ع.", "تقويم شفاف", "كنت بخاف من دكتور الأسنان من وأنا صغير. قعدوا يشرحوا لي كل خطوة قبل ما يعملوها، وده اللي خلاني أكمل 14 شهر."),
    ("سارة إ.", "حشو وعلاج عصب", "السعر اللي قالوه في الأول هو اللي دفعته. مفيش حاجة زادت في النص، وده مش بيحصل كتير."),
    ("أحمد ر.", "زراعة سن", "الزرعة كانت في شهر مارس، والمتابعة كل شهر لحد ما التاج اتثبت. د. طارق بنفسه بيرد على الواتساب."),
    ("نهى م.", "أسنان أطفال", "ابني عيّط أول زيارة. المرة التانية دخل لوحده. مش عارفة عملوا ده إزاي."),
    ("كريم س.", "تنظيف جير", "حجزت على واتساب الساعة 11 بالليل وردوا عليّ الصبح وحددوا نفس اليوم. مفيش كلام كتير."),
    ("هدى ف.", "فينير", "وروني الشكل على صورتي قبل ما يبردوا أي سن. غيّرت المقاس مرتين قبل التنفيذ."),
]


# قبل وبعد: كل حالة مربوطة بتاريخ وبدكتور. الصور مواضع جاهزة لصور العيادة.
CASES = [
    ("فينير · 6 أسنان أمامية", "د. نهى درويش", "مارس 2026",
     "السنين كانوا قصيرين وبينهم فراغ. عملنا 6 فينير على مرحلتين، والفراغ اللي في النص اتقفل من غير برد زيادة."),
    ("زراعة · سن واحد", "د. طارق فتحي", "يناير 2026",
     "السن كان مخلوع من 4 سنين والعضم ناقص. تطعيم عضم الأول، وبعد 4 شهور الزرعة والتاج."),
    ("تقويم شفاف · 14 شهر", "د. هالة شعبان", "نوفمبر 2025",
     "تزاحم في الفك السفلي. 22 ألينر على 14 شهر، والمثبت بالليل لحد دلوقتي."),
    ("تبييض · جلستين", "د. نهى درويش", "أكتوبر 2026",
     "تبييض بعد تنظيف الجير، والفرق اللي ظهر كان درجتين على مقياس اللون."),
]


def reviews(page, FAQS, DOCTORS, CLINIC, CFG, DEMO_TAG, plist):
    cases = "".join(f"""<div class="case">
      <div class="pair">
        <div class="bf"><span class="lb">قبل</span><span class="hint">صورة عينة</span></div>
        <div class="bf"><span class="lb">بعد</span><span class="hint">صورة عينة</span></div>
      </div>
      <div class="meta">
        <div class="k">{t}</div>
        <p>{d}</p>
        <div class="who">{doc} · <span class="num">{dt}</span></div>
      </div>
    </div>""" for t, doc, dt, d in CASES)
    cards = "".join(f"""<blockquote class="rv">
      <p>«{q}»</p>
      <cite>{n} · {t}</cite>
    </blockquote>""" for n, t, q in REVIEWS)
    body = f"""
<div class="wrap">
  <div class="ph">
    <div class="eyebrow">آراء المرضى</div>
    <h1>شكل صفحة الآراء.</h1>
    <p class="lede">آراء عينة مكتوبة للعرض، مش آراء مرضى حقيقيين. الأسماء مختصرة، والصور مواضع جاهزة.</p>
    <div class="meta">
      <span class="fine"><span class="num">{CFG['rating']}</span> من <span class="num">5</span> · <span class="num">{CFG['reviews']}</span> تقييم</span>
      <span class="sample">أرقام عينة للعرض</span>
    </div>
  </div>
  <div class="rvs">{cards}</div>
  <section>
    <div class="sh"><h2>قبل وبعد</h2>
      <p class="sub">كل حالة مكتوب جنبها العلاج وتاريخ الجلسة والدكتور اللي عملها. مش بننشر صورة
      غير بموافقة مكتوبة من صاحبها.</p></div>
    <div class="cases">{cases}</div>
    <p class="fine" style="margin-top:16px">الصور هنا مواضع جاهزة لصور العيادة — بتتحط بنفس الترتيب:
    قبل، بعد، العلاج، التاريخ، الدكتور.</p>
  </section>
  <section>
    <div class="sh"><h2>بنطلب من كل مريض حاجة واحدة</h2>
      <p class="sub">لو حاجة مش عاجبتك، قولها لنا في العيادة قبل ما تمشي. إحنا بنصلحها في نفس اليوم.</p></div>
    <div class="steps">
      <div class="st"><div class="k">بعد الجلسة</div><h3>بنبعت رسالة</h3>
        <p>سؤال واحد: عاملة إيه؟ لو فيه وجع أو حاجة مش طبيعية، بنشوفك من غير فلوس.</p></div>
      <div class="st"><div class="k">التقييم</div><h3>بنقراه ونرد</h3>
        <p>كل رأي بنرد عليه، الحلو والوحش.</p></div>
      <div class="st"><div class="k">الشكوى</div><h3>بتروح لصاحب العيادة</h3>
        <p>مش بتقف عند الاستقبال. د. طارق بيراجع الشكاوى كل أسبوع.</p></div>
    </div>
  </section>
</div>
"""
    page('reviews.html', 'آراء المرضى', body, 'reviews.html')


def faq(page, FAQS, DOCTORS, CLINIC, CFG, DEMO_TAG, plist):
    items = "".join(f"""<div class="qa"><h3>{q}</h3><p>{a}</p></div>""" for q, a in FAQS)
    body = f"""
<div class="wrap">
  <div class="ph">
    <div class="eyebrow">أسئلة شائعة</div>
    <h1>الأسئلة اللي بتتسأل كل يوم.</h1>
    <p class="lede">الفلوس، والوجع، والوقت، واختيار الدكتور. لو سؤالك مش هنا، ابعتلنا على واتساب
    وإحنا نرد عليه ونضيفه.</p>
  </div>
  <div class="faqs">{items}</div>
  <section>
    <div class="sh"><h2>لسه محتاج تسأل؟</h2>
      <p class="sub">الواتساب أسرع من التليفون، وبنرد من 10 الصبح لـ 9 بالليل.</p></div>
    <div class="meta" style="margin-top:6px">
      <span class="btn demo-off" aria-disabled="true" title="رقم تجريبي للعرض، مش شغال">واتساب · <span class="num">{CFG['tel']}</span> {DEMO_TAG}</span>
      <span class="btn ghost demo-off" aria-disabled="true" title="رقم تجريبي للعرض، مش شغال">كلّمنا {DEMO_TAG}</span>
    </div>
  </section>
</div>
"""
    page('faq.html', 'أسئلة شائعة', body, 'faq.html')


def build(page, FAQS, DOCTORS, CLINIC, CFG, DEMO_TAG, plist):
    doctors(page, FAQS, DOCTORS, CLINIC, CFG, DEMO_TAG, plist)
    about(page, FAQS, DOCTORS, CLINIC, CFG, DEMO_TAG, plist)
    reviews(page, FAQS, DOCTORS, CLINIC, CFG, DEMO_TAG, plist)
    faq(page, FAQS, DOCTORS, CLINIC, CFG, DEMO_TAG, plist)

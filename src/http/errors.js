'use strict';
/**
 * One error envelope for the whole API:
 *   { code, messageAr, retryable, fields?, alternatives? }
 * The Arabic copy lives here, next to the code, so the front end can render any
 * failure without inventing text.
 */
const DEFINITIONS = {
  BAD_JSON: { status: 400, retryable: false, messageAr: 'الطلب مش JSON صحيح. راجع البيانات وابعت تاني.' },
  PAYLOAD_TOO_LARGE: { status: 413, retryable: false, messageAr: 'الطلب أكبر من المسموح. قلل البيانات وابعت تاني.' },
  UNAVAILABLE: { status: 503, retryable: true, messageAr: 'الخدمة مش قادرة تكتب دلوقتي. جرّب بعد شوية.' },
  VALIDATION: { status: 422, retryable: false, messageAr: 'فيه بيانات ناقصة أو مش مظبوطة. راجع الحقول المعلّمة.' },
  SLOT_TAKEN: { status: 409, retryable: false, messageAr: 'الميعاد ده اتحجز قبل ما نأكده. اختار ميعاد تاني من المواعيد المتاحة.' },
  HOLD_EXPIRED: { status: 410, retryable: false, messageAr: 'مدة حجز الميعاد خلصت. اختار ميعاد جديد وكمّل الحجز.' },
  NO_AVAILABILITY: { status: 409, retryable: false, messageAr: 'مفيش مواعيد متاحة في اليوم ده. جرّب يوم تاني.' },
  PAYMENT_FAILED: { status: 402, retryable: true, messageAr: 'الدفع ما تمش، ومفيش فلوس اتخصمت. جرّب تاني أو اختار طريقة دفع تانية.' },
  PAYMENT_PENDING: { status: 409, retryable: false, messageAr: 'الدفع لسه بيتأكد. استنى شوية وما تعملش محاولة تانية.' },
  PROVIDER_UNAVAILABLE: { status: 503, retryable: true, messageAr: 'خدمة الدفع مش متاحة دلوقتي. جرّب بعد شوية أو كلم العيادة.' },
  RATE_LIMITED: { status: 429, retryable: true, messageAr: 'محاولات كتير في وقت قصير. استنى دقيقة وجرّب تاني.' },
  UNAUTHORIZED: { status: 401, retryable: false, messageAr: 'لازم تسجّل الدخول الأول.' },
  FORBIDDEN: { status: 403, retryable: false, messageAr: 'مش مسموح لك بالإجراء ده.' },
  NOT_FOUND: { status: 404, retryable: false, messageAr: 'الحجز أو الصفحة مش موجودة. راجع الكود اللي معاك.' },
  CONFLICT: { status: 409, retryable: false, messageAr: 'الحجز اتغير من حد تاني. حدّث الصفحة وجرّب تاني.' },
  INTERNAL: { status: 500, retryable: true, messageAr: 'حصل خطأ عندنا. جرّب تاني، ولو المشكلة فضلت كلم العيادة.' },
};

class AppError extends Error {
  constructor(code, { messageAr, status, retryable, fields, alternatives, details } = {}) {
    const def = DEFINITIONS[code] || DEFINITIONS.INTERNAL;
    super(messageAr || def.messageAr);
    this.name = 'AppError';
    this.code = DEFINITIONS[code] ? code : 'INTERNAL';
    this.status = status || def.status;
    this.retryable = retryable ?? def.retryable;
    this.fields = fields;
    this.alternatives = alternatives;
    this.details = details;
  }

  toBody() {
    const body = { code: this.code, messageAr: this.message, retryable: this.retryable };
    if (this.fields) body.fields = this.fields;
    if (this.alternatives) body.alternatives = this.alternatives;
    return body;
  }
}

const validation = (fields, messageAr) => new AppError('VALIDATION', { fields, messageAr });
const notFound = (messageAr) => new AppError('NOT_FOUND', { messageAr });
const unauthorized = (messageAr) => new AppError('UNAUTHORIZED', { messageAr });
const forbidden = (messageAr) => new AppError('FORBIDDEN', { messageAr });

module.exports = { AppError, DEFINITIONS, validation, notFound, unauthorized, forbidden };

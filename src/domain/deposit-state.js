'use strict';
/**
 * The deposit states the patient sees, each with an icon name, a label and one
 * sentence - never colour alone. The front end maps `icon` to its own icon set.
 */
const STATES = {
  pending: {
    icon: 'clock',
    labelAr: 'مستني الدفع',
    sentenceAr: 'الميعاد محجوز لك، والحجز بيتأكد أول ما الإيداع يوصل.',
  },
  processing: {
    icon: 'spinner',
    labelAr: 'الدفع بيتأكد',
    sentenceAr: 'متعملش محاولة تانية لحد ما الحالة تتغير، عشان ما يتخصمش منك مرتين.',
  },
  failed: {
    icon: 'alert',
    labelAr: 'الدفع ما تمش',
    sentenceAr: 'مفيش فلوس اتخصمت. جرّب تاني، أو اختار طريقة دفع تانية، أو كلم العيادة.',
  },
  confirmed: {
    icon: 'check',
    labelAr: 'متأكد',
    sentenceAr: 'الإيداع وصل والحجز نهائي. بنستناك في الميعاد.',
  },
  expired: {
    icon: 'lock',
    labelAr: 'الحجز اتلغى تلقائيًا',
    sentenceAr: 'مدة الإيداع خلصت والميعاد رجع متاح. بياناتك محفوظة، اختار ميعاد تاني.',
  },
  paid_after_expiry: {
    icon: 'refund',
    labelAr: 'دفعت بعد ما الميعاد خلص',
    sentenceAr: 'الميعاد كان اتحرر. لو لسه متاح بنأكده لك، ولو اتحجز بنرد الإيداع كامل ونقولك.',
  },
  cancelled: {
    icon: 'x',
    labelAr: 'ملغي',
    sentenceAr: 'الحجز ملغي، ومفيش مبلغ محتجز.',
  },
  forfeited: {
    icon: 'alert',
    labelAr: 'الإيداع محتجز',
    sentenceAr: 'الإلغاء كان في آخر 24 ساعة أو عدم حضور، فالإيداع بيتحسب.',
  },
  refunded: {
    icon: 'refund',
    labelAr: 'الإيداع اترد',
    sentenceAr: 'الإيداع اترد بالكامل على نفس طريقة الدفع.',
  },
};

function depositState({ bookingStatus, payment, refunds = [] }) {
  const refunded = refunds.reduce((sum, r) => sum + r.amount_piasters, 0);
  const paid = payment && ['PAID', 'REFUND_PENDING', 'REFUNDED'].includes(payment.status);

  if (refunded > 0 && payment && payment.status === 'REFUNDED') return 'refunded';
  if (bookingStatus === 'CANCELLED') return paid && refunded === 0 ? 'forfeited' : 'cancelled';
  if (bookingStatus === 'EXPIRED') return paid ? 'paid_after_expiry' : 'expired';
  if (payment && payment.status === 'PROCESSING') return 'processing';
  if (payment && payment.status === 'FAILED') return 'failed';
  if (paid) return 'confirmed';
  return 'pending';
}

function depositView(input) {
  const state = depositState(input);
  return { state, ...STATES[state] };
}

module.exports = { STATES, depositState, depositView };

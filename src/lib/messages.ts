import { currentLang } from './format';
import { SUPPORT_NUMBER } from './whatsapp';

/**
 * The database raises short codes like ROUTE_TOO_LONG or SHOP_CLOSED_فرن.
 * This turns them into something a person can read on a phone screen, in the
 * language the app is set to.
 */
const EN: Record<string, string> = {

  ALREADY_IN_FLEET: 'This courier is already in the fleet.',
  ALREADY_RETURNED: 'This was already returned.',
  ALREADY_SENT: 'That was already sent.',
  BAD_CODE: 'That code is not right.',
  BAD_DATE: 'Pick a valid date.',
  BAD_DIRECTION: 'That direction is not valid.',
  BAD_KIND: 'That type is not valid.',
  BAD_MINUTES: 'The minutes are not valid.',
  BAD_PAYMENT_CHOICE: 'Pick cash or card.',
  BAD_PRICE: 'The price is not valid.',
  BAD_RATE: 'The rate is not valid.',
  BAD_AUTHOR: 'That account cannot write here.',
  BAD_CASH_LIMIT: 'The cash limit is not valid.',
  BAD_CLIENT_TOKEN: 'Something repeated. Try again.',
  BAD_HANDLER: 'That is not set up yet.',
  BAD_MAX_USES: 'The number of uses is not valid.',
  BAD_MEDIA_TYPE: 'That file type is not supported.',
  BAD_PERCENT: 'The percentage is not valid.',
  BAD_PERIOD: 'The period is not valid.',
  BAD_PROOF_PATH: 'The photo did not upload. Try again.',
  CANNOT_ADD_SELF: 'You cannot add yourself.',
  CANNOT_TAKE_YOUR_OWN_ORDER: 'You cannot take your own order.',
  SHOP_HEALTH_CERTIFICATE_MISSING: 'This kitchen is not taking new orders right now. Try another one.',
  CAPACITY_EXCEEDED: 'You are carrying as much as you can. Finish one first.',
  CASH_LIMIT_REACHED: 'You are holding too much cash. Hand some over before taking more.',
  CONVERSATION_NOT_FOUND: 'That conversation is gone.',
  COURIER_SENDS_TEXT_ONLY: 'The courier can only send text here.',
  CUSTOMER_NOT_FOUND: 'The customer account was not found.',
  DELIVERY_FEE_NOT_RECORDED: 'Record the delivery fee before you close the order.',
  DESCRIPTION_TOO_LONG: 'The description is too long.',
  DOCUMENTS_STILL_THERE: 'There are documents that still need review.',
  DOCUMENT_NOT_FOUND: 'That document is gone.',
  EMPTY_CART: 'The cart is empty.',
  MATCH_NOT_CONFIRMED: 'The match was not confirmed yet.',
  MESSAGE_NOT_FOUND: 'That message is gone.',
  NOT_A_PARCEL: 'This order is not a parcel.',
  NOT_FOUND: 'That was not found.',
  NOT_IN_FLEET: 'This courier is not in the fleet.',
  NOT_OPS: 'This is for the operations team only.',
  NO_AD: 'That ad is gone.',
  NO_APPLICATION: 'There is no application yet.',
  NO_FLEET: 'There is no fleet yet.',
  NO_MEDIA: 'Nothing was attached.',
  NO_PROFILE: 'The account profile is not ready yet.',
  NO_RECOVERY_CODE: 'There is no recovery code for this account.',
  NO_SESSION: 'Your session ended. Sign in again.',
  NO_SHOP: 'There is no shop on this account yet.',
  NO_SLOT: 'That time is not available.',
  NO_SUCH_ACCOUNT: 'That account does not exist.',
  NUMBER_CONFIRMED_IS_NOT_YOURS_TO_SET: 'That is not yours to change.',
  OPS_ONLY: 'This is for the operations team only.',
  ORDER_ALREADY_TAKEN: 'Another courier took this order first.',
  ORDER_NOT_WAITING: 'This order is not waiting for a courier any more.',
  PASSWORD_TOO_SHORT: 'The password is too short.',
  PHONE_NOT_REGISTERED: 'This number has no account.',
  PHOTO_REQUIRED: 'Take a photo of the parcel first.',
  PICKUP_ADDRESS_REQUIRED: 'Write the pickup address first.',
  PICKUP_LABEL_REQUIRED: 'Write a name for the pickup first.',
  PICKUP_LOCATION_REQUIRED: 'Set the pickup location first.',
  RATE_OUT_OF_RANGE: 'That number is out of range.',
  RECOVERY_CODE_FORMAT: 'The recovery code is not the right shape.',
  RECOVERY_CODE_REQUIRED: 'Write the recovery code first.',
  RESET_ALREADY_REQUESTED: 'A reset was already requested. Wait a bit.',
  SHOP_CLOSED: 'The shop is closed right now.',
  SHOP_SENDS_TEXT_ONLY: 'The shop can only send text here.',
  STOP_NOT_PICKED_UP: 'Pick the shop up before this step.',
  NOT_AUTHENTICATED: 'Sign in first.',
  COURIER_HAS_LIVE_ORDER: 'You still have an order in hand. Deliver it first.',
  SHOP_HAS_LIVE_ORDER: 'An order is still running on the shop, so it cannot close now.',
  ORDER_NOT_AVAILABLE_ANYMORE: 'That order was already taken.',
  NOT_ALLOWED: 'This account cannot do that.',
  NOT_ENOUGH_STOCK: 'There is not enough stock in the shop for that sale.',
  ONLY_CUSTOMERS_CAN_ORDER: 'Only customer accounts can place orders.',
  CANNOT_ORDER_FROM_OWN_SHOP: 'You cannot order from your own shop.',
  CANNOT_ACT_ON_OWN_ORDER: 'This is your own order, so the shop side cannot act on it.',
  ONLY_SHOPS_CAN_OPEN: 'Only shop accounts can open a shop.',
  ALREADY_HAS_SHOP: 'This account already has a shop.',
  ALREADY_MEMBER: 'This person already works in the shop.',
  BAD_ROLE: 'Pick a role for this person.',
  CANNOT_REMOVE_OWNER: 'The shop owner cannot be removed.',
  COURIER_CANNOT_BE_STAFF: 'This person is a courier, so they cannot work in the shop. Shop cash and delivery cash cannot be in the same hand.',
  BAD_PERMISSION: 'One of the permissions is not valid.',
  NOT_OWNER: 'Only the shop owner can do that.',
  OUTSIDE_ZONE: 'That place is outside the delivery zone.',
  ZONE_CLOSED: 'The zone is closed right now.',
  ADDRESS_REQUIRED: 'Add the address first.',
  LOCATION_REQUIRED: 'Set the location first.',
  NAME_REQUIRED: 'Add a name.',
  NO_SHOPS: 'Add a shop to the basket first.',
  DUPLICATE_SHOP: 'The same shop is in the basket twice.',
  SHOP_NOT_FOUND: 'One of the shops no longer exists.',
  SHOP_OUTSIDE_ZONE: 'One of the shops is outside the zone.',
  PRODUCT_NOT_FOUND: 'One of the items no longer exists.',
  PRODUCT_NOT_IN_BASKET: 'An item belongs to a shop that is not in the basket.',
  BAD_ITEM: 'One of the items is not valid.',
  BAD_QUANTITY: 'The quantity has to be between 1 and 99.',
  EMPTY_BASKET: 'Add something to the basket first.',
  SHOP_WITHOUT_ITEMS: 'Every shop in the basket needs at least one item.',
  ROUTE_TOO_LONG: 'The route is longer than the zone allows. Take a shop out.',
  BASKET_TOO_LARGE_FOR_CASH: 'This basket is too big to pay cash for. Use the wallet transfer.',
  BAD_PAYMENT_MODE: 'Pick cash or wallet transfer.',
  REASON_REQUIRED: 'Write a reason first.',
  ALREADY_PICKED_UP: 'The courier already picked this up.',
  ALREADY_PICKED_UP_CANNOT_CANCEL: 'The courier has the order now, so it cannot be cancelled.',
  DELIVERY_FEE_LOCKED:
    `This order is finished and the courier has already been paid for it, so a shop cannot be removed from here. Call us on ${SUPPORT_NUMBER} and we will sort it out.`,
  ORDER_SHOP_NOT_FOUND: 'That part of the order no longer exists.',
  ORDER_NOT_FOUND: 'That order no longer exists.',
  PROFILE_EXISTS: 'This account already has a profile.',
  NOT_A_COURIER: 'This account is not a courier.',
  COURIER_NOT_FOUND: 'The courier profile is not set up yet. Open this screen again.',
  COURIER_NOT_AVAILABLE: 'Go online before taking a basket.',
  BASKET_LIMIT_REACHED: 'You are already carrying two multi-shop baskets.',
  ORDER_NOT_AVAILABLE: 'This basket is no longer available.',
  ORDER_NOT_READY: 'This basket is not ready for a courier yet.',
  NOT_ASSIGNED_COURIER: 'Only the courier on this basket can do that.',
  NOTHING_PICKED_UP_YET: 'Pick up at least one shop first.',
  SHOPS_NOT_ALL_PICKED_UP: 'Pick up every shop before heading to the customer.',
  SHOPS_NOT_ALL_ACCEPTED: 'Not every shop has accepted yet.',
  SHOPS_NOT_ALL_READY: 'Not every shop is ready yet.',
  WRONG_DELIVERY_CODE: 'That code does not match. Ask the customer again.',
  PAYMENT_NOT_CLOSED: 'You have not recorded the shop cash you are carrying yet. Tap "Collected … for this shop" first, then hand the order over.',
  NOTE_REQUIRED: 'Write what happened first.',
  ORDER_STILL_LIVE: 'This order is still on the road. Finish or cancel it first — the cash row cannot be closed before the order.',
  HELP_REASON_REQUIRED: 'Write why this order needs help first.',
  OFFER_EXPIRED: 'That offer expired. Pull the list again.',
  ALREADY_CONFIRMED: 'That was already confirmed.',
  PAYMENT_NOT_CONFIRMED:
    'The transfer is not confirmed yet. Cooking starts after you tap "I received it".',
  SHOP_NOT_ACCEPTED_YET: 'The kitchen has not accepted the order yet. Wait for the acceptance, then transfer.',
  NOT_A_BOOKING: 'This order is not a booking — no time was picked.',
  SLOT_FULL: 'That time is full. Pick another one.',
  SLOT_CLOSED: 'That time is closed.',
  SLOT_IN_THE_PAST: 'That time has passed. Pick a coming one.',
  SLOT_NOT_FOUND: 'That time is no longer there.',
  ORDER_TOO_LATE_TO_BOOK: 'This order is past the point of booking a time.',
  NO_SHOP_ON_ORDER: 'This order has no shop on it any more.',
  NOTHING_TO_CONFIRM: 'No transfer is waiting for confirmation on this order.',
  REFERENCE_REQUIRED: 'Write the transfer reference number first.',
  BAD_REFERENCE: 'That reference number does not look right.',
  NOT_A_TRANSFER_SHOP: 'This shop is paid cash, not by transfer.',
  LABEL_REQUIRED: 'Give the address a name first.',
  ADDRESS_NOT_FOUND: 'That saved address is gone.',
  ALREADY_REJECTED_BY_YOU: 'You passed on this basket already. Pull the list again to see it.',
  COURIER_SUSPENDED: 'Your courier account is on hold. Call the office.',
  COURIER_NOT_APPROVED: 'Your courier account is not approved yet.',
  COURIER_NOT_ASSIGNED: 'You are not the courier on this basket.',
  COURIER_REQUIRED: 'Pick a courier first.',
  DELIVERY_FEE_ALREADY_COLLECTED: 'You already took the delivery fee on this one.',
  CASH_ALREADY_COLLECTED: 'The cash was already collected on this order.',
  OPEN_CASH: 'Settle the open cash before you go offline.',
  LIVE_ORDER: 'This order is still live.',
  SHOP_HAS_LIVE_ORDERS: 'This shop still has live orders.',
  NOT_YOUR_OFFER: 'That offer is not yours.',
  NOT_YOUR_ORDER: 'This order is not yours.',
  NOT_YOUR_MESSAGE: 'You can only remove your own message.',
  OFFER_NOT_FOUND: 'That offer is gone. Pull the list again.',
  NO_ACCEPTED_OFFER: 'Take the basket first.',
  NOT_PENDING: 'That was already answered.',
  SHOP_NAME_REQUIRED: 'Write the shop name first.',
  SHOP_ADDRESS_REQUIRED: 'Write the shop address first.',
  SHOP_LOCATION_REQUIRED: 'Pin the shop location first.',
  ITEM_NAME_REQUIRED: 'Give the item a name first.',
  DESCRIPTION_REQUIRED: 'Write a description first.',
  BAD_ITEM_PRICE: 'That price is not valid.',
  PRODUCT_UNAVAILABLE: 'That item is out of stock.',
  ROLE_NOT_ALLOWED: 'This account cannot do that.',
  ROLE_CHANGE_NOT_ALLOWED: 'The role cannot be changed from here.',
  ALREADY_HAS_A_ROLE: 'This account already has a role.',
  PHONE_INVALID: 'That phone number is not valid.',
  PHONE_TAKEN: 'This number is already registered.',
  BAD_PHONE: 'That phone number is not valid.',
  SIGN_IN_REQUIRED: 'Sign in first.',
  NOT_SIGNED_IN: 'Sign in first.',
  ZONE_NOT_FOUND: 'That area is not set up yet.',
  NO_ADDRESS: 'Add the address first.',
  REQUEST_NOT_FOUND: 'That request is no longer there.',
  REQUEST_NOT_OPEN: 'That request was already answered.',
  BAD_STATE: 'That cannot be done in the current state.',
  BAD_STATUS: 'That status is not valid.',
  BAD_VEHICLE: 'Pick a valid vehicle.',
  MESSAGE_REQUIRED: 'Write a message first.',
};

const AR: Record<string, string> = {

  ALREADY_IN_FLEET: 'المندوب ده في الأسطول خلاص.',
  ALREADY_RETURNED: 'الحاجة دي اترجعت خلاص.',
  ALREADY_SENT: 'ده اتبعت خلاص.',
  BAD_CODE: 'الكود ده مش صح.',
  BAD_DATE: 'اختار تاريخ صح.',
  BAD_DIRECTION: 'الاتجاه ده مش صح.',
  BAD_KIND: 'النوع ده مش صح.',
  BAD_MINUTES: 'عدد الدقايق مش صح.',
  BAD_PAYMENT_CHOICE: 'اختار كاش أو كارت.',
  BAD_PRICE: 'السعر ده مش صح.',
  BAD_RATE: 'النسبة دي مش صح.',
  BAD_AUTHOR: 'الحساب ده مش مسموح له يكتب هنا.',
  BAD_CASH_LIMIT: 'حد الكاش مش صح.',
  BAD_CLIENT_TOKEN: 'حصل تكرار. جرّب تاني.',
  BAD_HANDLER: 'ده لسه مش متظبط.',
  BAD_MAX_USES: 'عدد مرات الاستخدام مش صح.',
  BAD_MEDIA_TYPE: 'نوع الملف ده مش مدعوم.',
  BAD_PERCENT: 'النسبة المئوية مش صح.',
  BAD_PERIOD: 'المدة مش صح.',
  BAD_PROOF_PATH: 'الصورة ما اترفعتش. جرّب تاني.',
  CANNOT_ADD_SELF: 'مش ممكن تضيف نفسك.',
  CANNOT_TAKE_YOUR_OWN_ORDER: 'مش ممكن تاخد طلبك إنت.',
  SHOP_HEALTH_CERTIFICATE_MISSING: 'المطبخ ده مش بياخد طلبات جديدة دلوقتي، جرّب مطبخ تاني.',
  CAPACITY_EXCEEDED: 'شايل أكتر من طاقتك. خلّص واحد الأول.',
  CASH_LIMIT_REACHED: 'معاك كاش كتير. سلّم جزء قبل ما تاخد تاني.',
  CONVERSATION_NOT_FOUND: 'المحادثة دي مبقاش موجودة.',
  COURIER_SENDS_TEXT_ONLY: 'المندوب يقدر يبعت كلام بس هنا.',
  CUSTOMER_NOT_FOUND: 'حساب العميل مش موجود.',
  DELIVERY_FEE_NOT_RECORDED: 'سجّل أجرة التوصيل قبل ما تقفل الطلب.',
  DESCRIPTION_TOO_LONG: 'الوصف طويل أوي.',
  DOCUMENTS_STILL_THERE: 'فيه مستندات لسه محتاجة مراجعة.',
  DOCUMENT_NOT_FOUND: 'المستند ده مش موجود.',
  EMPTY_CART: 'السلة فاضية.',
  MATCH_NOT_CONFIRMED: 'المطابقة لسه ما اتأكدتش.',
  MESSAGE_NOT_FOUND: 'الرسالة دي مبقاش موجودة.',
  NOT_A_PARCEL: 'الطلب ده مش طرد.',
  NOT_FOUND: 'ده مش موجود.',
  NOT_IN_FLEET: 'المندوب ده مش في الأسطول.',
  NOT_OPS: 'ده لفريق التشغيل بس.',
  NO_AD: 'الإعلان ده مش موجود.',
  NO_APPLICATION: 'مفيش طلب مقدم لسه.',
  NO_FLEET: 'مفيش أسطول لسه.',
  NO_MEDIA: 'مفيش حاجة اترفعت.',
  NO_PROFILE: 'بروفايل الحساب لسه مش جاهز.',
  NO_RECOVERY_CODE: 'مفيش كود استرجاع للحساب ده.',
  NO_SESSION: 'الجلسة خلصت. سجّل الدخول تاني.',
  NO_SHOP: 'مفيش محل على الحساب ده لسه.',
  NO_SLOT: 'الميعاد ده مش متاح.',
  NO_SUCH_ACCOUNT: 'الحساب ده مش موجود.',
  NUMBER_CONFIRMED_IS_NOT_YOURS_TO_SET: 'ده مش من حقك تغيّره.',
  OPS_ONLY: 'ده لفريق التشغيل بس.',
  ORDER_ALREADY_TAKEN: 'مندوب تاني خد الطلب ده قبلك.',
  ORDER_NOT_WAITING: 'الطلب ده مبقاش مستني مندوب.',
  PASSWORD_TOO_SHORT: 'كلمة السر قصيرة أوي.',
  PHONE_NOT_REGISTERED: 'الرقم ده مش عليه حساب.',
  PHOTO_REQUIRED: 'صوّر الطرد الأول.',
  PICKUP_ADDRESS_REQUIRED: 'اكتب عنوان الاستلام الأول.',
  PICKUP_LABEL_REQUIRED: 'اكتب اسم لمكان الاستلام الأول.',
  PICKUP_LOCATION_REQUIRED: 'حدد مكان الاستلام الأول.',
  RATE_OUT_OF_RANGE: 'الرقم ده برّه المدى.',
  RECOVERY_CODE_FORMAT: 'شكل كود الاسترجاع مش صح.',
  RECOVERY_CODE_REQUIRED: 'اكتب كود الاسترجاع الأول.',
  RESET_ALREADY_REQUESTED: 'فيه طلب استرجاع مقدم. استنى شوية.',
  SHOP_CLOSED: 'المحل مقفول دلوقتي.',
  SHOP_SENDS_TEXT_ONLY: 'المحل يقدر يبعت كلام بس هنا.',
  STOP_NOT_PICKED_UP: 'استلم من المحل قبل الخطوة دي.',
  NOT_AUTHENTICATED: 'سجّل الدخول الأول.',
  COURIER_HAS_LIVE_ORDER: 'معاك طلب لسه ما خلصش، سلّمه الأول.',
  SHOP_HAS_LIVE_ORDER: 'فيه طلب شغال على المحل، ما ينفعش تقفل دلوقتي.',
  ORDER_NOT_AVAILABLE_ANYMORE: 'الطلب اتاخد خلاص.',
  NOT_ALLOWED: 'الحساب ده مش مسموح له بالخطوة دي.',
  NOT_ENOUGH_STOCK: 'العدد اللي في المخزن مش كفاية للبيعة دي.',
  ONLY_CUSTOMERS_CAN_ORDER: 'حسابات العملاء بس اللي تعمل طلبات.',
  CANNOT_ORDER_FROM_OWN_SHOP: 'مش هينفع تطلب من محلك.',
  CANNOT_ACT_ON_OWN_ORDER: 'ده طلبك انت، مينفعش تتعامل معاه من جانب المحل.',
  ONLY_SHOPS_CAN_OPEN: 'حسابات المحلات بس اللي تفتح محل.',
  ALREADY_HAS_SHOP: 'الحساب ده عنده محل بالفعل.',
  ALREADY_MEMBER: 'الشخص ده شغال في المحل بالفعل.',
  BAD_ROLE: 'اختار دور للشخص ده.',
  CANNOT_REMOVE_OWNER: 'صاحب المحل مش ممكن يتشال.',
  COURIER_CANNOT_BE_STAFF: 'الشخص ده مندوب، فمينفعش يشتغل في المحل. كاش المحل وكاش التوصيل ما يبقوش في إيد واحدة.',
  BAD_PERMISSION: 'فيه صلاحية مش معروفة.',
  NOT_OWNER: 'صاحب المحل بس اللي يعمل ده.',
  OUTSIDE_ZONE: 'المكان ده برّه منطقة التوصيل.',
  ZONE_CLOSED: 'المنطقة مقفولة دلوقتي.',
  ADDRESS_REQUIRED: 'اكتب العنوان الأول.',
  LOCATION_REQUIRED: 'حدد المكان الأول.',
  NAME_REQUIRED: 'اكتب الاسم.',
  NO_SHOPS: 'ضيف محل للسلة الأول.',
  DUPLICATE_SHOP: 'نفس المحل موجود في السلة مرتين.',
  SHOP_NOT_FOUND: 'واحد من المحلات اللي في السلة مبقاش موجود.',
  SHOP_OUTSIDE_ZONE: 'واحد من المحلات برّه منطقة التوصيل.',
  PRODUCT_NOT_FOUND: 'واحد من الحاجات اللي في السلة مبقاش موجود.',
  PRODUCT_NOT_IN_BASKET: 'فيه حاجة تبع محل مش في السلة.',
  BAD_ITEM: 'فيه حاجة في السلة مش صح.',
  BAD_QUANTITY: 'الكمية لازم تكون من 1 لـ 99.',
  EMPTY_BASKET: 'ضيف حاجة للسلة الأول.',
  SHOP_WITHOUT_ITEMS: 'كل محل في السلة لازم يكون فيه حاجة واحدة على الأقل.',
  ROUTE_TOO_LONG: 'المشوار أطول من المنطقة. شيل محل من السلة.',
  BASKET_TOO_LARGE_FOR_CASH: 'السلة كبيرة على الكاش. حوّل بالمحفظة.',
  BAD_PAYMENT_MODE: 'اختار كاش أو تحويل محفظة.',
  REASON_REQUIRED: 'اكتب السبب الأول.',
  ALREADY_PICKED_UP: 'المندوب استلم ده خلاص.',
  ALREADY_PICKED_UP_CANNOT_CANCEL: 'المندوب استلم الطلب، فمش ممكن يتلغي بعد كده.',
  // الطلب خلص وأجر المندوب اتسجل واتصرف: مش بنشيل محل من طلب مقفول فلوسه
  // اتحركت. الزرار بيفضل يرفض، والرسالة بتقول للمحل يكلّم مين.
  DELIVERY_FEE_LOCKED:
    `الطلب ده خلص وأجر المندوب اتصرف عليه، فمش بنقدر نشيل منه محل من هنا. كلّمنا على ${SUPPORT_NUMBER} وإحنا نظبطها.`,
  ORDER_SHOP_NOT_FOUND: 'الجزء ده من الطلب مبقاش موجود.',
  ORDER_NOT_FOUND: 'الطلب ده مبقاش موجود.',
  PROFILE_EXISTS: 'الحساب ده عنده بروفايل بالفعل.',
  NOT_A_COURIER: 'الحساب ده مش مندوب.',
  COURIER_NOT_FOUND: 'بروفايل المندوب لسه مش جاهز. افتح الشاشة تاني.',
  COURIER_NOT_AVAILABLE: 'خليك أونلاين قبل ما تستلم باسكت.',
  BASKET_LIMIT_REACHED: 'إنت شايل باسكتين لمحلات متعددة بالفعل.',
  ORDER_NOT_AVAILABLE: 'الباسكت ده مبقاش متاح.',
  ORDER_NOT_READY: 'الباسكت ده لسه مش جاهز للمندوب.',
  NOT_ASSIGNED_COURIER: 'المندوب اللي على الباسكت ده بس اللي يعمل كده.',
  NOTHING_PICKED_UP_YET: 'استلم محل واحد على الأقل الأول.',
  SHOPS_NOT_ALL_PICKED_UP: 'استلم كل المحلات قبل ما تروح للعميل.',
  SHOPS_NOT_ALL_ACCEPTED: 'لسه مش كل المحلات وافقت.',
  SHOPS_NOT_ALL_READY: 'لسه مش كل المحلات جاهزة.',
  WRONG_DELIVERY_CODE: 'الكود مش مطابق. اسأل العميل تاني.',
  PAYMENT_NOT_CLOSED: 'لسه ما سجلتش فلوس المحل اللي شايلها. دوس «حصّلت … للمحل ده» تحت الأول، وبعدها سلّم العميل.',
  NOTE_REQUIRED: 'اكتب اللي حصل الأول.',
  ORDER_STILL_LIVE: 'الطلب لسه في الطريق. خلّصه أو الغيه الأول — صف الكاش ما يتقفلش قبل الطلب.',
  HELP_REASON_REQUIRED: 'اكتب الأول الطلب محتاج تدخّل ليه.',
  OFFER_EXPIRED: 'العرض ده انتهى. نزّل القايمة تاني.',
  ALREADY_CONFIRMED: 'ده اتأكد خلاص.',
  PAYMENT_NOT_CONFIRMED:
    'التحويل لسه ما اتأكدش. الأكل ما يبدأش غير لما تدوس «أكدت الاستلام».',
  SHOP_NOT_ACCEPTED_YET: 'المطبخ لسه ما قبلش الطلب. استنى القبول، وبعدها حوّل.',
  NOT_A_BOOKING: 'الطلب ده مش حجز — مفيش ميعاد متحدد.',
  SLOT_FULL: 'الوقت ده اتملى. اختار وقت تاني.',
  SLOT_CLOSED: 'الوقت ده مقفول.',
  SLOT_IN_THE_PAST: 'الوقت ده عدّى. اختار وقت جاي.',
  SLOT_NOT_FOUND: 'الوقت ده مبقاش موجود.',
  ORDER_TOO_LATE_TO_BOOK: 'الطلب مشي بعيد عن إنك تحجز له ميعاد.',
  NO_SHOP_ON_ORDER: 'الطلب ده مبقاش فيه محل.',
  NOTHING_TO_CONFIRM: 'مفيش تحويل مستني تأكيد على الطلب ده.',
  REFERENCE_REQUIRED: 'اكتب رقم عملية التحويل الأول.',
  BAD_REFERENCE: 'رقم العملية ده مش صح.',
  NOT_A_TRANSFER_SHOP: 'المحل ده كاش مش تحويل.',
  LABEL_REQUIRED: 'اكتب اسم للعنوان الأول.',
  ADDRESS_NOT_FOUND: 'العنوان المحفوظ ده مبقاش موجود.',
  ALREADY_REJECTED_BY_YOU: 'إنت رفضت الباسكت ده قبل كده. نزّل القايمة تاني لو غيرت رأيك.',
  COURIER_SUSPENDED: 'حساب المندوب موقوف. كلم المكتب.',
  COURIER_NOT_APPROVED: 'حساب المندوب لسه مااتوافقش عليه.',
  COURIER_NOT_ASSIGNED: 'إنت مش المندوب بتاع الباسكت ده.',
  COURIER_REQUIRED: 'اختار مندوب الأول.',
  DELIVERY_FEE_ALREADY_COLLECTED: 'خدت فلوس التوصيل على الطلب ده خلاص.',
  CASH_ALREADY_COLLECTED: 'الكاش اتقبض على الطلب ده خلاص.',
  OPEN_CASH: 'اقفل الكاش المفتوح قبل ما تنزل أوفلاين.',
  LIVE_ORDER: 'الطلب ده لسه شغال.',
  SHOP_HAS_LIVE_ORDERS: 'المحل ده لسه عنده طلبات شغالة.',
  NOT_YOUR_OFFER: 'العرض ده مش بتاعك.',
  NOT_YOUR_ORDER: 'الطلب ده مش بتاعك.',
  NOT_YOUR_MESSAGE: 'تقدر تمسح رسايلك إنت بس.',
  OFFER_NOT_FOUND: 'العرض ده مبقاش موجود. نزّل القايمة تاني.',
  NO_ACCEPTED_OFFER: 'خد الباسكت الأول.',
  NOT_PENDING: 'ده اتجاوب عليه خلاص.',
  SHOP_NAME_REQUIRED: 'اكتب اسم المحل الأول.',
  SHOP_ADDRESS_REQUIRED: 'اكتب عنوان المحل الأول.',
  SHOP_LOCATION_REQUIRED: 'حدد مكان المحل الأول.',
  ITEM_NAME_REQUIRED: 'اكتب اسم الصنف الأول.',
  DESCRIPTION_REQUIRED: 'اكتب وصف الأول.',
  BAD_ITEM_PRICE: 'السعر ده مش مظبوط.',
  PRODUCT_UNAVAILABLE: 'الصنف ده خلص من المخزن.',
  ROLE_NOT_ALLOWED: 'الحساب ده مش مسموح له بالخطوة دي.',
  ROLE_CHANGE_NOT_ALLOWED: 'الصلاحية مش بتتغير من هنا.',
  ALREADY_HAS_A_ROLE: 'الحساب ده عنده صلاحية بالفعل.',
  PHONE_INVALID: 'رقم الموبايل ده مش مظبوط.',
  PHONE_TAKEN: 'الرقم ده متسجل بالفعل.',
  BAD_PHONE: 'رقم الموبايل ده مش مظبوط.',
  SIGN_IN_REQUIRED: 'سجّل الدخول الأول.',
  NOT_SIGNED_IN: 'سجّل الدخول الأول.',
  ZONE_NOT_FOUND: 'المنطقة دي لسه مش متظبطة.',
  NO_ADDRESS: 'ضيف العنوان الأول.',
  REQUEST_NOT_FOUND: 'الطلب ده مبقاش موجود.',
  REQUEST_NOT_OPEN: 'الطلب ده اتجاوب عليه خلاص.',
  BAD_STATE: 'الخطوة دي مش ممكنة في الحالة الحالية.',
  BAD_STATUS: 'الحالة دي مش مظبوطة.',
  BAD_VEHICLE: 'اختار وسيلة مواصلات مظبوطة.',
  MESSAGE_REQUIRED: 'اكتب رسالة الأول.',
};

function say(en: string, ar: string): string {
  return currentLang() === 'ar' ? ar : en;
}

// النت قطع أو السيرفر ما ردّش: مش مشكلة ملف، وكل شاشة بتقول للمستخدم
// إن اللي عملها ما وصلش، وإن اللي في إيده محفوظ ويقدر يجرب تاني.
// نفس الاختبار في readableDbError وفي الشاشات اللي بتعرض زرار «جرّب تاني».
export function isDroppedConnection(raw: string | null | undefined): boolean {
  const key = (raw ?? '').trim();
  if (!key) return false;
  return (
    key.includes('Failed to fetch') ||
    key.includes('NetworkError') ||
    key.includes('Network request failed') ||
    key.includes('network request failed') ||
    key.includes('timed out') ||
    key === 'TIMEOUT'
  );
}

/**
 * الرفض المقصود مش عطل — لكن القائمة دي **أسماء محددة**، مش قاعدة عن الرسائل.
 * جملة عربية مفهومة معناها إن التطبيق ردّ بلطف، مش إن اللي حصل كان صح: «الطلب
 * مش موجود» جملة مفهومة، ولو عميل داس طلب المفروض موجود تبقى عطل كبير في
 * وش كلام مؤدب. عشان كده اللي يستثنى هو الأدوار والصلاحيات وبس: حساب مش مندوب
 * فتح شاشة المندوب، أو مندوب حاول ياخد سلة مش بتاعته. أي حاجة تانية — حتى لو
 * عندها جملة — بتفضل تتبعت كخطأ.
 */
const REFUSALS = new Set<string>([
  'NOT_A_COURIER',
  'NOT_A_SHOP',
  'NOT_A_CUSTOMER',
  'NOT_AN_OPS',
  'NOT_ASSIGNED_COURIER',
  'COURIER_SUSPENDED',
  'FORBIDDEN',
  'NOT_ALLOWED',
  // حد طبيعي مش عيب: المندوب وصل لآخر سلة مسموح له بيها، ومندوب تاني سبقه
  // على نفس الطلب. الاتنين كانوا بيوصلوا كتنبيه خطأ في جدول الأخطاء.
  'HOLDING_LIMIT_REACHED',
  // سقوف مقصودة: السعة، السلات المتعددة، وكاش المندوب. رفض مفهوم ومكتوب
  // بالنص والرقم، مش عطل في التطبيق، فمش مكانه جدول الأخطاء.
  'CAPACITY_EXCEEDED',
  'BASKET_LIMIT_REACHED',
  'CASH_LIMIT_REACHED',
  'ORDER_ALREADY_TAKEN',
  // المحل بره مواعيده أو اشتراكه واقف: رفض مقصود ومفهوم، مش عطل في التطبيق.
  'SHOP_CLOSED_NOW',
  'SHOP_SUBSCRIPTION_EXPIRED',
]);

/**
 * رفض مقصود لدور أو صلاحية: بيتسجّل بهدوء ومش بيتبعت تنبيه.
 *
 * المطابقة على **أول كلمة** مش على النص كله: السيرفر بيرمي أحيانًا الكود
 * ومعاه تفاصيل (`HOLDING_LIMIT_REACHED holding=2`)، والمطابقة الحرفية كانت
 * بتعدّيها كأنها عطل — ٨ صفوف كده اتسجلوا النهاردة في جدول الأخطاء.
 */
export function isKnownRefusal(raw: string | null | undefined): boolean {
  const text = (raw ?? '').trim();
  if (!text) return false;
  const head = text.split(/\s+/)[0];
  return REFUSALS.has(text) || REFUSALS.has(head);
}

/**
 * رفض «خد السلة» بجملة واحدة على الشاشة. المطابقة على أول كلمة لأن السيرفر
 * بيبعت الكود ومعاه أرقام (CAPACITY_EXCEEDED capacity=20 active=20)، ولازم
 * المندوب يشوف سبب الرفض جنب الزرار — مش في الكونسول ومش في أعلى الصفحة.
 */
export function claimRefusalArabic(raw: string | null | undefined): string {
  const head = (raw ?? '').trim().split(/\s+/)[0] ?? '';
  if (head.startsWith('ORDER_NOT_OPEN')) {
    return say('This order is not open for pickup now.', 'الطلب مش مفتوح للاستلام دلوقتي');
  }
  switch (head) {
    case 'NEARER_COURIER_EXISTS':
      return say('A courier closer to the shop took it first. Try another order.', 'فيه مندوب أقرب للمحل منك، جرّب طلب تاني');
    case 'HOLDING_LIMIT_REACHED': {
      // «معاك ٢ مستنيين استلام» أوضح من «معاك طلبات كتير» — الرقم بيقول
      // للمندوب هو واقف فين بالظبط بدل ما يفتكر إن التطبيق باظ.
      const n = /holding=(\d+)/.exec(raw ?? '')?.[1];
      return n
        ? say(`You already have ${n} ready for pickup. Finish one first.`, `معاك ${n} مستنيين استلام، خلّص واحد الأول`)
        : say('You already have orders waiting for pickup. Finish one first.', 'معاك طلبات مستنية استلام، خلّص واحد الأول');
    }
    case 'CAPACITY_EXCEEDED':
    case 'BASKET_LIMIT_REACHED':
      return say('You are carrying enough already. Finish one first.', 'معاك طلبات كتير دلوقتي، خلّص واحد الأول');
    case 'CASH_LIMIT_REACHED':
      return say('You are holding too much cash. Hand some over first.', 'معاك كاش كتير في إيدك، سلّم جزء الأول');
    case 'TOO_FAR':
      return say('This order is too far from you.', 'الطلب بعيد عنك');
    case 'OPPOSITE_DIRECTION':
      return say('This order is the opposite way from where you are heading.', 'الطلب ده في اتجاه عكس اللي إنت ماشي فيه');
    case 'ORDER_ALREADY_TAKEN':
      return say('Another courier took this one.', 'مندوب تاني خد الطلب ده');
    case 'ORDER_NOT_READY_YET':
      return say('The shop has not finished it yet.', 'المحل لسه ما خلّصش الطلب');
    case 'ALREADY_REJECTED_BY_YOU':
      return say('You already turned this one down.', 'إنت رفضت الطلب ده قبل كده');
    case 'CANNOT_TAKE_YOUR_OWN_ORDER':
      return say('This is your own order.', 'ده طلب بتاعك إنت');
    case 'COURIER_NOT_APPROVED':
      return say('Your account is not approved yet.', 'حسابك لسه ما اتوافقش عليه');
    default:
      return say('Not available to you right now.', 'مش متاح ليك دلوقتي');
  }
}

export function readableDbError(raw: string | null | undefined): string {
  const key = (raw ?? '').trim();
  if (!key) return say('Something went wrong. Try again.', 'حصلت مشكلة. جرب تاني.');
  if (EN[key]) return say(EN[key], AR[key] ?? EN[key]);
  // Postgres refuses to delete a product that an order already points at. A
  // shop tapping delete on a sold item must hear what to do instead.
  // His rule: a trip is never free. The order cannot close until the fee is booked,
  // so the courier hears what to do instead of an internal code.
  // أبعد من أقصى مسافة توصيل: الكود بيشيل المسافة والحد (OUTSIDE_MAX_DISTANCE_12.3_9.5)،
  // فالرسالة بتقول الرقمين بدل كود داخلي — العميل يعرف هو بعيد قد إيه.
  if (key.startsWith('OUTSIDE_MAX_DISTANCE')) {
    const nums = key.match(/([0-9]+(?:\.[0-9]+)?)/g) ?? [];
    const far = nums[0] ?? '?';
    const max = nums[1] ?? '?';
    return say(
      `That address is ${far} km away. The farthest we deliver is ${max} km.`,
      `العنوان ده بعيد ${far} كم، وأقصى مسافة بنوصلها ${max} كم.`,
    );
  }
  if (key === 'DELIVERY_FEE_NOT_RECORDED') {
    return say(
      'Record your delivery fee first, then the order can close.',
      'سجّل أجرة التوصيل الأول، وبعدها الطلب يقفل.',
    );
  }
  // بيانات الموتوسيكل: السيرفر بيرفض الحفظ كله لو النوع ناقص، فالرسالة
  // بتقول الخطوة اللي بعدها بدل ما تقول كود.
  if (key === 'VEHICLE_MODEL_REQUIRED') {
    return say('Write the motorcycle model first.', 'اكتب نوع الموتوسيكل الأول، وبعدها رقم اللوحة.');
  }
  if (key === 'VEHICLE_MODEL_TOO_LONG') {
    return say('The model name is too long.', 'اسم الموتوسيكل طويل أوي. اكتبه أقصر.');
  }
  if (key === 'PLATE_TOO_LONG') {
    return say('That plate number is too long.', 'رقم اللوحة طويل أوي. اكتبه زي ما هو على اللوحة.');
  }
  // الحجم أكبر من حد الباكت (١٠ ميجا): بنقول الحد قبل ما يعيد المحاولة.
  if (key.startsWith('UPLOAD_TOO_LARGE')) {
    return say(
      'This photo is bigger than the limit (10 MB). Pick a smaller one.',
      'الصورة أكبر من الحد (١٠ ميجا). جرّب صورة أصغر.',
    );
  }
  // فشل رفع من السيرفر: أي فشل بيقول للمستخدم إن الصورة ما اترفعتش ويفضل مكانه.
  if (key.startsWith('UPLOAD_FAILED')) {
    return say('The photo did not upload. Try again.', 'الصورة ما اترفعتش، جرّب تاني.');
  }
  // رفع مستند فشل قبل ما يوصل للسيرفر: دي حالة الملف بس.
  if (key === 'UPLOAD_READ_FAILED' || key.includes('ERR_FILE_NOT_FOUND')) {
    return say(
      'We could not read the file. Try picking it again.',
      'مش قادرين نقرا الملف. جرّب تختاره تاني.',
    );
  }
  // النت قطع أو السيرفر ما ردّش: دي مش مشكلة ملف، وكل شاشة بتقول للمستخدم
  // إن اللي عملها ما وصلش، وإن اللي في إيده محفوظ ويقدر يجرب تاني.
  if (isDroppedConnection(key)) {
    return say(
      'No connection. What you did has not been sent yet. Try again.',
      'النت قطع، واللي عملته لسه ما وصلش. جرّب تاني، ومفيش حاجة اتكررت.',
    );
  }
  // المحل اللي لسه في المراجعة ما يقدرش يستقبل طلب، والرسالة بتقول اسمه.
  // الطلب اتقفل خلاص: بنقول اسم الحالة بالعربي بدل الكود.
  if (key.startsWith('ORDER_CLOSED')) {
    const state = key.slice('ORDER_CLOSED'.length).replace(/^[:_\s]+/, '').trim();
    const arState =
      state === 'delivered' ? 'اتسلّم' : state === 'cancelled' ? 'اتلغى' : state === 'closed' ? 'اتقفل' : state;
    return say(
      `This order is already closed${state ? ` (${state})` : ''}.`,
      `الطلب ده اتقفل خلاص${arState ? ` (${arState})` : ''}.`,
    );
  }
  if (key.startsWith('SHOP_NOT_APPROVED')) {
    const name = key.slice('SHOP_NOT_APPROVED'.length).replace(/^[:_\s]+/, '').trim();
    return say(
      `${name || 'That shop'} is still under review and cannot take orders yet.`,
      `${name || 'المحل ده'} لسه تحت المراجعة ومش بياخد طلبات دلوقتي.`,
    );
  }
  // قراره: «تأكيد الرقم قبل ميقدر يشتغل». الفتح هو اللي بيتقفل، والموافقة تفضل
  // مسموحة — فالسطر بيقول الخطوة اللي بعدها بدل الكود.
  if (key === 'NUMBER_NOT_CONFIRMED_FOR_OPEN') {
    return say(
      'Phone confirmation is a trust badge, not a gate. This error is retired.',
      'تأكيد الرقم علامة ثقة مش بوابة. الرسالة دي اتلغت.',
    );
  }
  if (key === 'CANNOT_TAKE_YOUR_OWN_ORDER') {
    return say(
      'That is your own order, so you cannot deliver it.',
      'الطلب ده إنت اللي طالبه، فمش ممكن توصّله بنفسك.',
    );
  }
  if (key.includes('foreign key') || key.startsWith('23503')) {
    return say(
      'That item was ordered before, so it cannot be deleted. Switch it off and it leaves the menu.',
      'الصنف ده اتباع قبل كده فمش ممكن يتمسح. اقفله من المنيو وهيشيل من القائمة.',
    );
  }
  // السيرفر بيبعت الأرقام مع الكود (`CAPACITY_EXCEEDED capacity=5 active=4`).
  // الجملة العامة كانت بتسيب المندوب مش عارف هو واقف فين، والأرقام موجودة أصلًا.
  if (key.startsWith('CAPACITY_EXCEEDED')) {
    const cap = /capacity=(\d+)/.exec(key)?.[1];
    const active = /active=(\d+)/.exec(key)?.[1];
    if (cap && active) {
      return say(
        `Your capacity is ${cap} stops and you already have ${active}. Finish one first.`,
        `سعتك ${cap} وقفة ومعاك ${active} خلاص. خلّص واحد الأول.`,
      );
    }
    return say('This basket does not fit your capacity right now.', 'الباسكت ده مش داخل في سعتك دلوقتي.');
  }
  if (key.startsWith('HOLDING_LIMIT_REACHED')) {
    const holding = /holding=(\d+)/.exec(key)?.[1];
    if (holding) {
      return say(
        `You already have ${holding} orders waiting for you to pick up. Hand one over first.`,
        `معاك ${holding} طلب مستنيين تستلمهم من المحل. سلّم واحد الأول.`,
      );
    }
    return say(
      'You already have two orders waiting to be picked up. Hand one over first.',
      'معاك طلبين مستنيين تستلمهم من المحل. سلّم واحد الأول.',
    );
  }
  if (key.startsWith('CASH_LIMIT_REACHED')) {
    return say('This basket would take you over the cash limit. Settle some cash first.', 'الباسكت ده هيعدي حد الكاش. سلّم شوية كاش الأول.');
  }
  if (key.startsWith('OFFER_ALREADY_')) {
    return say('That basket was already answered.', 'الباسكت ده اتجاوب عليه خلاص.');
  }
  if (key.startsWith('SHOP_NOT_READY_')) {
    return say('That shop is not ready for pickup yet.', 'المحل ده لسه مش جاهز للاستلام.');
  }
  if (key.startsWith('ORDER_NOT_IN_PICKUP_')) {
    return say('This basket is not in the pickup step.', 'الباسكت ده مش في خطوة الاستلام.');
  }
  if (key.startsWith('ORDER_NOT_IN_DELIVERY_')) {
    return say('This basket is not on the way yet.', 'الباسكت ده لسه مش في الطريق.');
  }
  // الحارس بيرمي SHOP_CLOSED_NOW من غير اسم محل. من غير الفرع ده، الشرط اللي
  // تحت (SHOP_CLOSED_<اسم المحل>) كان هيقراها «NOW مقفول دلوقتي» — جملة غلط
  // على شاشة عميل. لازم تيجي قبل الشرط ده.
  if (key === 'SHOP_CLOSED_NOW') {
    return say(
      'This shop is closed right now and is not taking new orders. Its hours are set by the shop.',
      'المحل مقفول دلوقتي ومش بيستقبل طلبات جديدة. المواعيد دي المحل هو اللي محددها.',
    );
  }
  if (key === 'SHOP_SUBSCRIPTION_EXPIRED') {
    return say('This shop is not taking orders right now.', 'المحل مش بيستقبل طلبات دلوقتي.');
  }
  if (key.startsWith('SHOP_CLOSED_')) {
    const name = key.slice('SHOP_CLOSED_'.length);
    return say(`${name} is closed right now.`, `${name} مقفول دلوقتي.`);
  }
  if (key.startsWith('TOO_MANY_SHOPS_')) {
    const n = key.slice('TOO_MANY_SHOPS_'.length);
    return say(`You can order from ${n} shops at most.`, `تقدر تطلب من ${n} محلات بالكتير.`);
  }
  if (key.startsWith('PRODUCT_UNAVAILABLE_')) {
    const name = key.slice('PRODUCT_UNAVAILABLE_'.length);
    return say(`${name} just went out of stock.`, `${name} خلص من المخزن دلوقتي.`);
  }
  if (key.startsWith('BAD_FROM_')) {
    const from = key.slice('BAD_FROM_'.length);
    return say(`That step is not possible from "${from}".`, `الخطوة دي مش ممكنة من "${from}".`);
  }
  if (key.startsWith('ORDER_TOO_LATE_')) {
    return say('Too late to change this order.', 'فات وقت تعديل الطلب ده.');
  }
  // أوامر الحماية الجديدة: كل واحد لازم يقرأ جملة عربي، مش كود.
  // 0385: القاعدة بقت تمنع نفس المحاولة بس (دوسة مزدوجة)، مش طلب تاني.
  // الجملة ما تدّعيش إن الطلب اتسجل، لأن النداء اللي من غير توكن بيترفض
  // قبل التسجيل.
  if (key === 'ORDER_ALREADY_PLACED') {
    return say('Hold on a moment before ordering again.', 'استنى لحظة صغيرة قبل ما تطلب تاني.');
  }
  // «الأقرب أولًا» (0291): مش خطأ، الطلب لسه موجود ومحدش خده.
  if (key === 'NEARER_COURIER_EXISTS') {
    return say(
      'A closer courier is being offered this order. Try again in a moment.',
      'فيه مندوب أقرب للطلب ده، جرّب تاني بعد لحظة.',
    );
  }
  if (key === 'ORDER_RATE_LIMITED') {
    return say('You have placed a lot of orders in a short time. Give it a few minutes.',
               'عندك طلبات كتير في وقت قصير. استنى شوية وجرب تاني.');
  }
  if (key === 'CLIENT_TOKEN_REQUIRED') {
    return say('We could not send this order.', 'مقدرناش نبعت الطلب. جرب تاني.');
  }
  if (key.startsWith('ORDER_ALREADY_')) {
    return say('That already happened.', 'ده حصل خلاص.');
  }
  if (key.startsWith('ORDER_CLOSED_')) {
    return say('This order is closed.', 'الطلب ده مقفول.');
  }
  if (key.startsWith('ORDER_NOT_OPEN_')) {
    return say('This order is not open any more.', 'الطلب ده مبقاش مفتوح.');
  }
  if (key.startsWith('ORDER_NOT_READY_')) {
    return say('This order is not ready yet.', 'الطلب ده لسه مش جاهز.');
  }
  if (key.startsWith('PAYMENT_ALREADY_')) {
    return say('That payment was already recorded.', 'الدفعة دي متسجلة خلاص.');
  }
  if (key.startsWith('UNKNOWN_TARGET_')) {
    return say('That step is not known.', 'الخطوة دي مش معروفة.');
  }
  if (key.includes('permission denied') || key.includes('row-level security')) {
    return say('Not allowed for this account.', 'الحساب ده مش مسموح له.');
  }
  if (key.includes('JWT') || key.includes('token is expired') || key.includes('invalid claim')) {
    return say('Your session ended. Sign in again.', 'الجلسة خلصت. سجّل الدخول تاني.');
  }
  if (key.includes('duplicate key')) {
    return say('That is already saved.', 'ده متسجل قبل كده.');
  }
  // رقم أكبر من عمود integer (سعر فيه رقم تليفون، كمية ضخمة): الجملة بتقول
  // للشخص يعيد الرقم، مش «في قيمة مش مظبوطة» اللي مش بتقول له فين.
  if (key.includes('out of range')) {
    return say(
      'That number is too big for this field. Check it and try again.',
      'الرقم اللي في الخانة دي أكبر من اللازم. راجعه وجرب تاني.',
    );
  }
  if (key.includes('invalid input syntax')) {
    return say('One of the values is not valid.', 'في قيمة مش مظبوطة في الطلب.');
  }
  if (key.includes('timeout') || key.includes('timed out') || key.includes('canceling statement')) {
    return say('The server took too long. Try again.', 'السيرفر اتأخر. جرّب تاني.');
  }
  // آخر سطر: اللي بيقرا بالعربي ما يشوفش جملة إنجليزي ولا كود داخلي.
  // رسالة عربي (زي اللي الشاشة بتبعتها) بتعدي زي ما هي.
  const hasArabic = /[\u0600-\u06FF]/.test(key);
  if (!hasArabic && /[A-Za-z]/.test(key)) {
    return say(key, 'حصلت مشكلة. جرّب تاني، ولو كررت كلّمنا على واتساب من صفحة المساعدة.');
  }
  return key;
}

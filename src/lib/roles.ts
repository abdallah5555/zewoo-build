export type RoleId = 'customer' | 'shop' | 'cook' | 'home_goods' | 'courier' | 'ops' | 'captain';

/** Roles a person can pick when signing up. Ops and fleet captain accounts are provisioned by the team. */
export type SignupRole = Exclude<RoleId, 'ops' | 'captain'>;

export type RoleMeta = {
  id: RoleId;
  title: string;
  description: string;
  planned: string[];
};

export const ROLES: Record<RoleId, RoleMeta> = {
  customer: {
    id: 'customer',
    title: 'Customer',
    description: 'Order from shops in the zone and follow one courier.',
    planned: [
      'Browse shops inside the launch zone',
      'Build a basket across up to 3 shops',
      'Place a cash-on-delivery order and follow the courier',
    ],
  },
  shop: {
    id: 'shop',
    title: 'Shop',
    description: 'Take orders and get them ready for pickup.',
    planned: [
      'Incoming orders with accept and reject',
      'Prep time and item availability',
      'Mark an order ready for pickup',
    ],
  },
  cook: {
    id: 'cook',
    title: 'Home cook',
    description: 'Cook at home and sell your food through the app.',
    planned: [
      'Say which days you cook each dish',
      'Set how many you are cooking today',
      'Take orders and get paid',
    ],
  },
  home_goods: {
    id: 'home_goods',
    title: 'Home goods',
    description: 'Sell things from home through the app.',
    planned: [
      'Put your things up with photos and prices',
      'Take orders and get them ready',
      'Hand over to the courier and get paid',
    ],
  },
  courier: {
    id: 'courier',
    title: 'Courier',
    description: 'Run the route and collect the cash.',
    planned: [
      'Assigned route with shops in order',
      'Pickup and hand-over confirmation',
      'Cash collected against the courier limit',
    ],
  },
  captain: {
    id: 'captain',
    title: 'Fleet captain',
    description: 'Run your own drivers and take your percentage.',
    planned: [
      'Register your drivers on the app',
      'See their orders and what each one earned',
      'Set your own percentage and see what you are owed',
    ],
  },
  ops: {
    id: 'ops',
    title: 'Ops',
    description: 'Watch the zone, the cash and the capacity.',
    planned: [
      'Zone pricing and capacity ladder',
      'Cash ledger and courier limits',
      'Order overrides and shop status',
    ],
  },
};

export const SIGNUP_ROLES: SignupRole[] = ['customer', 'shop', 'cook', 'home_goods', 'courier'];

/**
 * مطبخ البيت بيشتغل على شاشات المحل نفسها: نفس لوحة الأوردر، نفس الأصناف،
 * نفس شاشة الفلوس. الفرق في الأيام والكميات واللافتة، مش في الدور كله.
 */
export function isShopSide(role: RoleId): boolean {
  return role === 'shop' || role === 'cook' || role === 'home_goods';
}

export function roleHome(role: RoleId): string {
  // المطبخ البيتي مالهوش شاشة رئيسية لوحده: بيدخل على شاشة المحل.
  if (role === 'cook' || role === 'home_goods') return '/shop';
  return `/${role}`;
}

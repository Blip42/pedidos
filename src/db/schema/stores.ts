import { pgTable, text, timestamp, uuid, jsonb, pgEnum, integer, boolean } from 'drizzle-orm/pg-core';
import { user } from './users';

export const planTypeEnum = pgEnum('plan_type', ['PERCENTAGE', 'MONTHLY']);

export const stores = pgTable('stores', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  description: text('description'),
  bannerUrl: text('banner_url'),
  profileUrl: text('profile_url'),
  pixKey: text('pix_key'),
  businessHours: jsonb('business_hours').$type<{
    operatingDays?: string[];
    deliveryIntervals?: string[];
    schedules?: Record<string, { open: string; close: string }>;
    deliveryMethods?: ('PICKUP' | 'DELIVERY')[];
    pickupAddress?: string;
  }>(),
  planType: planTypeEnum('plan_type').default('PERCENTAGE').notNull(),
  
  // Configurações de Pagamento / Split (OpenPix)
  transactionFeeCents: integer('transaction_fee_cents').notNull().default(99),
  passFeeToCustomer: boolean('pass_fee_to_customer').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),

  // Controle Manual de Abertura/Fechamento (null = automático pelo horário de funcionamento, true = forçado aberto, false = forçado fechado)
  manualIsOpen: boolean('manual_is_open'),

  // Estatísticas desnormalizadas para Admin/Dashboards
  ordersCount: integer('orders_count').notNull().default(0),
  totalSalesCents: integer('total_sales_cents').notNull().default(0),

  // Customização da Vitrine
  themeColors: jsonb('theme_colors').$type<{ primary: string; background: string; text: string }>(),
  layoutConfig: jsonb('layout_config').$type<{ productView: 'list' | 'grid'; categoryPosition: 'top' | 'sidebar'; defaultTab?: 'pronta_entrega' | 'encomenda' }>(),

  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export type Store = typeof stores.$inferSelect;
export type NewStore = typeof stores.$inferInsert;

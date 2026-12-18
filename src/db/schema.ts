import {
  boolean,
  int,
  index,
  json,
  mediumtext,
  mysqlTable,
  primaryKey,
  text,
  timestamp,
  varchar,
} from 'drizzle-orm/mysql-core';
import { relations, sql } from 'drizzle-orm';

// ⚠️ Inline (et non import depuis ~/utils/constants) :
// Drizzle Kit charge ce fichier via esbuild-register, qui ne résout pas
// les `paths` du tsconfig.json → l'alias `~/*` ferait échouer `drizzle-kit push`.
// À garder en miroir de `DERBY_TYPES[0]` dans src/utils/constants.ts.
const DEFAULT_DERBY_TYPE = 'player' as const;

// Table des clubs
export const clubsTable = mysqlTable('clubs', {
  id: varchar({ length: 255 }).primaryKey(),
  name: varchar({ length: 255 }).notNull(),
  /** Si défini, ce club est un collectif/sous-section de parentClubId */
  parentClubId: varchar({ length: 255 }),
  website: varchar({ length: 500 }),
  facebookUrl: varchar({ length: 500 }),
  instagramUrl: varchar({ length: 500 }),
  twitterUrl: varchar({ length: 500 }),
  logoUrl: varchar({ length: 500 }),
  /** Code département FR (ex. 75, 2A) */
  department: varchar({ length: 8 }),
  source: varchar({ length: 50 }),
  createdAt: timestamp().defaultNow(),
  updatedAt: timestamp().defaultNow().onUpdateNow(),
});

// Table principale des derbynames
export const derbynamesTable = mysqlTable('derbynames', {
  directoryId: varchar({ length: 36 }).notNull().unique().default(sql`(UUID())`),
  derbyname: varchar({ length: 255 }).notNull(),
  derbyType: varchar({ length: 20 }).notNull().default(DEFAULT_DERBY_TYPE),
  name: varchar({ length: 255 }).notNull(),
  numRoster: varchar({ length: 50 }),
  email: varchar({ length: 255 }).notNull(),
  userId: int(),
  clubId: varchar({ length: 255 }),
  emailConfirmed: boolean().default(false).notNull(),
  createdAt: timestamp().defaultNow(),
  updatedAt: timestamp().defaultNow().onUpdateNow(),
}, (table) => [
  primaryKey({ columns: [table.derbyname, table.email, table.derbyType] }),
]);

/** Historique des derby names remplacés (après confirmation email du nouveau) */
export const derbynameRenameHistoryTable = mysqlTable('derbyname_rename_history', {
  id: int().primaryKey().autoincrement(),
  email: varchar({ length: 255 }).notNull(),
  derbyType: varchar({ length: 20 }).notNull().default(DEFAULT_DERBY_TYPE),
  oldDerbyname: varchar({ length: 255 }).notNull(),
  newDerbyname: varchar({ length: 255 }).notNull(),
  numRoster: varchar({ length: 50 }),
  clubId: varchar({ length: 255 }),
  createdAt: timestamp().defaultNow(),
});

/** Identité utilisateur canonique (pivot pour actions validées par mail) */
export const usersTable = mysqlTable('users', {
  id: int().primaryKey().autoincrement(),
  email: varchar({ length: 255 }).notNull().unique(),
  createdAt: timestamp().defaultNow(),
  updatedAt: timestamp().defaultNow().onUpdateNow(),
});

/** Action générique en attente/validée (token mail, expiration, payload) */
export const actionsTable = mysqlTable('actions', {
  id: int().primaryKey().autoincrement(),
  userId: int().notNull(),
  actionType: varchar({ length: 100 }).notNull(),
  status: varchar({ length: 20 }).notNull().default('pending'),
  token: varchar({ length: 255 }).unique(),
  expiresAt: timestamp(),
  payload: text(),
  completedAt: timestamp(),
  createdAt: timestamp().defaultNow(),
  updatedAt: timestamp().defaultNow().onUpdateNow(),
});

// Table d'historique des changements (journal générique)
export const historyTable = mysqlTable('history', {
  id: int().primaryKey().autoincrement(),
  derbyname: varchar({ length: 255 }).notNull(),
  action: varchar({ length: 50 }).notNull(),
  field: varchar({ length: 100 }),
  oldValue: varchar({ length: 500 }),
  newValue: varchar({ length: 500 }),
  changedBy: varchar({ length: 255 }),
  createdAt: timestamp().defaultNow(),
});

// --- Premium (tables présentes ; exposition contrôlée par feature flags) ---

export const clubAccessRequestsTable = mysqlTable('club_access_requests', {
  id: int().primaryKey().autoincrement(),
  clubId: varchar({ length: 255 }).notNull(),
  requesterEmail: varchar({ length: 255 }).notNull(),
  status: varchar({ length: 20 }).notNull().default('pending'),
  adminNote: text(),
  createdAt: timestamp().defaultNow(),
  updatedAt: timestamp().defaultNow().onUpdateNow(),
});

export const clubMembershipsTable = mysqlTable('club_memberships', {
  id: int().primaryKey().autoincrement(),
  clubId: varchar({ length: 255 }).notNull(),
  email: varchar({ length: 255 }).notNull(),
  role: varchar({ length: 20 }).notNull(),
  premiumValidUntil: timestamp(),
  createdAt: timestamp().defaultNow(),
  updatedAt: timestamp().defaultNow().onUpdateNow(),
});

export const clubRosterEntriesTable = mysqlTable('club_roster_entries', {
  id: int().primaryKey().autoincrement(),
  clubId: varchar({ length: 255 }).notNull(),
  displayName: varchar({ length: 255 }),
  derbyname: varchar({ length: 255 }),
  numRoster: varchar({ length: 50 }),
  email: varchar({ length: 255 }),
  createdAt: timestamp().defaultNow(),
  updatedAt: timestamp().defaultNow().onUpdateNow(),
});

export const paymentsTable = mysqlTable('payments', {
  id: int().primaryKey().autoincrement(),
  clubId: varchar({ length: 255 }),
  provider: varchar({ length: 50 }),
  externalId: varchar({ length: 255 }),
  amountCents: int(),
  currency: varchar({ length: 3 }),
  status: varchar({ length: 50 }),
  createdAt: timestamp().defaultNow(),
});

// Relations
export const derbynamesRelations = relations(derbynamesTable, ({ one, many }) => ({
  club: one(clubsTable, {
    fields: [derbynamesTable.clubId],
    references: [clubsTable.id],
  }),
  user: one(usersTable, {
    fields: [derbynamesTable.userId],
    references: [usersTable.id],
  }),
  history: many(historyTable),
}));

export const clubsRelations = relations(clubsTable, ({ many }) => ({
  derbynames: many(derbynamesTable),
}));

export const usersRelations = relations(usersTable, ({ many }) => ({
  derbynames: many(derbynamesTable),
  actions: many(actionsTable),
}));

export const actionsRelations = relations(actionsTable, ({ one }) => ({
  user: one(usersTable, {
    fields: [actionsTable.userId],
    references: [usersTable.id],
  }),
}));

export const historyRelations = relations(historyTable, ({ one }) => ({
  derbyname: one(derbynamesTable, {
    fields: [historyTable.derbyname],
    references: [derbynamesTable.derbyname],
  }),
}));

export const accountsTable = mysqlTable('accounts', {
  userId: int().primaryKey(),
  preferredPosition: varchar({ length: 24 }),
  sharePosition: boolean().notNull().default(false),
  createdAt: timestamp().notNull().defaultNow(),
});

export const sessionsTable = mysqlTable('sessions', {
  digest: varchar({ length: 64 }).primaryKey(),
  userId: int().notNull(),
  expiresAt: timestamp().notNull(),
}, (table) => [index('sessions_user_idx').on(table.userId)]);

export const emailLinksTable = mysqlTable('email_links', {
  digest: varchar({ length: 64 }).primaryKey(),
  email: varchar({ length: 255 }).notNull(),
  purpose: varchar({ length: 24 }).notNull(),
  subject: varchar({ length: 64 }),
  createdAt: timestamp().notNull().defaultNow(),
  expiresAt: timestamp().notNull(),
}, (table) => [index('email_links_rate_idx').on(table.email, table.purpose, table.createdAt)]);

export const adminAuditTable = mysqlTable('admin_audit', {
  id: int().primaryKey().autoincrement(),
  actorId: int().notNull(),
  operation: varchar({ length: 100 }).notNull(),
  affectedCount: int().notNull(),
  createdAt: timestamp().notNull().defaultNow(),
});

export const contactsTable = mysqlTable('contacts', {
  id: varchar({ length: 36 }).primaryKey(),
  email: varchar({ length: 255 }).notNull(),
  category: varchar({ length: 24 }).notNull(),
  subject: varchar({ length: 200 }).notNull(),
  message: text().notNull(),
  status: varchar({ length: 24 }).notNull().default('new'),
  verifiedAt: timestamp(),
  createdAt: timestamp().notNull().defaultNow(),
  updatedAt: timestamp().notNull().defaultNow().onUpdateNow(),
}, (table) => [index('contact_email_idx').on(table.email, table.createdAt)]);

export const contactRepliesTable = mysqlTable('contact_replies', {
  id: varchar({ length: 36 }).primaryKey(),
  contactId: varchar({ length: 36 }).notNull(),
  actorId: int().notNull(),
  message: text().notNull(),
  status: varchar({ length: 24 }).notNull(),
  createdAt: timestamp().notNull().defaultNow(),
}, (table) => [index('replies_contact_idx').on(table.contactId)]);

export const privacyExportsTable = mysqlTable('privacy_exports', {
  digest: varchar({ length: 64 }).primaryKey(),
  contactId: varchar({ length: 36 }).notNull(),
  archive: mediumtext().notNull(),
  expiresAt: timestamp().notNull(),
}, (table) => [index('export_contact_idx').on(table.contactId)]);

// The restore process deliberately preserves this table across restores.
export const privacyErasuresTable = mysqlTable('privacy_erasures', {
  subjectDigest: varchar({ length: 64 }).primaryKey(),
  erasedAt: timestamp({ fsp: 3 }).notNull(),
});

export const lineupTable = mysqlTable('lineups', {
  userId: int().primaryKey(),
  revision: int().notNull(),
  mutationId: varchar({ length: 36 }).notNull(),
  state: json().notNull(),
  updatedAt: timestamp().notNull().defaultNow().onUpdateNow(),
});

export const lineupResultsTable = mysqlTable('lineup_results', {
  userId: int().notNull(),
  id: varchar({ length: 36 }).notNull(),
  finishedAt: timestamp().notNull(),
  rotations: int().notNull(),
  penalties: int().notNull(),
  details: json(),
}, (table) => [primaryKey({ columns: [table.userId, table.id] })]);

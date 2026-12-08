/**
 * Google Calendar on the connector framework: read-only calendar events for
 * one chosen calendar → a handful of `gcal_` Facts. Write scope
 * (`calendar.events`) is available after the user opts into write access so
 * flows can later create events; sync itself stays read-only.
 *
 * See docs/connectors.md.
 */
import {
  dayEndExclusiveUtc,
  dayStartUtc,
  isCalendarId,
  listCalendars,
  listEvents,
  NO_CALENDAR_ACCESS,
  readableCalendars,
  type CalendarClient,
  type CalendarListEntry,
} from "@/lib/connectors/adapters/google-calendar/api";
import { buildCalendarFacts } from "@/lib/connectors/adapters/google-calendar/facts";
import { rangeDays } from "@/lib/connectors/adapters/search-console/adapter";
import { ConnectorError, toConnectorError } from "@/lib/connectors/errors";
import type {
  ConnectorAdapter,
  ConnectorContext,
  ConnectorDefaults,
} from "@/lib/connectors/types";

export const GOOGLE_CALENDAR_KEY = "google-calendar";
export const CALENDAR_READONLY_SCOPE =
  "https://www.googleapis.com/auth/calendar.readonly";
/** Create/update events — only requested when write access is enabled. */
export const CALENDAR_EVENTS_SCOPE =
  "https://www.googleapis.com/auth/calendar.events";

const GOOGLE_AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_REVOKE_URL = "https://oauth2.googleapis.com/revoke";

export const CHOOSE_CALENDAR = "Choose a Google Calendar";
const CHOOSE_WINDOW = "Choose a date range of 7, 28 or 90 days";

const DEFAULTS: ConnectorDefaults = {
  scheduleCron: "0 6 * * *",
  scheduleTimezone: "UTC",
  staleAfterMs: 36 * 60 * 60 * 1000,
  syncWindowDays: 28,
  windowOptions: [7, 28, 90],
  expectedDataLagDays: 0, // Calendar is live
};

function selectedCalendar(config: Record<string, unknown>): string {
  return typeof config.calendarId === "string" ? config.calendarId.trim() : "";
}

function selectedWindow(config: Record<string, unknown>): number {
  const days = Number(config.windowDays);
  return DEFAULTS.windowOptions!.includes(days) ? days : DEFAULTS.syncWindowDays;
}

function calendarLabel(c: CalendarListEntry): string {
  const name = c.summary?.trim() || c.id;
  return c.primary ? `${name} (primary)` : name;
}

async function requireCalendar(
  ctx: CalendarClient,
  calendarId: string,
): Promise<CalendarListEntry> {
  const found = isCalendarId(calendarId)
    ? readableCalendars(await listCalendars(ctx)).find((c) => c.id === calendarId)
    : undefined;
  if (!found) {
    throw new ConnectorError("config", {
      safeMessage: NO_CALENDAR_ACCESS,
      detail: "Selected calendar is not in calendarList",
    });
  }
  return found;
}

export function createGoogleCalendarConnector(): ConnectorAdapter {
  return {
    key: GOOGLE_CALENDAR_KEY,
    name: "Google Calendar",
    description:
      "Read event counts, busy hours and upcoming events for one calendar as Facts. Optional write access can create events for AI meetings.",
    factKeyPrefix: "gcal_",

    auth: {
      kind: "oauth2",
      authorizeUrl: GOOGLE_AUTHORIZE_URL,
      tokenUrl: GOOGLE_TOKEN_URL,
      revokeUrl: GOOGLE_REVOKE_URL,
      clientEnv: { id: "GOOGLE_CLIENT_ID", secret: "GOOGLE_CLIENT_SECRET" },
      scopes: {
        read: [CALENDAR_READONLY_SCOPE],
        write: [CALENDAR_EVENTS_SCOPE],
      },
      authorizeParams: { access_type: "offline", prompt: "consent" },
      async describeAccount({ accessToken, fetch }) {
        const n = readableCalendars(
          await listCalendars({ getAccessToken: async () => accessToken, fetch }),
        ).length;
        return {
          id: GOOGLE_CALENDAR_KEY,
          label: `Google account · ${n} Calendar ${n === 1 ? "calendar" : "calendars"}`,
        };
      },
    },

    defaults: DEFAULTS,

    settings: {
      async describe(ctx) {
        const calendars = readableCalendars(await listCalendars(ctx));
        const calendarId = selectedCalendar(ctx.config);
        return [
          {
            name: "calendarId",
            label: "Calendar",
            help: calendars.length
              ? "The calendar to read for events and busy time."
              : "No calendars found for this Google account.",
            kind: "select",
            required: true,
            value: calendars.some((c) => c.id === calendarId) ? calendarId : "",
            options: calendars.map((c) => ({
              value: c.id,
              label: calendarLabel(c),
            })),
          },
          {
            name: "windowDays",
            label: "Date range",
            help: "Rolling window of events to sync into Facts.",
            kind: "select",
            required: true,
            value: String(selectedWindow(ctx.config)),
            options: DEFAULTS.windowOptions!.map((d) => ({
              value: String(d),
              label: `Last ${d} days`,
            })),
          },
        ];
      },

      async validate(ctx, input) {
        const calendarId = (input.calendarId ?? "").trim();
        if (!calendarId) {
          throw new ConnectorError("config", { safeMessage: CHOOSE_CALENDAR });
        }
        const windowDays = Number(input.windowDays ?? DEFAULTS.syncWindowDays);
        if (!DEFAULTS.windowOptions!.includes(windowDays)) {
          throw new ConnectorError("config", { safeMessage: CHOOSE_WINDOW });
        }
        const found = await requireCalendar(ctx, calendarId);
        return {
          calendarId,
          calendarName: found.summary || calendarId,
          windowDays,
        };
      },
    },

    async test(ctx) {
      try {
        await listCalendars(ctx);
        return { ok: true };
      } catch (raw) {
        const error = toConnectorError(raw);
        return { ok: false, error: { code: error.code, message: error.safeMessage } };
      }
    },

    async sync(ctx: ConnectorContext, { range, signal }) {
      // Read-only: never calls ctx.assertWrite().
      const calendarId = selectedCalendar(ctx.config);
      if (!calendarId) {
        throw new ConnectorError("config", { safeMessage: CHOOSE_CALENDAR });
      }
      const found = await requireCalendar(ctx, calendarId);
      if (signal.aborted) {
        throw new ConnectorError("transient", { detail: "Sync cancelled" });
      }

      const events = await listEvents(ctx, calendarId, {
        timeMin: dayStartUtc(range.start),
        timeMax: dayEndExclusiveUtc(range.end),
      });

      const windowDays = rangeDays(range);
      return {
        facts: buildCalendarFacts({
          calendarId,
          calendarName: found.summary || calendarId,
          range,
          windowDays,
          events,
        }),
        tags: {
          calendar_id: calendarId.slice(0, 200),
          window_days: String(windowDays),
        },
        dataThrough: range.end,
      };
    },
  };
}

export const googleCalendarConnector = createGoogleCalendarConnector();

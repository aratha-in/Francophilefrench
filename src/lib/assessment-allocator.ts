import { minutesToTimeString, timeStringToMinutes } from "./assessment-dates";
import { AdminSettingsRecord, AssessmentError } from "./assessment-types";

export interface AllocatedSlot {
  registrationId: string;
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  stationNumber: number;
}

export interface AllocationCapacitySummary {
  totalWindowMinutes: number;
  slotsPerStation: number;
  totalAvailableSlots: number;
}

export interface ExistingSlotAssignment {
  registrationId: string;
  startTime: string;
  endTime: string;
  stationNumber: number;
}

/**
 * Calculates how many non-overlapping slots fit within [startTime, endTime]
 * given duration, buffer between assessments, and number of parallel stations.
 */
export function computeSlotCapacity(params: {
  startTime: string;
  endTime: string;
  assessmentDuration: number;
  bufferDuration: number;
  numberOfStations: number;
}): AllocationCapacitySummary {
  const startMin = timeStringToMinutes(params.startTime);
  const endMin = timeStringToMinutes(params.endTime);

  if (startMin === null || endMin === null || endMin <= startMin) {
    throw new AssessmentError(
      "INVALID_WINDOW",
      "Examination end time must be after start time (HH:mm format).",
      400
    );
  }

  const duration = Math.floor(params.assessmentDuration);
  const buffer = Math.floor(params.bufferDuration);
  const stations = Math.floor(params.numberOfStations);

  if (duration < 5 || duration > 180) {
    throw new AssessmentError(
      "INVALID_DURATION",
      "Assessment duration must be between 5 and 180 minutes.",
      400
    );
  }
  if (buffer < 0 || buffer > 60) {
    throw new AssessmentError(
      "INVALID_BUFFER",
      "Buffer duration must be between 0 and 60 minutes.",
      400
    );
  }
  if (stations < 1 || stations > 20) {
    throw new AssessmentError(
      "INVALID_STATIONS",
      "Number of examiners/stations must be between 1 and 20.",
      400
    );
  }

  const totalWindowMinutes = endMin - startMin;
  let slotsPerStation = 0;
  let cursor = startMin;
  while (cursor + duration <= endMin) {
    slotsPerStation += 1;
    cursor += duration + buffer;
  }

  return {
    totalWindowMinutes,
    slotsPerStation,
    totalAvailableSlots: slotsPerStation * stations,
  };
}

/**
 * Generates non-overlapping time slots for ordered confirmed registration IDs.
 * Never silently overbooks or overlaps two candidates on the same examiner/station.
 */
export function generateTimeAllocations(params: {
  registrationIds: string[];
  settings: Pick<
    AdminSettingsRecord,
    | "assessment_duration"
    | "buffer_duration"
    | "number_of_stations"
    | "allocation_strategy"
  >;
  sessionStartTime: string;
  sessionEndTime: string;
}): AllocatedSlot[] {
  const { registrationIds, settings, sessionStartTime, sessionEndTime } = params;

  if (registrationIds.length === 0) {
    return [];
  }

  const capacity = computeSlotCapacity({
    startTime: sessionStartTime,
    endTime: sessionEndTime,
    assessmentDuration: settings.assessment_duration,
    bufferDuration: settings.buffer_duration,
    numberOfStations: settings.number_of_stations,
  });

  if (registrationIds.length > capacity.totalAvailableSlots) {
    throw new AssessmentError(
      "INSUFFICIENT_SLOT_CAPACITY",
      `Cannot allocate ${registrationIds.length} candidates inside ${sessionStartTime}–${sessionEndTime} with ${settings.assessment_duration} min assessments, ${settings.buffer_duration} min buffer, and ${settings.number_of_stations} station(s). Maximum safe slots: ${capacity.totalAvailableSlots}. Reduce assessment duration/buffer or add parallel examiner stations in Settings.`,
      400
    );
  }

  const startMin = timeStringToMinutes(sessionStartTime)!;
  const duration = Math.floor(settings.assessment_duration);
  const buffer = Math.floor(settings.buffer_duration);
  const stations = Math.floor(settings.number_of_stations);

  const orderedSlots: Array<{ startMin: number; endMin: number; stationNumber: number }> = [];

  if (settings.allocation_strategy === "parallel") {
    // Round-robin across stations per time wave (e.g., 12:00 S1, 12:00 S2, 12:30 S1, 12:30 S2)
    for (let slotIdx = 0; slotIdx < capacity.slotsPerStation; slotIdx++) {
      const slotStart = startMin + slotIdx * (duration + buffer);
      const slotEnd = slotStart + duration;
      for (let station = 1; station <= stations; station++) {
        orderedSlots.push({ startMin: slotStart, endMin: slotEnd, stationNumber: station });
      }
    }
  } else {
    // Sequential allocation: fill Station 1 chronologically, then Station 2, etc.
    for (let station = 1; station <= stations; station++) {
      for (let slotIdx = 0; slotIdx < capacity.slotsPerStation; slotIdx++) {
        const slotStart = startMin + slotIdx * (duration + buffer);
        const slotEnd = slotStart + duration;
        orderedSlots.push({ startMin: slotStart, endMin: slotEnd, stationNumber: station });
      }
    }
  }

  const allocations: AllocatedSlot[] = registrationIds.map((registrationId, index) => {
    const slot = orderedSlots[index];
    return {
      registrationId,
      startTime: minutesToTimeString(slot.startMin),
      endTime: minutesToTimeString(slot.endMin),
      stationNumber: slot.stationNumber,
    };
  });

  // Final safety invariant check: ensure zero overlaps per station
  assertNoOverlaps(allocations);
  return allocations;
}

export function assertNoOverlaps(
  assignments: Array<{
    registrationId: string;
    startTime: string;
    endTime: string;
    stationNumber: number;
  }>
): void {
  const byStation = new Map<number, Array<{ id: string; start: number; end: number }>>();

  for (const item of assignments) {
    const start = timeStringToMinutes(item.startTime);
    const end = timeStringToMinutes(item.endTime);
    if (start === null || end === null || end <= start) {
      throw new AssessmentError(
        "INVALID_SLOT_TIME",
        `Invalid time slot ${item.startTime} – ${item.endTime}.`,
        400
      );
    }
    const list = byStation.get(item.stationNumber) ?? [];
    list.push({ id: item.registrationId, start, end });
    byStation.set(item.stationNumber, list);
  }

  for (const [station, list] of byStation.entries()) {
    list.sort((a, b) => a.start - b.start);
    for (let i = 1; i < list.length; i++) {
      if (list[i].start < list[i - 1].end) {
        throw new AssessmentError(
          "SLOT_OVERLAP",
          `Overlapping appointment detected on Station ${station} between ${minutesToTimeString(list[i - 1].start)}–${minutesToTimeString(list[i - 1].end)} and ${minutesToTimeString(list[i].start)}–${minutesToTimeString(list[i].end)}.`,
          409
        );
      }
    }
  }
}

export function validateManualSlot(params: {
  registrationId: string;
  startTime: string;
  endTime: string;
  stationNumber: number;
  sessionStartTime: string;
  sessionEndTime: string;
  others: ExistingSlotAssignment[];
}): void {
  const start = timeStringToMinutes(params.startTime);
  const end = timeStringToMinutes(params.endTime);
  const winStart = timeStringToMinutes(params.sessionStartTime);
  const winEnd = timeStringToMinutes(params.sessionEndTime);

  if (start === null || end === null || end <= start) {
    throw new AssessmentError(
      "INVALID_SLOT_TIME",
      "Slot end time must be after slot start time.",
      400
    );
  }
  if (winStart !== null && winEnd !== null && (start < winStart || end > winEnd)) {
    throw new AssessmentError(
      "SLOT_OUTSIDE_WINDOW",
      `Allocated slot must stay inside the session window (${params.sessionStartTime} – ${params.sessionEndTime}).`,
      400
    );
  }
  if (!Number.isInteger(params.stationNumber) || params.stationNumber < 1) {
    throw new AssessmentError(
      "INVALID_STATION",
      "Station number must be a positive integer.",
      400
    );
  }

  const combined = [
    ...params.others.filter((o) => o.registrationId !== params.registrationId),
    {
      registrationId: params.registrationId,
      startTime: params.startTime,
      endTime: params.endTime,
      stationNumber: params.stationNumber,
    },
  ];
  assertNoOverlaps(combined);
}

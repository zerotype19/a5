import { LOCATIONS } from "../../../config/locations.ts";
import { ZIP_TOWNS } from "./zip-towns.ts";

const byId = new Map(LOCATIONS.map(town => [town.id, town]));

/** Form defaults only. Eligibility and assignment always use the saved location. */
export function leadTownOptions(postalCode: string | null, savedId: string | null) {
  const zip = postalCode?.trim().match(/^(\d{5})(?:-\d{4})?$/)?.[1];
  const match = zip ? ZIP_TOWNS[zip] : undefined;
  const towns = match?.ids.map(id => byId.get(id)).filter(town => town !== undefined) ?? [];
  return {
    towns,
    selectedId: savedId ?? match?.suggestion ?? "",
    shared: match?.shared ?? false,
  };
}

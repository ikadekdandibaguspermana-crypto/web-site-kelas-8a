# Draft Firestore Rules test matrix

Use Firebase Rules Playground or the Emulator Suite with the draft in `firestore.rules.draft`. Do not publish until all expected results pass.

## Mock identities

- Admin: `role=admin`, `accountId=admin:wiarsayana`.
- Guru piket: `role=guru`, `assignedClasses` contains all 30 class IDs.
- Wali kelas 8A: `role=guru`, `assignedClasses=[8A]`.
- Murid 8A: `role=student`, `classId=8A`, `studentId` points to an active `students/{studentId}` record with the matching `classId` and `name`.
- Murid 8B: same shape with `classId=8B`.
- Unauthenticated: no auth token.

## Expected checks

| Request | Expected |
| --- | --- |
| Unauthenticated read/write `absensi/8A_2026-10-20` | Deny |
| Any browser client reads or writes `absensi` directly | Deny; all attendance access uses the session-checked Netlify Function |
| Admin reads `attendanceLive` constrained to one class and date | Allow; used for live attendance display |
| Wali 8A reads `attendanceLive` for 8A | Allow |
| Wali 8A reads `attendanceLive` for 8B | Deny |
| Murid reads any `attendanceLive` document | Deny; status changes are returned only through the own-status API |
| Admin requests attendance for any valid class through `class-data` | Allow; full class response |
| Wali 8A requests attendance for 8A through `class-data` | Allow; read-only full class response |
| Wali 8A requests attendance for 8B through `class-data` | Deny |
| Murid 8A requests attendance for 8A through `class-data` | Allow; response contains only their own status |
| Murid 8A requests or changes another student's status through `class-data` | Deny |
| Teacher attempts to update attendance through `class-data` | Deny; teachers are read-only |
| Murid 8A read/write their own class-scoped izin/sakit detail | Allow |
| Murid 8A read/write another student's or 8B detail | Deny |
| Wali 8A read 8A detail; write that detail | Allow / Deny |
| Wali 8A read 8B detail | Deny |
| Non-Admin query notifications with `classId == 8A` and `createdAtMs >= cutoff` | Allow for assigned/same class |
| Non-Admin query notifications without a class filter | Deny |
| Admin query notifications across classes | Allow |
| Murid creates notification for own class/name with valid fields and server timestamp | Allow |
| Murid creates notification for another class/name | Deny |
| Student/guru reads `pengumuman`, `agenda`, or `jadwal` for assigned class | Allow |
| Student/guru directly writes `pengumuman`, `agenda`, or `jadwal` | Deny; Admin SDK Netlify Functions handle writes |
| Any direct client access to `piket` | Deny until a page actively uses `piket.js` and its access model is audited |
| Any direct client access to `students`, `teachers`, `liveLocationPrivate`, or `geofenceConfig` | Deny; current code uses Admin SDK functions |

## Publish blockers

- `destinations`, `bookings`, `jurnalMengajar`, legacy `liveLocation`, and old `settings/geofence` have no code references other than README documentation. A `piket.js` client script exists, but no HTML page loads it. Current server code reads `geofenceConfig/school` and writes `liveLocationPrivate` through Netlify Functions using the Admin SDK. This draft leaves the unused collections without direct browser access. The Admin SDK bypasses Firestore Rules, so the Netlify Functions remain the authorized access path for `geofenceConfig` and `liveLocationPrivate`.
- Existing legacy izin/sakit detail IDs do not contain a class ID. Only Admin can access those legacy documents in this draft; new class-scoped details remain available to assigned teachers and their own student.
- Admin SDK calls bypass Firestore Rules. Keep validating signed sessions and roles inside Netlify Functions.

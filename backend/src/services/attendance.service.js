'use strict';
// Attendance (design class: AttendanceService).
// Phase 3 «transitional»: only the legacy "present at end" query. The policy-based computation
// (AttendancePolicy strategies, domain classes in src/domain/attendance) is wired in Phase 9.
class AttendanceService {
  #attendanceRepo;

  constructor({ attendanceRepo }) {
    this.#attendanceRepo = attendanceRepo;
  }

  getLegacyAttendance() {
    return this.#attendanceRepo.findPresentAtEndOfLatestSession();
  }
}

module.exports = { AttendanceService };

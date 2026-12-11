async function resolveSchoolProfileByNpsn() {
  const ctx = resolveActiveSchoolContext();
  ACTIVE_NPSN = ctx.npsn;
  ACTIVE_SCHOOL_ID = ctx.sekolahId;

  if (!ACTIVE_NPSN && ACTIVE_SCHOOL_ID && navigator.onLine) {
    const { data: byId } = await supabaseClient
      .from("sekolah")
      .select("id, npsn, nama_sekolah, jenjang")
      .eq("id", ACTIVE_SCHOOL_ID)
      .maybeSingle();

    if (byId && byId.npsn) {
      ACTIVE_NPSN = String(byId.npsn).trim();
      ACTIVE_SCHOOL_ID = String(byId.id).trim();
      localStorage.setItem("SCHOOL_NPSN", ACTIVE_NPSN);
      localStorage.setItem("EDUMARKET_NPSN", ACTIVE_NPSN);
      localStorage.setItem("SCHOOL_ID", ACTIVE_SCHOOL_ID);
      localStorage.setItem("EDUMARKET_SCHOOL_ID", ACTIVE_SCHOOL_ID);
      if (byId.nama_sekolah) {
        localStorage.setItem("SCHOOL_NAME", byId.nama_sekolah);
        localStorage.setItem("EDUMARKET_SCHOOL_NAME", byId.nama_sekolah);
      }
    }
  }

  return {
    npsn: ACTIVE_NPSN,
    sekolahId: ACTIVE_SCHOOL_ID
  };
}

function normalizeStatusKehadiranCheck(rawStatus) {
  const clean = String(rawStatus || "").trim().toLowerCase();
  if (clean === "terlambat" || clean === "telat") return "Terlambat";
  if (clean === "izin" || clean === "i") return "Izin";
  if (clean === "sakit" || clean === "s") return "Sakit";
  if (clean === "alpha" || clean === "alpa" || clean === "a") return "Alpha";
  return "Hadir";
}

async function autoDownloadMasterStudents(targetDateStr) {
  if (!navigator.onLine) {
    if (typeof loadLocalHistoryToMemory === "function") loadLocalHistoryToMemory();
    return;
  }

  const schoolCtx = await resolveSchoolProfileByNpsn();
  if (!schoolCtx.npsn) {
    if (typeof loadLocalHistoryToMemory === "function") loadLocalHistoryToMemory();
    return;
  }

  if (!targetDateStr) {
    const d = new Date();
    const realToday = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const monDate = document.getElementById("monitoring-date-filter") ? document.getElementById("monitoring-date-filter").value : "";
    const dashDate = document.getElementById("dashboard-date-filter") ? document.getElementById("dashboard-date-filter").value : "";
    targetDateStr = formatCleanDateLocal(monDate || dashDate || realToday);
  } else {
    targetDateStr = formatCleanDateLocal(targetDateStr);
  }

  try {
    // Hemat kuota: pilih kolom spesifik & filter langsung berdasarkan npsn aktif
    const { data: studentsData } = await supabaseClient
      .from("siswa")
      .select("id, id_siswa, nisn, nama_lengkap, nama, kelas, ttl, status, active, npsn")
      .eq("npsn", schoolCtx.npsn);

    const { data: allAttendanceData } = await supabaseClient
      .from("absensi_harian")
      .select("id, log_id, tanggal, siswa_id, id_siswa, nama, kelas, jam_pagi, status_pagi, jam_siang, status_siang, status_akhir, status_kehadiran, npsn")
      .eq("npsn", schoolCtx.npsn);

    const { data: tlData } = await supabaseClient
      .from("tindak_lanjut")
      .select("id_siswa, tanggal, catatan, kategori, npsn")
      .eq("npsn", schoolCtx.npsn);

    const { data: timeData } = await supabaseClient
      .from("pengaturan_waktu")
      .select("kunci_waktu, nilai, npsn")
      .eq("npsn", schoolCtx.npsn);

    if (timeData && Array.isArray(timeData) && timeData.length > 0) {
      const timeObj = {};
      timeData.forEach((t) => {
        const k = t.kunci_waktu || t.KUNCI_WAKTU;
        const v = t.nilai || t.NILAI;
        if (k) timeObj[k] = v;
      });
      if (typeof applyTimeSettingsFromCloud === "function") {
        applyTimeSettingsFromCloud(timeObj);
      }
    }

    const { data: configData } = await supabaseClient
      .from("pengaturan")
      .select("kunci, nilai, npsn")
      .eq("npsn", schoolCtx.npsn);

    if (configData && Array.isArray(configData) && configData.length > 0) {
      const cfgMap = {};
      configData.forEach((c) => {
        const k = c.kunci || c.KUNCI;
        const v = c.nilai || c.NILAI;
        if (k) cfgMap[k] = v;
      });

      const schoolName = cfgMap.SCHOOL_NAME || localStorage.getItem("SCHOOL_NAME") || "";
      const academicYear = cfgMap.ACADEMIC_YEAR || localStorage.getItem("ACADEMIC_YEAR") || "2026/2027";
      const principalName = cfgMap.PRINCIPAL_NAME || localStorage.getItem("PRINCIPAL_NAME") || "";
      const principalNip = cfgMap.PRINCIPAL_NIP || localStorage.getItem("PRINCIPAL_NIP") || "";

      if (schoolName) {
        localStorage.setItem("SCHOOL_NAME", schoolName);
        localStorage.setItem("ACADEMIC_YEAR", academicYear);
        localStorage.setItem("PRINCIPAL_NAME", principalName);
        localStorage.setItem("PRINCIPAL_NIP", principalNip);

        const headerEl = document.getElementById("app-header-school-name");
        const nameInput = document.getElementById("input-school-name");
        const yearInput = document.getElementById("input-academic-year");
        const prinNameInput = document.getElementById("input-principal-name");
        const prinNipInput = document.getElementById("input-principal-nip");

        if (headerEl) headerEl.innerText = `${schoolName} (${academicYear})`;
        if (nameInput) nameInput.value = schoolName;
        if (yearInput) yearInput.value = academicYear;
        if (prinNameInput) prinNameInput.value = principalName;
        if (prinNipInput) prinNipInput.value = principalNip;
      }
    }

    if (studentsData && Array.isArray(studentsData)) {
      const normalizedStudents = studentsData
        .map((s) => {
          const id = s.id_siswa || s.id || "";
          const nisnVal = s.nisn || "-";
          const namaVal = s.nama_lengkap || s.nama || "";
          const kelasVal = s.kelas || "";
          const ttlVal = s.ttl || "-";
          const statusVal = s.status;
          let activeBool = true;

          if (statusVal !== undefined && statusVal !== null) {
            activeBool = statusVal === "Aktif" || statusVal === true || String(statusVal).toLowerCase() === "true";
          } else if (s.active !== undefined) {
            activeBool = parseBool(s.active, true);
          }

          return {
            db_id: s.id || null,
            npsn: s.npsn || schoolCtx.npsn,
            id_siswa: String(id).trim(),
            nisn: String(nisnVal).trim(),
            nama: String(namaVal).trim(),
            kelas: String(kelasVal).trim(),
            ttl: String(ttlVal).trim(),
            active: activeBool
          };
        })
        .filter((s) => s.id_siswa);

      if (db) {
        const tx = db.transaction("students", "readwrite");
        const store = tx.objectStore("students");
        store.clear();
        normalizedStudents.forEach((s) => store.put(s));
        tx.oncomplete = () => {
          if (typeof loadStudentsView === "function") loadStudentsView();
        };
      }
    }

    if (allAttendanceData && Array.isArray(allAttendanceData)) {
      const normalizedHistory = allAttendanceData.map((a) => {
        const tgl = formatCleanDateLocal(a.tanggal);
        const idS = a.id_siswa || a.siswa_id || "";
        const logId = a.log_id || `${schoolCtx.npsn}_${tgl}_${idS}`;
        const stAkhir = a.status_akhir || a.status_kehadiran || "HADIR";

        return {
          queue_id: String(logId),
          npsn: a.npsn || schoolCtx.npsn,
          tanggal: tgl,
          id_siswa: String(idS).trim(),
          nama: a.nama || "",
          kelas: a.kelas || "",
          jam_pagi: a.jam_pagi || "",
          status_pagi: a.status_pagi || "",
          jam_siang: a.jam_siang || "",
          status_siang: a.status_siang || "",
          status_akhir: String(stAkhir).toUpperCase(),
          status_presensi: String(stAkhir).toUpperCase()
        };
      });

      fetchedAttendanceHistory = normalizedHistory;
      fetchedTodayAttendance = normalizedHistory.filter((r) => r.tanggal === targetDateStr);
    } else {
      fetchedAttendanceHistory = [];
      fetchedTodayAttendance = [];
    }

    if (tlData && Array.isArray(tlData)) {
      const cloudTLStore = {};
      tlData.forEach((row) => {
        const idS = String(row.id_siswa || "").trim();
        if (idS) {
          cloudTLStore[idS] = {
            tanggal: row.tanggal || "",
            catatan: row.catatan || "",
            kategori: row.kategori || ""
          };
        }
      });
      localStorage.setItem("TL_STATUS_STORE", JSON.stringify(cloudTLStore));
    }

    if (typeof updateMonitoringDashboard === "function") updateMonitoringDashboard();
    if (typeof renderDashboardView === "function") renderDashboardView();
  } catch (e) {
    console.error("Gagal memuat data dari Server:", e);
    if (typeof loadLocalHistoryToMemory === "function") loadLocalHistoryToMemory();
  }
}

async function triggerManualSync() {
  if (!navigator.onLine) {
    alert("Perangkat sedang Offline. Pastikan koneksi internet terhubung untuk mengirim antrean!");
    return;
  }

  const btnSync = document.getElementById("btn-manual-sync");
  const originalHTML = btnSync ? btnSync.innerHTML : "";

  if (btnSync) {
    btnSync.disabled = true;
    btnSync.innerHTML = `<i class="fa-solid fa-spinner fa-spin text-[10px]"></i><span>Mengirim...</span>`;
  }

  await syncQueueToGAS();

  if (btnSync) {
    btnSync.disabled = false;
    btnSync.innerHTML = originalHTML;
  }
}

async function syncQueueToGAS() {
  const queueData = await getAllQueueFromDB();
  const infoEl = document.getElementById("sync-info-text");
  if (queueData.length === 0) {
    if (infoEl) infoEl.innerText = "Antrean kosong (semua data tersimpan).";
    return;
  }

  const schoolCtx = await resolveSchoolProfileByNpsn();
  if (!schoolCtx.npsn) {
    alert("NPSN sekolah aktif belum terbaca. Buka aplikasi dari Portal Sekolah atau lengkapi NPSN.");
    return;
  }

  try {
    const payload = queueData
      .map((q) => {
        const npsnItem = String(q.npsn || schoolCtx.npsn || "").trim();
        const idSiswaItem = String(q.id_siswa || "").trim();
        const tglItem = formatCleanDateLocal(q.tanggal);
        if (!npsnItem || !idSiswaItem || !tglItem) return null;

        const statusVal = String(q.status_akhir || q.status_presensi || "HADIR").toUpperCase();
        return {
          log_id: `${npsnItem}_${tglItem}_${idSiswaItem}`,
          npsn: npsnItem,
          sekolah_id: q.sekolah_id || schoolCtx.sekolahId || null,
          tanggal: tglItem,
          id_siswa: idSiswaItem,
          nama: q.nama || "",
          kelas: q.kelas || "",
          jam_pagi: q.jam_pagi || (q.sesi === "PAGI" ? q.jam : null),
          status_pagi: q.status_pagi || (q.sesi === "PAGI" ? q.status_presensi : null),
          jam_siang: q.jam_siang || (q.sesi === "SIANG" ? q.jam : null),
          status_siang: q.status_siang || (q.sesi === "SIANG" ? q.status_presensi : null),
          status_akhir: statusVal,
          status_kehadiran: normalizeStatusKehadiranCheck(statusVal)
        };
      })
      .filter(Boolean);

    if (payload.length === 0) {
      alert("Data antrean tidak memiliki NPSN, ID Siswa, atau Tanggal yang valid.");
      return;
    }

    const { error } = await supabaseClient
      .from("absensi_harian")
      .upsert(payload, { onConflict: "npsn,id_siswa,tanggal" });

    if (!error) {
      const tx = db.transaction("attendance_queue", "readwrite");
      const store = tx.objectStore("attendance_queue");
      queueData.forEach((q) => store.delete(q.queue_id));

      tx.oncomplete = () => {
        updateQueueCountUI();
        if (infoEl) infoEl.innerText = "Berhasil terkirim ke Server!";
      };
    } else {
      console.error("Server Error:", error);
      alert("Gagal mengirim ke Server: " + error.message);
      if (infoEl) infoEl.innerText = "Gagal sinkron. Cek RLS / Koneksi.";
    }
  } catch (e) {
    console.error("Gagal sinkron ke Server:", e);
    alert("Terjadi kesalahan saat pengiriman data.");
  }
}

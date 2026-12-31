const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
let ALL_SECTIONS = [];
let SELECTED_CODES = new Set();
let GENERATED_ROUTINES = [];
let ACTIVE_ROUTINE_IDX = 0;

async function init() {
  const res = await fetch("./courses.json");
  ALL_SECTIONS = await res.json();
  renderCourseList();
  document.getElementById("statusBox").className = "ok";
  document.getElementById("statusBox").textContent = `Loaded ${ALL_SECTIONS.length} sections. Select courses to plan.`;
}

function getUniqueCourses(filterText = "") {
  const q = filterText.trim().toLowerCase();
  const map = new Map();
  for (const s of ALL_SECTIONS) {
    if (!map.has(s.code)) map.set(s.code, s.title);
  }
  return [...map.entries()]
    .filter(([code, title]) => !q || code.toLowerCase().includes(q) || title.toLowerCase().includes(q))
    .sort((a, b) => a[0].localeCompare(b[0]));
}

function renderCourseList() {
  const q = document.getElementById("searchInput").value;
  const items = getUniqueCourses(q);
  const box = document.getElementById("courseList");
  box.innerHTML = items.map(([code, title]) => `
    <label class="course-item" style="display:block;">
      <input type="checkbox" data-code="${code}" ${SELECTED_CODES.has(code) ? "checked" : ""} />
      <strong>${code}</strong> - ${title}
    </label>
  `).join("");

  box.querySelectorAll("input[type=checkbox]").forEach(cb => {
    cb.addEventListener("change", () => {
      const code = cb.dataset.code;
      if (cb.checked) SELECTED_CODES.add(code);
      else SELECTED_CODES.delete(code);
      document.getElementById("selectedCount").textContent = SELECTED_CODES.size;
    });
  });
}

function hasClash(combo) {
  const flat = [];
  for (const sec of combo) {
    for (const sl of sec.slots) flat.push({ code: sec.code, section: sec.section, slot: sl });
  }
  const clashes = [];
  for (let i = 0; i < flat.length; i++) {
    for (let j = i + 1; j < flat.length; j++) {
      const a = flat[i], b = flat[j];
      if (a.code !== b.code && a.slot.day === b.slot.day) {
        if (a.slot.start < b.slot.end && b.slot.start < a.slot.end) {
          clashes.push(`${a.code}[${a.section}] vs ${b.code}[${b.section}] on ${a.slot.day} (${a.slot.time})`);
        }
      }
    }
  }
  return clashes;
}

function generateRoutines() {
  const codes = [...SELECTED_CODES];
  const mode = document.getElementById("modeSelect").value;
  const statusBox = document.getElementById("statusBox");

  if (codes.length < 2) {
    statusBox.className = "clash";
    statusBox.textContent = "Please select at least 2 courses.";
    return;
  }

  const pools = codes.map(code => {
    return ALL_SECTIONS.filter(s => {
      if (s.code !== code) return false;
      if (mode === "final") {
        return s.status.toLowerCase() === "open" && s.count < s.capacity;
      }
      return s.status.toLowerCase() !== "closed";
    });
  });

  if (pools.some(p => p.length === 0)) {
    statusBox.className = "clash";
    statusBox.textContent = "One or more selected courses have no usable sections in this mode.";
    GENERATED_ROUTINES = [];
    document.getElementById("routineView").innerHTML = "";
    return;
  }

  // বড় কম্বিনেশন এড়াতে ক্যাপ রাখা হয়েছে
  const results = [];
  const MAX_CHECKS = 50000;
  let checks = 0;

  function dfs(idx, current) {
    if (checks >= MAX_CHECKS || results.length >= 25) return;
    if (idx === pools.length) {
      if (hasClash(current).length === 0) results.push([...current]);
      return;
    }
    for (const sec of pools[idx]) {
      checks++;
      current.push(sec);
      if (hasClash(current).length === 0) dfs(idx + 1, current);
      current.pop();
      if (checks >= MAX_CHECKS || results.length >= 25) return;
    }
  }

  dfs(0, []);
  GENERATED_ROUTINES = results;
  ACTIVE_ROUTINE_IDX = 0;

  if (results.length === 0) {
    statusBox.className = "clash";
    statusBox.textContent = "No clash-free routine found (or too many section combinations). Try fewer courses or Pre-Registration mode.";
    document.getElementById("optionsBar").innerHTML = "";
    document.getElementById("routineView").innerHTML = "";
    return;
  }

  statusBox.className = "ok";
  statusBox.textContent = `Found ${results.length} clash-free routine option(s).`;
  renderOptionsBar();
  renderRoutineTable(results[0]);
}

function renderOptionsBar() {
  const bar = document.getElementById("optionsBar");
  bar.innerHTML = GENERATED_ROUTINES.map((_, i) => `
    <button class="opt-btn ${i === ACTIVE_ROUTINE_IDX ? "active" : ""}" onclick="selectOption(${i})">
      Option ${i + 1}
    </button>
  `).join("");
}

window.selectOption = function(idx) {
  ACTIVE_ROUTINE_IDX = idx;
  renderOptionsBar();
  renderRoutineTable(GENERATED_ROUTINES[idx]);
};

function renderRoutineTable(combo) {
  const rows = [];
  for (const sec of combo) {
    for (const sl of sec.slots) {
      rows.push({
        day: sl.day,
        start: sl.start,
        time: sl.time,
        course: `${sec.code} [${sec.section}]`,
        type: sl.type,
        room: sl.room,
        faculty: sec.faculty,
        status: `${sec.status} (${sec.count}/${sec.capacity})`
      });
    }
  }
  rows.sort((a, b) => (DAYS.indexOf(a.day) - DAYS.indexOf(b.day)) || (a.start - b.start));

  document.getElementById("routineView").innerHTML = `
    <table>
      <thead>
        <tr><th>Day</th><th>Time</th><th>Course</th><th>Type</th><th>Room</th><th>Faculty</th><th>Seats</th></tr>
      </thead>
      <tbody>
        ${rows.map(r => `
          <tr>
            <td>${r.day}</td><td>${r.time}</td><td>${r.course}</td>
            <td>${r.type}</td><td>${r.room}</td><td>${r.faculty}</td><td>${r.status}</td>
          </tr>
        `).join("")}
      </tbody>
    </table>
  `;
}

function downloadCSV() {
  const combo = GENERATED_ROUTINES[ACTIVE_ROUTINE_IDX];
  if (!combo) return alert("Generate a routine first.");
  const lines = ["Day,Time,Course,Section,Type,Room,Faculty,Status"];
  for (const sec of combo) {
    for (const sl of sec.slots) {
      lines.push([sl.day, sl.time, sec.code, sec.section, sl.type, sl.room, sec.faculty, sec.status]
        .map(v => `"${String(v || "").replace(/"/g, '""')}"`).join(","));
    }
  }
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `aiub_routine_option_${ACTIVE_ROUTINE_IDX + 1}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

document.getElementById("searchInput").addEventListener("input", renderCourseList);
document.getElementById("genBtn").addEventListener("click", generateRoutines);
document.getElementById("csvBtn").addEventListener("click", downloadCSV);
document.getElementById("printBtn").addEventListener("click", () => window.print());

init();
let chart;
let hicpByMonth = null;

const EUROSTAT_HICP_RO_URL =
  "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/prc_hicp_midx?geo=RO&coicop=CP00&unit=I15&lang=en";

const entriesBody = document.getElementById("entriesBody");
const addRowBtn = document.getElementById("addRowBtn");
const calculateBtn = document.getElementById("calculateBtn");
const loadExampleBtn = document.getElementById("loadExampleBtn");
const summaryEl = document.getElementById("summary");

function addRow(values = {}) {
  const tr = document.createElement("tr");
  tr.innerHTML = `
    <td><input type="month" class="month" value="${values.month || ""}" /></td>
    <td><input type="number" class="salary" min="0" step="0.01" placeholder="ex: 9000" value="${values.salary || ""}" /></td>
    <td><button type="button" class="removeBtn">Sterge</button></td>
  `;

  tr.querySelector(".removeBtn").addEventListener("click", () => {
    tr.remove();
  });

  entriesBody.appendChild(tr);
}

function parseRows() {
  const rows = Array.from(entriesBody.querySelectorAll("tr"));
  return rows.map((row) => {
    const month = row.querySelector(".month").value;
    const salary = Number(row.querySelector(".salary").value);
    return { month, salary };
  });
}

function validate(rows) {
  if (!rows.length) return "Adauga cel putin o inregistrare.";

  for (const r of rows) {
    if (!r.month) return "Fiecare rand trebuie sa aiba luna/an.";
    if (!Number.isFinite(r.salary) || r.salary <= 0) {
      return "Salariul trebuie sa fie un numar pozitiv pe fiecare rand.";
    }
  }

  const sorted = [...rows].sort((a, b) => a.month.localeCompare(b.month));
  for (let i = 0; i < rows.length; i += 1) {
    if (rows[i].month !== sorted[i].month) {
      return "Randurile trebuie introduse in ordine cronologica (de la vechi la nou).";
    }
  }
  return "";
}

async function loadRomaniaHicpByMonth() {
  if (hicpByMonth) {
    return hicpByMonth;
  }

  const response = await fetch(EUROSTAT_HICP_RO_URL);
  if (!response.ok) {
    throw new Error("Nu am putut lua datele de inflatie din Eurostat.");
  }

  const dataset = await response.json();
  const timeIndex = dataset?.dimension?.time?.category?.index;
  const values = dataset?.value;
  if (!timeIndex || !values) {
    throw new Error("Datele Eurostat au format neasteptat.");
  }

  hicpByMonth = {};
  Object.entries(timeIndex).forEach(([month, idx]) => {
    const value = values[String(idx)];
    if (typeof value === "number") {
      hicpByMonth[month] = value;
    }
  });

  return hicpByMonth;
}

async function calculate(rows) {
  const hicp = await loadRomaniaHicpByMonth();
  const labels = rows.map((r) => r.month);
  const nominalSalaries = rows.map((r) => r.salary);
  const hicpIndex = rows.map((r) => hicp[r.month]);

  const missingMonths = rows.filter((_, idx) => !Number.isFinite(hicpIndex[idx]));
  if (missingMonths.length) {
    throw new Error(
      `Nu exista date de inflatie pentru: ${missingMonths
        .map((m) => m.month)
        .join(", ")}.`
    );
  }

  const intervalInflationPct = rows.map((_, idx) => {
    if (idx === 0) {
      return 0;
    }
    return (hicpIndex[idx] / hicpIndex[idx - 1] - 1) * 100;
  });

  // Puterea de cumparare in RON reali ai primei luni introduse.
  const firstHicp = hicpIndex[0];
  const realSalaries = rows.map((r, idx) => r.salary * (firstHicp / hicpIndex[idx]));
  const cumulativeInflationPct = (hicpIndex[hicpIndex.length - 1] / firstHicp - 1) * 100;

  return {
    labels,
    nominalSalaries,
    realSalaries,
    intervalInflationPct,
    cumulativeInflationPct,
  };
}

function updateSummary(rows, result) {
  const firstNominal = result.nominalSalaries[0];
  const lastNominal = result.nominalSalaries[result.nominalSalaries.length - 1];
  const firstReal = result.realSalaries[0];
  const lastReal = result.realSalaries[result.realSalaries.length - 1];

  const nominalGrowthPct = ((lastNominal / firstNominal - 1) * 100).toFixed(2);
  const purchasingPowerPct = ((lastReal / firstReal - 1) * 100).toFixed(2);

  const message =
    Number(purchasingPowerPct) > 0
      ? "Ai crescut puterea de cumparare."
      : Number(purchasingPowerPct) < 0
        ? "Puterea de cumparare a scazut."
        : "Puterea de cumparare a ramas aproape la fel.";

  summaryEl.className = "summary";
  summaryEl.innerHTML = `
    <strong>Evolutie nominala:</strong> ${nominalGrowthPct}%<br />
    <strong>Evolutie putere de cumparare (real):</strong> ${purchasingPowerPct}%<br />
    <strong>Inflatie cumulata pe interval:</strong> ${result.cumulativeInflationPct.toFixed(2)}%<br />
    <strong>Interpretare:</strong> ${message}
  `;
}

function renderChart(result) {
  const ctx = document.getElementById("salaryChart");

  if (chart) {
    chart.destroy();
  }

  chart = new Chart(ctx, {
    type: "line",
    data: {
      labels: result.labels,
      datasets: [
        {
          label: "Salariu nominal (RON)",
          data: result.nominalSalaries,
          borderColor: "#2563eb",
          backgroundColor: "#2563eb",
          tension: 0.2,
        },
        {
          label: "Salariu real (putere de cumparare, RON baza prima luna)",
          data: result.realSalaries,
          borderColor: "#dc2626",
          backgroundColor: "#dc2626",
          tension: 0.2,
        },
        {
          label: "Inflatie % interval (axa dreapta)",
          data: result.intervalInflationPct,
          borderColor: "#059669",
          backgroundColor: "#059669",
          borderDash: [6, 4],
          tension: 0.2,
          yAxisID: "y2",
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: {
        mode: "index",
        intersect: false,
      },
      scales: {
        y: {
          beginAtZero: false,
          title: {
            display: true,
            text: "RON",
          },
        },
        y2: {
          position: "right",
          grid: {
            drawOnChartArea: false,
          },
          title: {
            display: true,
            text: "% inflatie interval",
          },
        },
      },
    },
  });
}

function showError(msg) {
  summaryEl.className = "summary danger";
  summaryEl.textContent = msg;
}

addRowBtn.addEventListener("click", () => addRow());

calculateBtn.addEventListener("click", async () => {
  const rows = parseRows();
  const error = validate(rows);
  if (error) {
    showError(error);
    return;
  }

  summaryEl.className = "summary muted";
  summaryEl.textContent = "Se descarca automat datele de inflatie...";

  try {
    const result = await calculate(rows);
    updateSummary(rows, result);
    renderChart(result);
  } catch (err) {
    showError(err instanceof Error ? err.message : "A aparut o eroare neasteptata.");
  }
});

loadExampleBtn.addEventListener("click", () => {
  entriesBody.innerHTML = "";
  addRow({ month: "2022-01", salary: 4000 });
  addRow({ month: "2023-01", salary: 9000 });
  addRow({ month: "2024-01", salary: 13000 });
  addRow({ month: "2025-01", salary: 20000 });
});

// Initial two rows for quick use.
addRow({ month: "2024-01", salary: 9000 });
addRow({ month: "2025-01", salary: 13000 });

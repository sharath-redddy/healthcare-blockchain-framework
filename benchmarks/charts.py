"""Build charts from the recorded samples. Requires matplotlib 3.10."""
import json
from pathlib import Path
import matplotlib
matplotlib.use("Agg")
from matplotlib import pyplot as plt
from matplotlib.ticker import StrMethodFormatter

base = Path(__file__).resolve().parent
data = json.loads((base / "local.json").read_text())["metrics"]
ink, muted, blue, teal = "#102945", "#496076", "#2859bf", "#00796d"
plt.rcParams.update({"font.family": "DejaVu Sans", "text.color": ink, "axes.titlecolor": ink,
                     "xtick.color": muted, "ytick.color": ink, "axes.spines.top": False,
                     "axes.spines.right": False, "axes.spines.left": False,
                     "axes.spines.bottom": False, "axes.axisbelow": True})

def panel(name, title, subtitle, rows, log=False, gas=False):
    fig, ax = plt.subplots(figsize=(11, 2.4 + .44 * len(rows)))
    fig.subplots_adjust(left=.27, right=.77, top=1-1.18/fig.get_figheight(), bottom=.84/fig.get_figheight())
    fig.text(.035, 1-.40/fig.get_figheight(), title, fontsize=17, weight="bold")
    fig.text(.035, 1-.72/fig.get_figheight(), subtitle, color=muted, fontsize=10)
    ax.grid(axis="x", color="#dce5ed", lw=.8)
    ax.set_yticks(range(len(rows)), [r[0] for r in rows])
    ax.set_ylim(len(rows)-.5, -.5)
    ax.tick_params(length=0, pad=7)
    if log:
        ax.set_xscale("log")
        ax.set_xlim(.01, 100)
        ax.set_xticks([.01, .1, 1, 10, 100], ["0.01", "0.1", "1", "10", "100"])
        ax.minorticks_off()
    else:
        ax.set_xlim(0, max(data[k]["p95"] for _, k in rows)*1.1)
        ax.xaxis.set_major_formatter(StrMethodFormatter("{x:,.0f}"))
    for x, label in [(1.17, "MEDIAN"), (1.37, "P95")]:
        ax.text(x, 1.03, label, transform=ax.transAxes, color=muted, ha="right", size=9, weight="bold")
    colors = [blue, teal]
    for i, (_, key) in enumerate(rows):
        m, p = data[key]["median"], data[key]["p95"]
        if gas:
            ax.barh(i, m, height=.48, color=blue)
        else:
            ax.plot([m, p], [i, i], color="#98b1cc", lw=3)
            ax.scatter([m, p], [i, i], s=55, c=colors, zorder=3)
        for x, value, color in zip([1.17, 1.37], [m, p], colors):
            ax.text(x, i, f"{value:,.0f}" if gas else f"{value:.3f}",
                    transform=ax.get_yaxis_transform(), ha="right", va="center",
                    color=ink if gas else color, weight="bold", size=10)
    unit = "Gas units" if gas else ("Milliseconds • logarithmic axis" if log else "Milliseconds")
    fig.text(.035, .18/fig.get_figheight(), unit, color=muted, fontsize=9)
    fig.text(.955, .18/fig.get_figheight(), "LOCAL ONLY   /   SYNTHETIC DATA", color=muted, fontsize=9, ha="right")
    fig.savefig(base / (name + ".png"), dpi=160)
    plt.close(fig)

panel("crypto", "Encryption and encrypted storage", "25 observations per row. Kubo upload includes a verification read.",
      [(f"{size}   ·   {op}", f"{op} {kb}") for kb, size in [(1, "1 KiB"), (64, "64 KiB"),
       (1024, "1 MiB"), (5120, "5 MiB")] for op in ("encrypt", "decrypt")] +
      [("RSA wrap", "wrap"), ("RSA unwrap", "unwrap"), ("Kubo upload", "Kubo upload"),
       ("Kubo retrieval", "Kubo retrieval")], log=True)
panel("database", "Patient record lookup and API latency",
      "10 records per patient. 25 serial observations or 100 individual requests in 25 groups of four.",
      [(f"{label}   ·   {db}", f"{db.lower()} {key}") for key, label in
       [("query", "SQL"), ("serial", "API × 1"), ("four", "API × 4")] for db in ["SQLite", "Postgres"]])
tx = ["Patient", "Doctor", "Hospital", "Record", "Grant", "Revoke"]
labels = ["Register patient", "Register doctor", "Register hospital", "Add first record", "Grant access", "Revoke access"]
panel("gas", "Gas used by the local contract", "25 fresh deployments per action series. Gas units have no currency conversion.",
      list(zip(labels, [name + " gas" for name in tx])), gas=True)
panel("chain", "Local confirmation and consent checks",
      "25 observations. Transactions include one auto-mined receipt. The final three rows are read calls.",
      list(zip(labels, tx)) + [(name + " read", name) for name in ["Allowed", "Denied", "Revoked"]])

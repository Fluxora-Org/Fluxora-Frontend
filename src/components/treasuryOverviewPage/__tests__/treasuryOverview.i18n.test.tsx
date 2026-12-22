import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";

// Use the real i18n provider and Spanish catalog instead of the global en mock
vi.unmock("../../../i18n");
vi.unmock("../../../i18n/index");

import { I18nProvider, LOCALE_STORAGE_KEY } from "../../../i18n";
import Header from "../Header";
import Metrics from "../Metrics";
import MetricCard from "../MetricCard";
import WidgetTray from "../WidgetTray";
import StreamsTable from "../StreamsTable";
import StreamRow from "../StreamRow";
import ReportBuilderPanel from "../ReportBuilderPanel";
import { treasuryDemoMetrics, treasuryDemoStreams } from "../../../fixtures/treasury";

function renderEs(ui: React.ReactElement) {
  return render(
    <MemoryRouter>
      <I18nProvider defaultLocale="es">{ui}</I18nProvider>
    </MemoryRouter>,
  );
}

describe("Treasury overview Spanish (es) localization", () => {
  beforeEach(() => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, "es");
  });

  it("renders Header in Spanish", () => {
    renderEs(
      <Header
        onRefresh={vi.fn()}
        onExportClick={vi.fn()}
        selectedPeriod="30d"
        resolvedPeriod="30d"
        boundaries={{ startDate: "2026-08-26", endDate: "2026-09-25" }}
      />,
    );

    expect(screen.getByRole("heading", { name: "Resumen de tesorería" })).toBeInTheDocument();
    expect(screen.getByText("Su actividad de flujos de un vistazo.")).toBeInTheDocument();
    expect(screen.getByLabelText("Seleccionar período de tesorería")).toBeInTheDocument();
    expect(screen.getByTestId("figures-period-label")).toHaveTextContent(
      "Las cifras cubren: Últimos 30 días",
    );
    expect(screen.getByTestId("period-boundaries")).toHaveTextContent(
      "Límites: 2026-08-26 a 2026-09-25",
    );
    expect(screen.getByRole("button", { name: "Actualizar métricas" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Exportar informe" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /\+ Crear flujo|Crear flujo/i })).toBeInTheDocument();
  });

  it("renders Metrics in Spanish including loading, empty, and key-based metric labels", () => {
    const { rerender } = renderEs(<Metrics metrics={[]} loading={true} />);
    expect(screen.getByRole("status")).toHaveTextContent("Cargando métricas de tesorería...");

    rerender(
      <MemoryRouter>
        <I18nProvider defaultLocale="es">
          <Metrics metrics={[]} />
        </I18nProvider>
      </MemoryRouter>,
    );
    expect(screen.getByText("No hay métricas de tesorería disponibles.")).toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <I18nProvider defaultLocale="es">
          <Metrics metrics={treasuryDemoMetrics} />
        </I18nProvider>
      </MemoryRouter>,
    );
    expect(screen.getByRole("region", { name: "Métricas de tesorería" })).toBeInTheDocument();
    expect(screen.getByText("Flujos activos")).toBeInTheDocument();
    expect(screen.getByText("Total en flujos")).toBeInTheDocument();
    expect(screen.getByText("Retirable")).toBeInTheDocument();
  });

  it("renders MetricCard controls and labels in Spanish", () => {
    renderEs(
      <MetricCard
        {...treasuryDemoMetrics[0]}
        onResize={vi.fn()}
        onHide={vi.fn()}
        moveMenuOptions={{
          onMoveLeft: vi.fn(),
          onMoveRight: vi.fn(),
          onMoveUp: vi.fn(),
          onMoveDown: vi.fn(),
          canMoveLeft: true,
          canMoveRight: true,
          canMoveUp: true,
          canMoveDown: true,
        }}
      />,
    );

    expect(screen.getByRole("group", { name: "Flujos activos" })).toBeInTheDocument();
    expect(screen.getByText("flujos acumulando actualmente")).toBeInTheDocument();

    const moveBtn = screen.getByRole("button", { name: "Mover el widget Flujos activos" });
    fireEvent.click(moveBtn);
    expect(screen.getByRole("menuitem", { name: "Mover a la izquierda" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Mover a la derecha" })).toBeInTheDocument();

    const menuBtn = screen.getByRole("button", { name: "Menú para Flujos activos" });
    fireEvent.click(menuBtn);
    expect(screen.getByRole("menuitem", { name: /Cambiar tamaño/i })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Ocultar widget" })).toBeInTheDocument();
  });

  it("renders WidgetTray in Spanish", () => {
    renderEs(
      <WidgetTray
        hiddenWidgets={[{ metric: treasuryDemoMetrics[0], id: "active-streams" }]}
        onRestore={vi.fn()}
        onResetAll={vi.fn()}
      />,
    );

    expect(screen.getByRole("region", { name: "Agregar widgets" })).toBeInTheDocument();
    expect(screen.getByText("Personalizar widgets del panel")).toBeInTheDocument();
    expect(
      screen.getByText("Seleccione qué métricas se muestran en su cuadrícula de tesorería."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Restablecer diseño" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Restaurar el widget Flujos activos" }),
    ).toBeInTheDocument();
  });

  it("renders StreamsTable headers, empty state, and compare bar in Spanish", () => {
    const { rerender } = renderEs(<StreamsTable streams={[]} />);
    expect(screen.getByRole("grid", { name: "Flujos activos" })).toBeInTheDocument();
    expect(screen.getByText("FLUJO")).toBeInTheDocument();
    expect(screen.getByText("DESTINATARIO")).toBeInTheDocument();
    expect(screen.getByText("TASA")).toBeInTheDocument();
    expect(screen.getByText("ESTADO")).toBeInTheDocument();
    expect(screen.getByText("ACCIÓN")).toBeInTheDocument();
    expect(screen.getByText("No hay flujos recientes disponibles.")).toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <I18nProvider defaultLocale="es">
          <StreamsTable streams={treasuryDemoStreams} onCompare={vi.fn()} />
        </I18nProvider>
      </MemoryRouter>,
    );
    const checkbox = screen.getByRole("checkbox", {
      name: `Seleccionar ${treasuryDemoStreams[0].name} para comparar`,
    });
    fireEvent.click(checkbox);
    expect(
      screen.getByText("1 flujo seleccionado — seleccione uno más para comparar"),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "⇔ Comparar flujos" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Limpiar selección de comparación" }),
    ).toBeInTheDocument();
  });

  it("renders StreamRow actions and menu items in Spanish", () => {
    const stream = treasuryDemoStreams[0];
    renderEs(
      <table>
        <tbody>
          <StreamRow stream={stream} onCompareToggle={vi.fn()} />
        </tbody>
      </table>,
    );

    expect(
      screen.getByRole("button", { name: `Ver detalles de ${stream.name}` }),
    ).toHaveTextContent("Ver ->");

    const actionsBtn = screen.getByRole("button", {
      name: `Acciones para el flujo ${stream.name}`,
    });
    fireEvent.click(actionsBtn);

    expect(screen.getByRole("menuitem", { name: "Ver detalles" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Copiar dirección" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Ver en el explorador" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Pausar/Cancelar" })).toBeInTheDocument();
  });

  it("renders ReportBuilderPanel labels, presets, and export CTA in Spanish", () => {
    renderEs(<ReportBuilderPanel streams={treasuryDemoStreams} onClose={vi.fn()} />);

    expect(
      screen.getByRole("dialog", { name: "Exportar informe de tesorería" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cerrar generador de informes" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Guardar preajuste" })).toBeInTheDocument();
    expect(screen.getByLabelText("Preajuste de rango de fechas")).toBeInTheDocument();
    expect(screen.getByLabelText("Fecha de inicio")).toBeInTheDocument();
    expect(screen.getByLabelText("Fecha de fin")).toBeInTheDocument();
    expect(screen.getByText("Campos")).toBeInTheDocument();
    expect(screen.getByLabelText("Agrupación")).toBeInTheDocument();
    expect(screen.getByText("Filtros de estado")).toBeInTheDocument();
    expect(screen.getByText("Formato de exportación")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Vista previa en vivo" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Exportar CSV" })).toBeInTheDocument();
  });
});

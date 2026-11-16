import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, NavLink, Route, Routes } from "react-router-dom";
import "./index.css";
import { DashboardPage } from "./pages/DashboardPage";
import { DevicesPage } from "./pages/DevicesPage";
import { IncidentsPage } from "./pages/IncidentsPage";
import { ScanPage } from "./pages/ScanPage";
import { SubnetDetailPage } from "./pages/SubnetDetailPage";
import { SubnetsPage } from "./pages/SubnetsPage";

const MENU = [
  ["/", "현황"],
  ["/subnets", "서브넷 설계"],
  ["/devices", "장비·IP 할당"],
  ["/scan", "스캔·대장 대조"],
  ["/incidents", "장애·조치 이력"],
];

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <div className="layout">
        <nav className="side">
          <h1>IP·장비 관리</h1>
          {MENU.map(([to, label]) => (
            <NavLink key={to} to={to} end={to === "/"}>
              {label}
            </NavLink>
          ))}
          <p className="side-note">실습망 전용. 대장에 등록된 서브넷만 스캔합니다.</p>
        </nav>
        <main>
          <Routes>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/subnets" element={<SubnetsPage />} />
            <Route path="/subnets/:id" element={<SubnetDetailPage />} />
            <Route path="/devices" element={<DevicesPage />} />
            <Route path="/scan" element={<ScanPage />} />
            <Route path="/incidents" element={<IncidentsPage />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  </StrictMode>,
);

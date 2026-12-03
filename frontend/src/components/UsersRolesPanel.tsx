import { FormEvent, useEffect, useState } from "react";
import { apiJson } from "../api";
import { securityEventLabel, SecurityEventRecord } from "./OperationsPanels";

type StaffUser = {
  id: string;
  name: string;
  email: string;
  role: string;
  disabled: boolean;
  createdAt: string;
};

export function UsersRolesPanel({
  currentUserId,
  securityEvents,
  onDone,
  onError,
}: {
  currentUserId: string;
  securityEvents: SecurityEventRecord[];
  onDone: (msg: string) => Promise<void>;
  onError: (msg: string) => void;
}) {
  const [users, setUsers] = useState<StaffUser[]>([]);
  const [editing, setEditing] = useState<StaffUser | null>(null);
  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editRole, setEditRole] = useState("CASHIER");
  const [editPassword, setEditPassword] = useState("");

  async function loadUsers() {
    try {
      const res = await apiJson<{ users: StaffUser[] }>("/api/admin/staff");
      setUsers(res.users ?? []);
    } catch (err) {
      onError(err instanceof Error ? err.message : "No se pudieron cargar los usuarios.");
    }
  }

  useEffect(() => {
    void loadUsers();
  }, []);

  async function handleCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    try {
      await apiJson("/api/admin/staff", {
        method: "POST",
        body: JSON.stringify({
          name: fd.get("name"),
          email: fd.get("email"),
          password: fd.get("password"),
          role: fd.get("role"),
        }),
      });
      form.reset();
      await loadUsers();
      await onDone("Usuario creado y rol asignado correctamente.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "No se pudo crear el usuario.");
    }
  }

  async function handleQuickRoleOrStatus(u: StaffUser, nextRole: string, nextDisabled: boolean) {
    try {
      await apiJson(`/api/admin/staff/${u.id}`, {
        method: "PUT",
        body: JSON.stringify({ role: nextRole, disabled: nextDisabled }),
      });
      await loadUsers();
      await onDone(`Usuario ${u.name} actualizado.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "No se pudo actualizar el usuario.");
    }
  }

  async function handleSaveEdit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editing) return;
    try {
      await apiJson(`/api/admin/staff/${editing.id}`, {
        method: "PUT",
        body: JSON.stringify({
          name: editName,
          email: editEmail,
          role: editRole,
          disabled: editing.disabled,
          password: editPassword.trim() ? editPassword : null,
        }),
      });
      setEditing(null);
      setEditPassword("");
      await loadUsers();
      await onDone("Datos del usuario modificados.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "No se pudo modificar el usuario.");
    }
  }

  async function handleDelete(u: StaffUser) {
    if (!window.confirm(`¿Eliminar al usuario "${u.name}" (${u.email})?`)) return;
    try {
      const res = await apiJson<{ deleted: boolean; message?: string }>(`/api/admin/staff/${u.id}`, {
        method: "DELETE",
      });
      await loadUsers();
      await onDone(res.message ?? `Usuario ${u.name} eliminado.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "No se pudo eliminar el usuario.");
    }
  }

  return (
    <div style={{ display: "grid", gap: 18 }}>
      <div className="two-col">
        <div className="card">
          <h2>Usuarios registrados ({users.length})</h2>
          <p style={{ color: "var(--ink-muted)", fontSize: "0.86rem", margin: "4px 0 12px" }}>
            Asigna roles, modifica datos, activa/desactiva o elimina cuentas de empleados.
          </p>

          {editing && (
            <form
              onSubmit={handleSaveEdit}
              style={{ marginBottom: 14, padding: 14, borderRadius: 10, background: "var(--surface-alt)", border: "1px solid var(--gold)", display: "grid", gap: 10 }}
            >
              <strong>Editando a: {editing.name}</strong>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <label style={{ fontSize: "0.82rem" }}>
                  Nombre completo
                  <input required value={editName} onChange={(e) => setEditName(e.target.value)} style={{ width: "100%", padding: 8, borderRadius: 6, border: "1px solid var(--border)" }} />
                </label>
                <label style={{ fontSize: "0.82rem" }}>
                  Correo electrónico
                  <input type="email" required value={editEmail} onChange={(e) => setEditEmail(e.target.value)} style={{ width: "100%", padding: 8, borderRadius: 6, border: "1px solid var(--border)" }} />
                </label>
                <label style={{ fontSize: "0.82rem" }}>
                  Rol / Permisos
                  <select value={editRole} onChange={(e) => setEditRole(e.target.value)} style={{ width: "100%", padding: 8, borderRadius: 6, border: "1px solid var(--border)" }}>
                    <option value="ADMIN">Administrador</option>
                    <option value="MANAGER">Gerente</option>
                    <option value="CASHIER">Cajero / Vendedor</option>
                    <option value="WAREHOUSE">Almacenista</option>
                    <option value="FORMULATOR">Preparador</option>
                    <option value="AUDITOR">Auditor</option>
                  </select>
                </label>
                <label style={{ fontSize: "0.82rem" }}>
                  Nueva contraseña (opcional, 8 a 12)
                  <input type="password" minLength={8} maxLength={12} value={editPassword} onChange={(e) => setEditPassword(e.target.value)} placeholder="Dejar vacío para no cambiar" style={{ width: "100%", padding: 8, borderRadius: 6, border: "1px solid var(--border)" }} />
                </label>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button className="btn btn-primary" type="submit">Guardar cambios</button>
                <button className="btn" type="button" onClick={() => setEditing(null)}>Cancelar</button>
              </div>
            </form>
          )}

          <table className="table">
            <thead>
              <tr><th>Empleado</th><th>Rol</th><th>Estado</th><th>Acciones</th></tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>
                    <strong>{u.name}</strong>
                    <br />
                    <small style={{ color: "var(--ink-muted)" }}>{u.email}</small>
                  </td>
                  <td>
                    <select
                      value={u.role}
                      onChange={(e) => void handleQuickRoleOrStatus(u, e.target.value, u.disabled)}
                      style={{ padding: "5px 8px", borderRadius: 6, border: "1px solid var(--border)" }}
                    >
                      <option value="ADMIN">Administrador</option>
                      <option value="MANAGER">Gerente</option>
                      <option value="CASHIER">Cajero / Vendedor</option>
                      <option value="WAREHOUSE">Almacenista</option>
                      <option value="FORMULATOR">Preparador</option>
                      <option value="AUDITOR">Auditor</option>
                    </select>
                  </td>
                  <td>
                    <span className={`pill ${!u.disabled ? "pill-refill" : ""}`}>
                      {u.disabled ? "Desactivado" : "Activo"}
                    </span>
                  </td>
                  <td style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="btn btn-gold"
                      style={{ padding: "5px 9px", fontSize: "0.78rem" }}
                      onClick={() => {
                        setEditing(u);
                        setEditName(u.name);
                        setEditEmail(u.email);
                        setEditRole(u.role);
                        setEditPassword("");
                      }}
                    >
                      Editar
                    </button>
                    {u.id !== currentUserId && (
                      <>
                        <button
                          type="button"
                          className="btn"
                          style={{ padding: "5px 9px", fontSize: "0.78rem" }}
                          onClick={() => void handleQuickRoleOrStatus(u, u.role, !u.disabled)}
                        >
                          {u.disabled ? "Activar" : "Desactivar"}
                        </button>
                        <button
                          type="button"
                          className="btn"
                          style={{ padding: "5px 9px", fontSize: "0.78rem", color: "var(--danger)", borderColor: "#f0c2bd" }}
                          onClick={() => void handleDelete(u)}
                        >
                          Eliminar
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="card">
          <h2>Agregar nuevo usuario</h2>
          <p style={{ color: "var(--ink-muted)", fontSize: "0.86rem", margin: "4px 0 12px" }}>
            Crea una cuenta con el rol exacto que necesita cada persona.
          </p>
          <form className="form-grid" onSubmit={handleCreate}>
            <label>Nombre completo<input name="name" required placeholder="Ej. María López" /></label>
            <label>Correo electrónico<input name="email" type="email" required placeholder="maria@perfumaria.mx" /></label>
            <label>Contraseña (8 a 12 caracteres)<input name="password" type="password" minLength={8} maxLength={12} required /></label>
            <label>
              Rol / Permisos
              <select name="role" defaultValue="CASHIER">
                <option value="CASHIER">Cajero / Vendedor (solo ventas, caja y clientes)</option>
                <option value="FORMULATOR">Preparador (recetas e inventario de esencias)</option>
                <option value="WAREHOUSE">Almacenista (entradas, lotes y códigos)</option>
                <option value="AUDITOR">Auditor (consulta de reportes e historial)</option>
                <option value="MANAGER">Gerente (gestión general)</option>
                <option value="ADMIN">Administrador (acceso total y usuarios)</option>
              </select>
            </label>
            <button className="btn btn-primary" type="submit">Agregar usuario</button>
          </form>
        </div>
      </div>

      <div className="card">
        <h3>Registro reciente de accesos</h3>
        {securityEvents.length === 0 ? (
          <p style={{ color: "var(--ink-muted)", fontSize: "0.88rem" }}>Sin accesos registrados todavía.</p>
        ) : (
          <table className="table" style={{ marginTop: 10 }}>
            <thead><tr><th>Fecha</th><th>Actividad</th><th>Correo</th></tr></thead>
            <tbody>
              {securityEvents.slice(0, 20).map((ev) => (
                <tr key={ev.id}>
                  <td><small>{new Date(ev.createdAt).toLocaleString("es-MX")}</small></td>
                  <td><span className="pill">{securityEventLabel(ev.eventType)}</span></td>
                  <td><small>{ev.email ?? "—"}</small></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

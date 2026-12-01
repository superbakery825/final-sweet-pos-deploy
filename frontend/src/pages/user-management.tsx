import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { UserPlus, ShieldCheck, UserX, UserCheck, Trash2, AlertCircle, CheckCircle2, ChevronDown, KeyRound, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { AUTH_PERMISSIONS } from "@shared/auth";

type ManagedUser = { id: number; username: string; displayName: string; isActive: boolean; roles: { name: string; label: string }[]; permissions: string[] };
type Role = { name: string; label: string };

function PermissionEditor({ user }: { user: ManagedUser }) {
  const { toast } = useToast();
  const [isOpen, setIsOpen] = useState(false);
  const [selected, setSelected] = useState(user.permissions || []);
  const [roleName, setRoleName] = useState(user.roles[0]?.name || "worker");
  const [newPassword, setNewPassword] = useState("");
  const mutation = useMutation({
    mutationFn: async () => (await apiRequest("PUT", `/api/auth/users/${user.id}`, { roleName, permissions: selected, ...(newPassword ? { password: newPassword } : {}) })).json(),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["/api/auth/users"] }); setNewPassword(""); toast({ title: "User access saved" }); },
    onError: (error: Error) => toast({ title: "Unable to save permissions", description: error.message, variant: "destructive" }),
  });

  const availablePermissions = AUTH_PERMISSIONS.filter((permission) => permission.key !== "user-management");
  const allowedCount = selected.length;

  return (
    <div className="mt-3 border-t pt-3">
      <div className="flex items-center justify-between">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-8 gap-2 px-2 text-xs font-medium text-muted-foreground hover:text-foreground"
          onClick={() => setIsOpen((prev) => !prev)}
        >
          <KeyRound className="h-3.5 w-3.5 text-primary" />
          <span>Allowed Pages & Access Permissions ({allowedCount} of {availablePermissions.length} allowed)</span>
          <ChevronDown
            className={`h-3.5 w-3.5 transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`}
          />
        </Button>
        <span className="text-xs text-muted-foreground">
          {isOpen ? "Click to collapse" : "Click to view / edit allowed pages"}
        </span>
      </div>

      {isOpen && (
        <div className="mt-3 space-y-4 rounded-lg border bg-muted/20 p-3 sm:p-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="space-y-1 sm:col-span-2 lg:col-span-1">
              <Label className="text-xs">Role</Label>
              <Select value={roleName} onValueChange={setRoleName}>
                <SelectTrigger className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="worker">Worker</SelectItem>
                  <SelectItem value="admin">Administrator</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1 sm:col-span-2 lg:col-span-2">
              <Label className="text-xs">Reset Password (optional)</Label>
              <Input
                type="password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                placeholder="At least 8 characters"
                className="h-9"
              />
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <Label className="text-xs font-semibold text-foreground">Allowed Pages</Label>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-6 px-2 text-[11px]"
                  onClick={() => setSelected(availablePermissions.map((p) => p.key))}
                >
                  Select All
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-6 px-2 text-[11px]"
                  onClick={() => setSelected([])}
                >
                  Deselect All
                </Button>
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
              {availablePermissions.map((permission) => {
                const isChecked = selected.includes(permission.key);
                return (
                  <label
                    key={permission.key}
                    className={`flex cursor-pointer items-center gap-2 rounded-md border p-2 text-xs transition-colors ${
                      isChecked
                        ? "border-primary/40 bg-primary/5 text-foreground font-medium"
                        : "border-border/60 bg-background/50 text-muted-foreground hover:bg-muted/50"
                    }`}
                  >
                    <input
                      type="checkbox"
                      className="rounded border-gray-300 text-primary focus:ring-primary h-3.5 w-3.5"
                      checked={isChecked}
                      onChange={(event) =>
                        setSelected((current) =>
                          event.target.checked
                            ? [...current, permission.key]
                            : current.filter((key) => key !== permission.key)
                        )
                      }
                    />
                    <span className="truncate">{permission.label}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <Button
              size="sm"
              disabled={mutation.isPending || (!!newPassword && newPassword.length < 8)}
              onClick={() => mutation.mutate()}
            >
              {mutation.isPending ? "Saving..." : "Save Access & Password"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function UserManagement() {
  const { toast } = useToast();
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [roleName, setRoleName] = useState("worker");
  const { data: users = [] } = useQuery<ManagedUser[]>({ queryKey: ["/api/auth/users"] });
  const { data: roles = [] } = useQuery<Role[]>({ queryKey: ["/api/auth/roles"] });
  const mutation = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/auth/users", { username, password, passwordConfirm, roleName })).json(),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["/api/auth/users"] }); setUsername(""); setPassword(""); setPasswordConfirm(""); toast({ title: "User account created" }); },
    onError: (error: Error) => toast({ title: "Unable to create user", description: error.message, variant: "destructive" }),
  });
  const updateMutation = useMutation({
    mutationFn: async ({ id, isActive }: { id: number; isActive: boolean }) => (await apiRequest("PUT", `/api/auth/users/${id}`, { isActive })).json(),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["/api/auth/users"] }); toast({ title: "User status updated" }); },
    onError: (error: Error) => toast({ title: "Unable to update user", description: error.message, variant: "destructive" }),
  });
  const validationIssues = useMemo(() => {
    const issues: string[] = [];
    const trimmedUser = username.trim();
    if (!trimmedUser) {
      issues.push("Username is required.");
    } else if (trimmedUser.length < 3) {
      issues.push("Username must be at least 3 characters.");
    } else if (users.some((u) => u.username.toLowerCase() === trimmedUser.toLowerCase())) {
      issues.push(`Username "${trimmedUser}" is already taken.`);
    }

    if (!password) {
      issues.push("Password is required.");
    } else if (password.length < 8) {
      issues.push(`Wrong password length. Password must be at least 8 digits/characters (currently ${password.length}).`);
    }

    if (!passwordConfirm) {
      issues.push("Please re-enter password in Confirm Password.");
    } else if (password !== passwordConfirm) {
      issues.push("Passwords do not match.");
    }

    return issues;
  }, [username, password, passwordConfirm, users]);

  const valid = validationIssues.length === 0;
  const deleteMutation = useMutation({
    mutationFn: async (id: number) => (await apiRequest("DELETE", `/api/auth/users/${id}`)).json(),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["/api/auth/users"] }); toast({ title: "User deleted" }); },
    onError: (error: Error) => toast({ title: "Unable to delete user", description: error.message, variant: "destructive" }),
  });

  return <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <div><h1 className="text-3xl font-bold">User & Permission Management</h1><p className="text-sm text-muted-foreground">Create worker accounts and control who can enter the POS.</p></div>
    <Card className="border-border/80 shadow-xs">
      <CardHeader
        className="cursor-pointer select-none transition-colors hover:bg-muted/40"
        onClick={() => setCreateMenuOpen((prev) => !prev)}
      >
        <div className="flex items-center justify-between">
          <CardTitle className="flex items-center gap-2">
            <UserPlus className="h-5 w-5 text-primary" />
            <span>Create Account</span>
          </CardTitle>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5 text-xs font-medium"
              onClick={(e) => {
                e.stopPropagation();
                setCreateMenuOpen((prev) => !prev);
              }}
            >
              <span>{createMenuOpen ? "Hide Form" : "Open Create Menu"}</span>
              <ChevronDown
                className={`h-4 w-4 transition-transform duration-200 ${createMenuOpen ? "rotate-180" : ""}`}
              />
            </Button>
          </div>
        </div>
      </CardHeader>
      {createMenuOpen && (
        <CardContent className="space-y-4 pt-2 border-t">
          <div className="grid gap-4 md:grid-cols-4">
            <div className="space-y-2">
              <Label>Username</Label>
              <Input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="worker.login"
                className={username.trim().length > 0 && username.trim().length < 3 ? "border-red-500" : ""}
              />
            </div>
            <div className="space-y-2">
              <Label>Password</Label>
              <Input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 digits/characters"
                className={password.length > 0 && password.length < 8 ? "border-red-500" : ""}
              />
            </div>
            <div className="space-y-2">
              <Label>Confirm Password</Label>
              <Input
                type="password"
                value={passwordConfirm}
                onChange={(e) => setPasswordConfirm(e.target.value)}
                placeholder="Re-enter password"
                className={passwordConfirm.length > 0 && password !== passwordConfirm ? "border-red-500" : ""}
              />
            </div>
            <div className="space-y-2">
              <Label>Role</Label>
              <Select value={roleName} onValueChange={setRoleName}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {roles.map((role) => (
                    <SelectItem key={role.name} value={role.name}>
                      {role.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Live validation feedback explaining why the button is disabled */}
          {validationIssues.length > 0 && (
            <div className="rounded-lg border border-amber-300 bg-amber-50/80 p-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-200">
              <div className="flex items-center gap-1.5 font-semibold text-amber-950 dark:text-amber-300">
                <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>Please resolve the following before creating the account:</span>
              </div>
              <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
                {validationIssues.map((issue, idx) => (
                  <li key={idx}>{issue}</li>
                ))}
              </ul>
            </div>
          )}

          {valid && (
            <div className="flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50/80 p-2.5 text-xs text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/20 dark:text-emerald-200">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>Ready to create user account. All requirements satisfied.</span>
            </div>
          )}

          <Button
            className="w-full"
            disabled={!valid || mutation.isPending}
            onClick={() => mutation.mutate()}
          >
            {mutation.isPending ? "Creating User..." : "Create User"}
          </Button>
        </CardContent>
      )}
    </Card>
    <Card><CardHeader><CardTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5" />Accounts</CardTitle></CardHeader><CardContent><div className="space-y-3">
      {users.map((user) => <div key={user.id} className="rounded-lg border p-4"><div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><div className="font-semibold">{user.username}</div><div className="text-sm text-muted-foreground">{user.roles.map((role) => role.label).join(", ")}</div></div><div className="flex items-center gap-3"><span className={`rounded-full px-2 py-1 text-xs ${user.isActive ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800"}`}>{user.isActive ? "Active" : "Inactive"}</span><Button size="sm" variant="outline" onClick={() => updateMutation.mutate({ id: user.id, isActive: !user.isActive })}>{user.isActive ? <><UserX className="mr-1 h-4 w-4" />Deactivate</> : <><UserCheck className="mr-1 h-4 w-4" />Activate</>}</Button><Button size="sm" variant="destructive" disabled={deleteMutation.isPending} onClick={() => window.confirm(`Delete user ${user.username}?`) && deleteMutation.mutate(user.id)}><Trash2 className="mr-1 h-4 w-4" />Delete</Button></div></div>{user.roles.some((role) => role.name === "worker") && <PermissionEditor user={user} />}</div>)}
      {!users.length && <p className="py-8 text-center text-muted-foreground">No user accounts found.</p>}
    </div></CardContent></Card>
  </div>;
}
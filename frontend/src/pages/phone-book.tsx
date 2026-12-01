import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ContactRound, Pencil, Plus, Trash2 } from "lucide-react";
import { api } from "@shared/routes";
import type { PhoneBookEntry } from "@shared/schema";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

const emptyForm = { name: "", phone: "", cityName: "", businessName: "", notes: "" };
const emptyFilters = { name: "", phone: "", cityName: "", businessName: "", notes: "" };

export default function PhoneBookPage() {
  const { toast } = useToast();
  const [filters, setFilters] = useState(emptyFilters);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState(emptyForm);

  const { data: entries = [], isLoading } = useQuery<PhoneBookEntry[]>({
    queryKey: [api.phoneBook.list.path],
  });

  const filteredEntries = useMemo(() => {
    return entries.filter((entry) =>
      entry.name.toLowerCase().includes(filters.name.trim().toLowerCase())
      && entry.phone.toLowerCase().includes(filters.phone.trim().toLowerCase())
      && (entry.cityName || "").toLowerCase().includes(filters.cityName.trim().toLowerCase())
      && (entry.businessName || "").toLowerCase().includes(filters.businessName.trim().toLowerCase())
      && (entry.notes || "").toLowerCase().includes(filters.notes.trim().toLowerCase()),
    );
  }, [entries, filters]);

  const closeForm = () => {
    setShowForm(false);
    setEditingId(null);
    setForm(emptyForm);
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const path = editingId
        ? api.phoneBook.update.path.replace(":id", String(editingId))
        : api.phoneBook.create.path;
      const response = await apiRequest(editingId ? "PUT" : "POST", path, {
        name: form.name.trim(),
        phone: form.phone.trim(),
        cityName: form.cityName.trim() || null,
        businessName: form.businessName.trim() || null,
        notes: form.notes.trim() || null,
      });
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [api.phoneBook.list.path] });
      toast({ title: editingId ? "Contact updated" : "Contact added" });
      closeForm();
    },
    onError: (error: Error) => toast({ title: "Could not save contact", description: error.message, variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => (await apiRequest("DELETE", api.phoneBook.delete.path.replace(":id", String(id)))).json(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [api.phoneBook.list.path] });
      toast({ title: "Contact deleted" });
    },
    onError: (error: Error) => toast({ title: "Could not delete contact", description: error.message, variant: "destructive" }),
  });

  const editEntry = (entry: PhoneBookEntry) => {
    setEditingId(entry.id);
    setForm({
      name: entry.name,
      phone: entry.phone,
      cityName: entry.cityName || entry.address || "",
      businessName: entry.businessName || "",
      notes: entry.notes || "",
    });
    setShowForm(true);
  };

  return (
    <div className="space-y-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold sm:text-3xl">
            <ContactRound className="h-7 w-7 text-primary" /> Phone Book
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">Save and manage important phone numbers.</p>
        </div>
        <Button onClick={() => setShowForm(true)} data-testid="button-add-phone-contact">
          <Plus className="mr-2 h-4 w-4" /> Add Contact
        </Button>
      </div>

      {isLoading ? (
        <div className="py-12 text-center text-muted-foreground">Loading contacts...</div>
      ) : (
        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <Table className="min-w-[1050px]">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-16 text-center">Sr #</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Phone Number</TableHead>
                    <TableHead>City Name</TableHead>
                    <TableHead>Business Name</TableHead>
                    <TableHead>Notes</TableHead>
                    <TableHead className="w-28 text-center">Action</TableHead>
                  </TableRow>
                  <TableRow className="bg-muted/30 hover:bg-muted/30">
                    <TableHead />
                    <TableHead><Input value={filters.name} onChange={(e) => setFilters({ ...filters, name: e.target.value })} placeholder="Search name..." className="h-8 bg-background" data-testid="search-phone-book-name" /></TableHead>
                    <TableHead><Input value={filters.phone} onChange={(e) => setFilters({ ...filters, phone: e.target.value })} placeholder="Search phone..." className="h-8 bg-background" data-testid="search-phone-book-phone" /></TableHead>
                    <TableHead><Input value={filters.cityName} onChange={(e) => setFilters({ ...filters, cityName: e.target.value })} placeholder="Search city..." className="h-8 bg-background" data-testid="search-phone-book-city" /></TableHead>
                    <TableHead><Input value={filters.businessName} onChange={(e) => setFilters({ ...filters, businessName: e.target.value })} placeholder="Search business..." className="h-8 bg-background" data-testid="search-phone-book-business" /></TableHead>
                    <TableHead><Input value={filters.notes} onChange={(e) => setFilters({ ...filters, notes: e.target.value })} placeholder="Search notes..." className="h-8 bg-background" data-testid="search-phone-book-notes" /></TableHead>
                    <TableHead className="text-center">
                      {Object.values(filters).some(Boolean) && <Button variant="ghost" size="sm" onClick={() => setFilters(emptyFilters)}>Clear</Button>}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredEntries.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="h-32 text-center text-muted-foreground">
                        {entries.length ? "No contacts match these searches." : "No contacts saved yet. Use Add Contact to create one."}
                      </TableCell>
                    </TableRow>
                  ) : filteredEntries.map((entry, index) => (
                    <TableRow key={entry.id} data-testid={`phone-contact-${entry.id}`}>
                      <TableCell className="text-center font-medium">{index + 1}</TableCell>
                      <TableCell className="font-medium">{entry.name}</TableCell>
                      <TableCell><a href={`tel:${entry.phone}`} className="text-primary hover:underline">{entry.phone}</a></TableCell>
                      <TableCell>{entry.cityName || entry.address || ""}</TableCell>
                      <TableCell>{entry.businessName || ""}</TableCell>
                      <TableCell className="max-w-[260px] whitespace-normal">{entry.notes || ""}</TableCell>
                      <TableCell>
                        <div className="flex justify-center gap-1">
                          <Button size="icon" variant="ghost" onClick={() => editEntry(entry)} aria-label={`Edit ${entry.name}`} data-testid={`edit-phone-contact-${entry.id}`}>
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <AlertDialog>
                            <AlertDialogTrigger asChild>
                              <Button size="icon" variant="ghost" className="text-destructive" aria-label={`Delete ${entry.name}`} data-testid={`delete-phone-contact-${entry.id}`}>
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                              <AlertDialogHeader>
                                <AlertDialogTitle>Delete this contact?</AlertDialogTitle>
                                <AlertDialogDescription>“{entry.name}” will be permanently removed from the Phone Book.</AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel>Cancel</AlertDialogCancel>
                                <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => deleteMutation.mutate(entry.id)}>
                                  Delete Contact
                                </AlertDialogAction>
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      <Dialog open={showForm} onOpenChange={(open) => !open && closeForm()}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingId ? "Edit Contact" : "Add Contact"}</DialogTitle>
            <DialogDescription>Enter the contact's phone number and optional details.</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              saveMutation.mutate();
            }}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="phone-book-name">Name *</Label>
                <Input id="phone-book-name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required autoFocus />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="phone-book-phone">Phone Number *</Label>
                <Input id="phone-book-phone" type="tel" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} required />
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="phone-book-city">City Name</Label>
                <Input id="phone-book-city" value={form.cityName} onChange={(event) => setForm({ ...form, cityName: event.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="phone-book-business">Business Name</Label>
                <Input id="phone-book-business" value={form.businessName} onChange={(event) => setForm({ ...form, businessName: event.target.value })} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="phone-book-notes">Notes</Label>
              <Textarea id="phone-book-notes" value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} rows={3} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={closeForm}>Cancel</Button>
              <Button type="submit" disabled={saveMutation.isPending || !form.name.trim() || !form.phone.trim()}>
                {saveMutation.isPending ? "Saving..." : editingId ? "Update Contact" : "Save Contact"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
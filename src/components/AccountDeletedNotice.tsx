import { uiText, useUiLanguage } from "@/i18n/uiText";
import { useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

const DELETED = "account-deleted";

/** Deleting signs the parent out and reloads the app, so a toast died unread: leave a note instead.
 *  Call it after sign-out, which empties sessionStorage. */
export const markAccountDeleted = () => sessionStorage.setItem(DELETED, "1");

export default function AccountDeletedNotice() {
  useUiLanguage();
  const [open, setOpen] = useState(() => sessionStorage.getItem(DELETED) === "1");
  const close = () => {
    sessionStorage.removeItem(DELETED);
    setOpen(false);
  };
  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && close()}>
      <AlertDialogContent data-testid="account-deleted">
        <AlertDialogHeader>
          <AlertDialogTitle>{uiText("Your account has been deleted.")}</AlertDialogTitle>
          <AlertDialogDescription>{uiText("If you had a subscription, it is cancelled and will not charge again.")}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogAction onClick={close}>{uiText("Close")}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

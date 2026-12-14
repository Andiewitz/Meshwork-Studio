import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import type { ProjectDeletion } from "@/features/projects/actions/use-project-deletion";

export function DeleteProjectDialog({
  deletion,
}: {
  deletion: ProjectDeletion;
}) {
  return (
    <AlertDialog
      open={!!deletion.request}
      onOpenChange={(open) => {
        if (!open) deletion.cancelDeletion();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {deletion.request?.title}?</AlertDialogTitle>
          <AlertDialogDescription>
            This deletes the project and its diagram. This cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={deletion.isDeleting}>
            Cancel
          </AlertDialogCancel>
          <Button
            variant="destructive"
            disabled={deletion.isDeleting}
            onClick={() => void deletion.confirmDeletion()}
          >
            {deletion.isDeleting ? "Deleting…" : "Delete project"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

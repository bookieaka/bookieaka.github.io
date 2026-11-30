const contactDialog = document.querySelector("#contact-dialog");
const contactTrigger = document.querySelector(".contact-trigger");

if (contactDialog instanceof HTMLDialogElement && contactTrigger instanceof HTMLButtonElement) {
    contactTrigger.addEventListener("click", () => contactDialog.showModal());
    contactDialog.addEventListener("click", event => {
        if (event.target === contactDialog) contactDialog.close();
    });
}


let isSignUp = false;

const authForm = document.getElementById("authForm");
const authTitle = document.getElementById("authTitle");
const authSubmit = document.getElementById("authSubmit");
const authSwitch = document.getElementById("authSwitch");
const authSwitchText = document.getElementById("authSwitchText");
const authMessage = document.getElementById("authMessage");

// Basculer entre connexion et inscription
authSwitch.addEventListener("click", () => {
  isSignUp = !isSignUp;

  authTitle.textContent = isSignUp
    ? "Créer un compte"
    : "Connexion";

  authSubmit.textContent = isSignUp
    ? "Créer mon compte"
    : "Se connecter";

  authSwitchText.textContent = isSignUp
    ? "Tu as déjà un compte ?"
    : "Tu n'as pas encore de compte ?";

  authSwitch.textContent = isSignUp
    ? "Se connecter"
    : "Créer un compte";

  authMessage.textContent = "";
});

// Connexion et inscription
authForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const email = document.getElementById("authEmail").value.trim();
  const password = document.getElementById("authPassword").value;

  authSubmit.disabled = true;
  authMessage.style.color = "#94a3b8";
  authMessage.textContent = "Chargement...";

  try {
    let result;

    if (isSignUp) {
      result = await supabaseClient.auth.signUp({
        email,
        password
      });
    } else {
      result = await supabaseClient.auth.signInWithPassword({
        email,
        password
      });
    }

    if (result.error) {
      authMessage.style.color = "#ef4444";
      authMessage.textContent = result.error.message;
      return;
    }

    authMessage.style.color = "#22c55e";

    if (isSignUp && !result.data.session) {
      authMessage.textContent =
        "Vérifie tes e-mails pour confirmer ton compte.";
    } else {
      authMessage.textContent = "Chargement de tes données...";

const loaded = await loadCloudData(result.data.session.user);

if (!loaded) {
  authMessage.style.color = "#ef4444";
  authMessage.textContent = "Impossible de charger tes données.";
  return;
}

authMessage.textContent = "Connexion réussie !";

document.getElementById("authPage").style.setProperty("display", "none", "important");
document.getElementById("appShell").style.removeProperty("display");
    }

    document.getElementById("authPassword").value = "";

  } catch (error) {
    authMessage.style.color = "#ef4444";
    authMessage.textContent = "Une erreur est survenue.";
  } finally {
    authSubmit.disabled = false;
  }
});

async function restoreSession() {
  authSubmit.disabled = true;

  try {
    const { data: { session }, error } =
      await supabaseClient.auth.getSession();

    if (error) throw error;
    if (!session || isPasswordRecovery) return;

    authMessage.textContent = "Chargement de ton espace...";

    const loaded = await loadCloudData(session.user);
    if (isPasswordRecovery) return;

    if (!loaded) {
      throw new Error("Chargement impossible");
    }

    document.getElementById("authPage").style.setProperty("display", "none", "important");
    document.getElementById("appShell").style.removeProperty("display");

  } catch (error) {
    console.error(error);
    authMessage.style.color = "#ef4444";
    authMessage.textContent = "Impossible de restaurer la connexion.";
  } finally {
    authSubmit.disabled = false;
  }
}

let isPasswordRecovery = false;

function showResetPage() {
  isPasswordRecovery = true;

  document.getElementById("authPage").style.setProperty(
    "display", "none", "important"
  );

  document.getElementById("appShell").style.display = "none";

  document.getElementById("resetPage").style.removeProperty("display");
}

supabaseClient.auth.onAuthStateChange((event) => {
  if (event === "PASSWORD_RECOVERY") {
    showResetPage();
  }
});

if (isPasswordRecovery) {
  showResetPage();
} else {
  restoreSession();
}

document.getElementById("logoutBtn").addEventListener("click", async () => {
  if (!confirm("Veux-tu vraiment te déconnecter ?")) return;

  const logoutBtn = document.getElementById("logoutBtn");
  logoutBtn.disabled = true;
document.getElementById("appShell").inert = true;

  try {
    await saveQueue;

if (syncBlocked) {
  alert(
    "Déconnexion bloquée : certaines modifications ne sont pas sauvegardées. Exporte tes données avant de recharger la page."
  );

  logoutBtn.disabled = false;
document.getElementById("appShell").inert = false;
  return;
}

    // PULSE V1.2 - Désactivation du Push à la déconnexion

    if ("serviceWorker" in navigator && "PushManager" in window) {
      const registration =
        await navigator.serviceWorker.getRegistration();

      if (registration) {
        const subscription =
          await registration.pushManager.getSubscription();

        if (subscription && currentUser) {
          const { error: pushError } = await supabaseClient
            .from("push_subscriptions")
            .delete()
            .eq("user_id", currentUser.id)
            .eq("endpoint", subscription.endpoint);

          if (pushError) throw pushError;

          await subscription.unsubscribe();
        }
      }
    }    
const { error } = await supabaseClient.auth.signOut({
      scope: "local"
    });

    if (error) throw error;

    currentUser = null;
    clearInterval(timerInterval);
    data = structuredClone(defaultData);

    document.getElementById("appShell").style.display = "none";

    window.location.reload();

    } catch (error) {
    console.error(error);
    alert("Impossible de se déconnecter.");
    logoutBtn.disabled = false;
    document.getElementById("appShell").inert = false;
  }
});

document.getElementById("forgotPassword").addEventListener("click", async () => {
  const email = document.getElementById("authEmail").value.trim();

  if (!email) {
    authMessage.style.color = "#ef4444";
    authMessage.textContent = "Saisis ton adresse e-mail.";
    return;
  }

  authMessage.style.color = "#94a3b8";
  authMessage.textContent = "Envoi du lien...";

  const { error } = await supabaseClient.auth.resetPasswordForEmail(email, {
    redirectTo: new URL("./index.html", window.location.href).href
  });

  if (error) {
    authMessage.style.color = "#ef4444";
    authMessage.textContent = error.message;
    return;
  }

  authMessage.style.color = "#22c55e";
  authMessage.textContent = "Vérifie tes e-mails.";
});

document.getElementById("resetForm").addEventListener("submit", async (event) => {
  event.preventDefault();

  const password = document.getElementById("newPassword").value;
  const confirmation = document.getElementById("confirmPassword").value;
  const resetMessage = document.getElementById("resetMessage");
  const resetSubmit = document.getElementById("resetSubmit");

  resetMessage.style.color = "#ef4444";

  if (!isPasswordRecovery) {
    resetMessage.textContent = "Lien de réinitialisation invalide.";
    return;
  }

  if (password.length < 8) {
    resetMessage.textContent = "8 caractères minimum.";
    return;
  }

  if (password !== confirmation) {
    resetMessage.textContent = "Les mots de passe ne correspondent pas.";
    return;
  }

  resetSubmit.disabled = true;
  resetMessage.style.color = "#94a3b8";
  resetMessage.textContent = "Modification en cours...";

  try {
    const { error } = await supabaseClient.auth.updateUser({
      password: password
    });

    if (error) throw error;

    resetMessage.style.color = "#22c55e";
    resetMessage.textContent = "Mot de passe modifié avec succès !";

    document.getElementById("resetForm").reset();

    const { error: logoutError } =
      await supabaseClient.auth.signOut({ scope: "local" });

    if (logoutError) throw logoutError;

    alert("Mot de passe modifié ! Tu peux maintenant te reconnecter.");

    window.location.replace(window.location.pathname);

  } catch (error) {
    resetMessage.style.color = "#ef4444";
    resetMessage.textContent = error.message;
  } finally {
    resetSubmit.disabled = false;
  }
});
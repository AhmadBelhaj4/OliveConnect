# Azure VM Setup Guide (Friend's Part — Only Azure Portal Steps)

> **What you need to do:** Just create the Ubuntu server in your Azure account, open the right ports, set a free domain name, and send me **2 things** at the end (`.pem` key file + domain name).
> **Time needed:** ~5–10 minutes. You do **not** need to touch any code, GitHub, Docker, or Linux commands — I will handle all of that once you send me the key and domain!

---

## Step 1 — Sign in to Azure Portal
1. Open [https://portal.azure.com](https://portal.azure.com) and sign in with your Azure account.
   - *(If you haven't activated your free student credits yet, go to [https://azure.microsoft.com/free/students/](https://azure.microsoft.com/free/students/) first and activate **Azure for Students** with your university email.)*

---

## Step 2 — Create the Virtual Machine (Ubuntu Server)
1. In the top search bar of Azure Portal, type **`Virtual machines`** and click **Virtual machines**.
2. Click **+ Create** → **Azure virtual machine**.
3. On the **Basics** tab, fill in these exact settings:

| Field | Exact value to select | Important note |
|---|---|---|
| **Subscription** | `Azure for Students` (or your active subscription) | — |
| **Resource group** | Click **Create new** → type `rg-oliveconnect` → **OK** | Groups everything cleanly |
| **Virtual machine name** | `vm-oliveconnect` | — |
| **Region** | Pick **(Europe) France Central** (or **Spain Central** / **Italy North**) | Closest to Tunisia (lowest lag) |
| **Availability options** | `No infrastructure redundancy required` | Saves credits |
| **Security type** | `Standard` | Default |
| **Image** | `Ubuntu Server 24.04 LTS - x64 Gen2` *(or 22.04 LTS)* | Do **NOT** pick Windows |
| **VM architecture** | `x64` | Default |
| **Size** | **`Standard_B2s` (2 vCPUs, 4 GiB memory)** | ⚠️ Click **"See all sizes"** if needed. Do **NOT** pick `B1s` (1 GB) — our build will crash out of memory! |
| **Authentication type** | **`SSH public key`** | Do NOT use password |
| **Username** | **`azureuser`** | Keep default `azureuser` |
| **SSH public key source** | `Generate new key pair` | — |
| **Key pair name** | `oliveconnect_key` | — |
| **Public inbound ports** | **`Allow selected ports`** | — |
| **Select inbound ports** | Check **ALL THREE**: **`HTTP (80)`**, **`HTTPS (443)`**, **`SSH (22)`** | All 3 must be checked |

---

## Step 3 — Check Disk & Networking Tabs
1. Click **Next : Disks >**
   - Make sure **OS disk size** is at least **`30 GiB`** (the Ubuntu default is usually 30 GiB).
   - **OS disk type**: `Standard SSD (locally-redundant storage)` is great and cheaper than Premium.
2. Click **Next : Networking >**
   - Look at **Public IP**: make sure it creates one (e.g., `vm-oliveconnect-ip`).
   - Confirm **NIC network security group** is `Basic` and ports `22, 80, 443` are listed.
3. Click **Review + create** (blue button at the bottom).
4. Wait 5 seconds for *Validation passed*, then click **Create**.

---

## Step 4 — ⚠️ DOWNLOAD THE PRIVATE KEY (Do NOT skip!)
Right after you click **Create**, a popup appears saying **"Generate new key pair"**:

1. Click **`Download private key and create resource`**.
2. A file named **`oliveconnect_key.pem`** will download to your `Downloads` folder.
   > 🚨 **WARNING:** Azure only lets you download this `.pem` file **ONE TIME**. Do not close or cancel without saving it!
3. Wait 1–2 minutes until Azure says **"Your deployment is complete"**, then click **Go to resource**.

---

## Step 5 — Set a Free Domain Name & Static IP (Required for HTTPS)
HTTPS certificates **cannot** work with just an IP number — Azure gives us a free `.cloudapp.azure.com` domain in 30 seconds:

1. You are now on the `vm-oliveconnect` overview page. Look for **Public IP address** on the right side (an IP number like `20.xxx.xxx.xxx`) and **click directly on that blue IP link**.
   *(Or go to Networking → Network settings → click the Public IP name.)*
2. On the Public IP page, look at the left sidebar and click **Settings → Configuration**.
3. Check two fields:
   - **Assignment:** Make sure it says **`Static`** (if it says Dynamic, switch it to Static).
   - **DNS name label (optional):** Type a short lowercase name, for example:
     `oliveconnect-sfax`
     *(If someone already took it worldwide, try `oliveconnect-sfax2026` or `oliveconnect-team4`.)*
4. Click **Save** at the top.
5. After saving, look at the **Overview** (or right under the DNS box) for **DNS name**. Copy the full name — it will look like:
   `oliveconnect-sfax.francecentral.cloudapp.azure.com`

---

## Step 6 — Double-Check Firewall Ports (Safety Check)
1. Go back to `vm-oliveconnect` → left menu → **Networking** → **Network settings**.
2. Look at the **Inbound port rules** list. Check that:
   - ✅ Ports **`22`**, **`80`**, and **`443`** are **Allow**.
   - ❌ Ports **`8080`**, **`8085`**, **`27017`**, **`6379`** are **NOT** added (leave them closed — our professor specifically checks that backend/DB ports are hidden from the internet!).

---

## Step 7 — Handoff: Send Me These 3 Things!
Once done, just send me on WhatsApp / Discord / Messenger:

1. **The file `oliveconnect_key.pem`** (from your `Downloads` folder — send it privately as a file, not in a public group!).
2. **The full Azure DNS name**, e.g.:
   `oliveconnect-sfax.francecentral.cloudapp.azure.com`
3. **The Public IP address** (just in case, e.g. `20.xxx.xxx.xxx`) and confirm username is `azureuser`.

> ⚠️ **Important note for later:** Do **not** stop or delete the VM in Azure while we are configuring, testing, or presenting the project to the professor (and keep an eye on your Azure credit balance in **Cost Management** — a `Standard_B2s` costs roughly ~$30/month, so \$100 student credit covers ~3 months comfortably).

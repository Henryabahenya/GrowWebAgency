import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";

const chrome = process.env.CHROME_BIN || "google-chrome";
const available =
  spawnSync(chrome, ["--version"], { stdio: "ignore" }).status === 0;

test(
  "browser dashboard workflows call the expected cookie-auth API routes",
  { skip: !available },
  async (t) => {
    const root = new URL("../", import.meta.url);
    const vite = spawn(
      process.execPath,
      [
        new URL("../node_modules/vite/bin/vite.js", import.meta.url).pathname,
        "--host",
        "127.0.0.1",
        "--port",
        "4179",
        "--strictPort",
      ],
      { cwd: root, stdio: "ignore" },
    );
    const profile = await mkdtemp(join(tmpdir(), "gwa-chrome-e2e-"));
    const browser = spawn(
      chrome,
      [
        "--headless=new",
        "--no-sandbox",
        "--disable-gpu",
        "--disable-dev-shm-usage",
        "--remote-debugging-port=0",
        "--user-data-dir=" + profile,
        "about:blank",
      ],
      { stdio: "ignore" },
    );
    let socket;
    const browserEvents = [];

    t.after(async () => {
      socket?.close();
      async function stop(child) {
        if (child.exitCode !== null || child.signalCode !== null) return;
        const exited = new Promise((resolve) => child.once("exit", resolve));
        child.kill("SIGTERM");
        await Promise.race([exited, delay(2000)]);
        if (child.exitCode === null && child.signalCode === null)
          child.kill("SIGKILL");
      }
      await Promise.all([stop(browser), stop(vite)]);
      await rm(profile, {
        recursive: true,
        force: true,
        maxRetries: 3,
        retryDelay: 100,
      });
    });

    async function waitFor(check, label, timeout = 15000) {
      const until = Date.now() + timeout;
      while (Date.now() < until) {
        try {
          if (await check()) return;
        } catch {}
        await delay(150);
      }
      throw new Error("Timed out waiting for " + label);
    }

    const viteUrl = "http://127.0.0.1:4179";
    await waitFor(async () => (await fetch(viteUrl)).ok, "Vite server");
    const activePortFile = join(profile, "DevToolsActivePort");
    await waitFor(async () => {
      try {
        return Boolean(await readFile(activePortFile, "utf8"));
      } catch {
        return false;
      }
    }, "Chrome DevTools endpoint");
    const [debugPort] = (await readFile(activePortFile, "utf8"))
      .trim()
      .split("\n");
    const targets = await (
      await fetch("http://127.0.0.1:" + debugPort + "/json/list")
    ).json();
    const page = targets.find((target) => target.type === "page");
    assert.ok(page, "Chrome opened a page target");

    socket = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true });
      socket.addEventListener("error", reject, { once: true });
    });
    let commandId = 0;
    const pending = new Map();
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      if (message.method === "Runtime.exceptionThrown") {
        const details = message.params?.exceptionDetails;
        browserEvents.push(
          details?.exception?.description ||
            details?.text ||
            "Runtime exception",
        );
      }
      if (
        message.method === "Runtime.consoleAPICalled" &&
        message.params?.type === "error"
      ) {
        browserEvents.push(
          message.params?.args
            ?.map((arg) => arg.description || arg.value)
            .join(" ") || "Console error",
        );
      }
      if (message.id && pending.has(message.id)) {
        const { resolve, reject } = pending.get(message.id);
        pending.delete(message.id);
        message.error
          ? reject(new Error(message.error.message))
          : resolve(message.result);
      }
    });
    function cdp(method, params = {}) {
      const id = ++commandId;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        socket.send(JSON.stringify({ id, method, params }));
      });
    }
    async function evaluate(expression) {
      const result = await cdp("Runtime.evaluate", {
        expression,
        returnByValue: true,
        awaitPromise: true,
      });
      if (result.exceptionDetails)
        throw new Error(
          result.exceptionDetails.exception?.description ||
            result.exceptionDetails.text,
        );
      return result.result?.value;
    }
    async function waitText(text) {
      try {
        await waitFor(
          async () =>
            (await evaluate(
              "document.body.innerText.includes(" + JSON.stringify(text) + ")",
            )) === true,
          "UI text: " + text,
        );
      } catch (error) {
        const actual = await evaluate("document.body.innerText");
        const calls = await evaluate("JSON.stringify(window.__gwaCalls||[])");
        const events = browserEvents.length
          ? ". Browser events: " + browserEvents.join(" | ").slice(0, 800)
          : "";
        throw new Error(
          error.message +
            ". Current UI: " +
            String(actual).slice(0, 400) +
            ". API calls: " +
            String(calls).slice(-600) +
            events,
        );
      }
    }
    async function fill(selector, value) {
      const result = await evaluate(
        `(() => { const el=document.querySelector(${JSON.stringify(selector)}); if(!el) return false; const proto=el instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:el instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype; const setter=Object.getOwnPropertyDescriptor(proto,"value").set; setter.call(el,${JSON.stringify(value)}); el.dispatchEvent(new Event("input",{bubbles:true})); el.dispatchEvent(new Event("change",{bubbles:true})); return true; })()`,
      );
      assert.equal(result, true, "form control exists: " + selector);
    }
    async function clickText(selector, text) {
      const result = await evaluate(
        `(() => { const el=[...document.querySelectorAll(${JSON.stringify(selector)})].find((item)=>item.innerText.trim().includes(${JSON.stringify(text)})); if(!el) return false; el.click(); return true; })()`,
      );
      assert.equal(result, true, "control exists: " + text);
    }

    const apiMock = `(() => {
    const original=window.fetch.bind(window);
    const state={loggedIn:false,projects:[],calls:[],assignments:{},milestones:{},users:[]};
    const user={id:"admin-e2e",name:{firstName:"Browser",lastName:"Admin"},email:"admin-e2e@example.test",role:"ADMIN",status:"ACTIVE"};
    const client={id:"client-e2e",name:{firstName:"Test",lastName:"Client"},email:"client-e2e@example.test",role:"CLIENT",status:"ACTIVE"};
    const member={id:"member-e2e",name:{firstName:"Team",lastName:"Mate"},email:"member-e2e@example.test",teamRole:"WEB_DEVELOPER",role:"TEAM_MEMBER",status:"ACTIVE"};
    const clientAccount={id:"client-account-e2e",name:{firstName:"Casey",lastName:"Client"},email:"casey-client@example.test",role:"CLIENT",teamRole:null,status:"ACTIVE",createdAt:new Date().toISOString()};
    state.users=[{...user,id:"admin-e2e",createdAt:new Date().toISOString()},clientAccount,member];
    const ok=(data,status=200)=>new Response(JSON.stringify({success:true,data}),{status,headers:{"content-type":"application/json"}});
    window.__gwaCalls=state.calls;
    window.fetch=async(input,init={})=>{
      const url=new URL(typeof input==="string"?input:input.url,location.href);
      if(!url.pathname.startsWith("/api/v1/")) return original(input,init);
      const method=(init.method||"GET").toUpperCase();
      const body=init.body?JSON.parse(init.body):null;
      state.calls.push({path:url.pathname,method,credentials:init.credentials||null,body});
      if(url.pathname==="/api/v1/auth/me") return state.loggedIn?ok({user}):ok({success:false},401);
      if(url.pathname==="/api/v1/auth/login"&&method==="POST"){state.loggedIn=true;return ok({});}
      if(url.pathname==="/api/v1/auth/logout-all"&&method==="POST"){state.loggedIn=false;return ok({revokedSessions:2});}
      if(url.pathname==="/api/v1/auth/logout"&&method==="POST"){state.loggedIn=false;return new Response(null,{status:204});}
      if(url.pathname==="/api/v1/auth/change-password"&&method==="POST"){state.loggedIn=false;return ok({});}
      if(url.pathname==="/api/v1/users/me"&&method==="PATCH"){Object.assign(user,{name:{firstName:body.firstName,lastName:body.lastName},phone:body.phone});return ok({user});}
      if(url.pathname==="/api/v1/projects"&&method==="GET") return ok({projects:state.projects});
      if(url.pathname==="/api/v1/projects"&&method==="POST"){const project={_id:"project-e2e",client:body.client,name:body.name,description:body.description,status:"PLANNING"};state.projects.push(project);return ok({project},201);}
      if(url.pathname==="/api/v1/project-requests") return ok({leads:[]});
      if(url.pathname==="/api/v1/users/team") return ok({users:[member]});
      if(url.pathname==="/api/v1/users/clients") return ok({users:[client]});
      if(url.pathname==="/api/v1/users"&&method==="GET") return ok({users:state.users});
      if(url.pathname.startsWith("/api/v1/users/")&&url.pathname.endsWith("/role")&&method==="PATCH"){const id=url.pathname.split("/")[4];const target=state.users.find((item)=>item.id===id);Object.assign(target,body);return ok({user:target});}
      if(url.pathname==="/api/v1/quotations") return ok({quotations:[]});
      if(url.pathname==="/api/v1/invoices") return ok({invoices:[]});
      if(url.pathname.endsWith("/assignments")&&method==="GET") return ok({assignments:state.assignments[url.pathname.split("/")[4]]||[]});
      if(url.pathname.endsWith("/assignments")&&method==="POST"){const projectId=url.pathname.split("/")[4];state.assignments[projectId]=[{teamMember:{_id:body.teamMember}}];return ok({assignment:{}},201);}
      if(url.pathname.includes("/assignments/")&&method==="DELETE"){const projectId=url.pathname.split("/")[4];state.assignments[projectId]=[];return new Response(null,{status:204});}
      if(url.pathname.endsWith("/milestones")&&method==="GET") return ok({milestones:state.milestones[url.pathname.split("/")[4]]||[]});
      if(url.pathname.endsWith("/milestones")&&method==="POST"){const projectId=url.pathname.split("/")[4];const milestone={_id:"milestone-e2e",...body};state.milestones[projectId]=[milestone];return ok({milestone},201);}
      if(url.pathname.endsWith("/messages")) return ok({messages:[]});
      if(url.pathname.endsWith("/files")) return ok({files:[]});
      if(url.pathname.startsWith("/api/v1/projects/")&&url.pathname.split("/").length===5&&method==="PATCH") return ok({project:{...state.projects[0],...body}});
      if(url.pathname.startsWith("/api/v1/projects/")&&url.pathname.endsWith("/quotations")&&method==="POST") return ok({quotation:{_id:"quote-e2e",status:"DRAFT",total:105,createdAt:new Date().toISOString(),items:body.items}},201);
      if(url.pathname.startsWith("/api/v1/projects/")&&url.pathname.endsWith("/invoices")&&method==="POST") return ok({invoice:{_id:"invoice-e2e",status:"ISSUED",total:210,amountPaid:0,createdAt:new Date().toISOString()}},201);
      return ok({});
    };
    window.__gwaMockInstalled=true;
  })();`;
    await cdp("Page.enable");
    await cdp("Runtime.enable");
    await cdp("Page.navigate", { url: viteUrl + "/#login" });
    await waitText("Welcome back.");
    await evaluate(apiMock);
    assert.equal(
      await evaluate("window.__gwaMockInstalled === true"),
      true,
      "API mock installed before dashboard actions",
    );
    await fill('input[name="email"]', "admin-e2e@example.test");
    await fill('input[name="password"]', "test-password-e2e");
    await clickText(".auth-panel button.button", "Sign in");
    await waitText("Welcome back, Browser.");

    await clickText(".side-nav button", "Projects");
    await waitText("Create project");
    await fill('select[name="client"]', "client-e2e");
    await fill('form.request-form input[name="name"]', "E2E project");
    await fill(
      'form.request-form textarea[name="description"]',
      "Project created from the admin workspace.",
    );
    await clickText("form.request-form button", "Create project");
    await waitFor(
      () =>
        evaluate(
          'window.__gwaCalls.some((call)=>call.path==="/api/v1/projects"&&call.method==="POST")',
        ),
      "project creation request",
    );
    await waitText("E2E project");

    await clickText("button", "Add milestone");
    await fill('input[name="title"]', "E2E milestone");
    await clickText("form.inline-form button", "Add milestone");
    await waitFor(
      () =>
        evaluate(
          'window.__gwaCalls.some((call)=>call.path.endsWith("/milestones")&&call.method==="POST")',
        ),
      "milestone creation request",
    );
    await clickText(".project-expand", "E2E project");
    await waitText("E2E milestone");

    await waitFor(
      () =>
        evaluate(
          'document.querySelector(".assignment-list input[type=checkbox]")!==null',
        ),
      "team assignment checkbox",
    );
    await evaluate(
      'document.querySelector(".assignment-list input[type=checkbox]").click()',
    );
    await waitFor(
      () =>
        evaluate(
          'window.__gwaCalls.some((call)=>call.path.endsWith("/assignments")&&call.method==="POST")',
        ),
      "team assignment request",
    );

    await clickText(".side-nav button", "Billing");
    await waitText("Create billing records");
    await fill(
      '.account-grid .request-form select[name="project"]',
      "project-e2e",
    );
    await fill(
      '.account-grid .request-form input[name="description"]',
      "Design work",
    );
    await fill('.account-grid .request-form input[name="unitPrice"]', "50");
    await clickText(".account-grid .request-form button", "Create quotation");
    await waitFor(
      () =>
        evaluate(
          'window.__gwaCalls.some((call)=>call.path.endsWith("/quotations")&&call.method==="POST")',
        ),
      "quotation creation request",
    );

    await clickText(".side-nav button", "Users & Roles");
    await waitText("casey-client@example.test");
    await evaluate(
      `(() => { const row=[...document.querySelectorAll(".user-management-row")].find((item)=>item.innerText.includes("casey-client@example.test")); const select=row.querySelector("select"); const setter=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,"value").set; setter.call(select,"TEAM_MEMBER"); select.dispatchEvent(new Event("input",{bubbles:true})); select.dispatchEvent(new Event("change",{bubbles:true})); return true; })()`,
    );
    await waitFor(
      () =>
        evaluate(
          '[...document.querySelectorAll(".user-management-row")].find((item)=>item.innerText.includes("casey-client@example.test"))?.querySelectorAll("select").length===3',
        ),
      "team role selector",
    );
    await evaluate(
      `(() => { const row=[...document.querySelectorAll(".user-management-row")].find((item)=>item.innerText.includes("casey-client@example.test")); const select=row.querySelectorAll("select")[1]; const setter=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,"value").set; setter.call(select,"UI_UX_DESIGNER"); select.dispatchEvent(new Event("input",{bubbles:true})); select.dispatchEvent(new Event("change",{bubbles:true})); return true; })()`,
    );
    await evaluate(
      `([...document.querySelectorAll(".user-management-row")].find((item)=>item.innerText.includes("casey-client@example.test")).querySelector("form").requestSubmit())`,
    );
    await waitFor(
      () =>
        evaluate(
          'window.__gwaCalls.some((call)=>call.path==="/api/v1/users/client-account-e2e/role"&&call.method==="PATCH"&&call.body.teamRole==="UI_UX_DESIGNER")',
        ),
      "user role update request",
    );

    await clickText(".side-nav button", "Account");
    await waitText("Profile and security");
    await fill(".account-grid input:not([disabled])", "Changed");
    await clickText(".account-grid form.request-form button", "Save profile");
    await waitFor(
      () =>
        evaluate(
          'window.__gwaCalls.some((call)=>call.path==="/api/v1/users/me"&&call.method==="PATCH")',
        ),
      "profile update request",
    );
    await clickText("button", "Sign out all sessions");
    await waitFor(
      () =>
        evaluate(
          'window.__gwaCalls.some((call)=>call.path==="/api/v1/auth/logout-all")',
        ),
      "logout-all request",
    );
    assert.equal(
      await evaluate(
        'window.__gwaCalls.filter((call)=>call.path.startsWith("/api/v1/")).every((call)=>call.credentials==="include")',
      ),
      true,
    );
  },
);

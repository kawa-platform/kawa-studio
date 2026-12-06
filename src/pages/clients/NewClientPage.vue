<script setup lang="ts">
import {ref} from 'vue';
import {useRouter} from 'vue-router';
import {ApiError} from '@/api/error';
import {validateCreateUser} from './lib/clients';
import {useCreateClient} from "@/pages/clients/queries";

const router = useRouter();

const MECHANISMS = ['PLAIN', 'SCRAM-SHA-256', 'SCRAM-SHA-512'];

const username = ref('');
const mechanism = ref('PLAIN');
const password = ref('');
const errors = ref<Record<string, string>>({});
const serverError = ref<string | null>(null);
const pending = ref(false);
const createClient = useCreateClient();

const submit = async (): Promise<void> => {
  serverError.value = null;
  const found = validateCreateUser({username: username.value, password: password.value});
  errors.value = found;
  if (Object.keys(found).length > 0) return;
  pending.value = true;
  try {
    await createClient.mutateAsync(
        {
          username: username.value.trim(),
          req: {
            mechanism: mechanism.value,
            password: password.value,
          },
        })
    void router.push('/clients');
  } catch (cause) {
    if (cause instanceof ApiError && cause.field) errors.value = {[cause.field]: cause.message};
    else serverError.value = cause instanceof ApiError ? cause.message : 'Request failed.';
  } finally {
    pending.value = false;
  }
};
</script>

<template>
  <div class="form">
    <div class="head">
      <h1>New client</h1>
      <p class="lede">
        A SASL principal the gateway authenticates. Credentials are held by kawa, not by the upstream
        cluster. The password is sent once and stored hashed by the gateway; it is never returned by the API.
      </p>
    </div>

    <section>
      <h2>1 · Identity</h2>
      <div class="field">
        <label for="username">Client name</label>
        <input
            id="username"
            v-model="username"
            class="input mono"
            placeholder="svc-invoices"
            autocomplete="off"
        >
        <p v-if="errors.username" class="field-error">{{ errors.username }}</p>
        <p v-else class="hint">The principal clients authenticate with. Must be unique across all clients.</p>
      </div>
    </section>

    <section>
      <h2>2 · Credentials</h2>
      <div class="field">
        <label for="mechanism">Mechanism</label>
        <select id="mechanism" v-model="mechanism" class="input">
          <option v-for="m in MECHANISMS" :key="m" :value="m">{{ m }}</option>
        </select>
        <p class="hint">The SASL mechanism the principal uses. SCRAM variants never put the password on the wire in the
          clear.</p>
      </div>
      <div class="field">
        <label for="password">Password</label>
        <input
            id="password"
            v-model="password"
            class="input"
            type="password"
            autocomplete="new-password"
        >
        <p v-if="errors.password" class="field-error">{{ errors.password }}</p>
        <p v-else class="hint">At least 12 characters. Sent once on creation, then kept only as a hash by the
          gateway.</p>
      </div>
    </section>

    <div class="actions">
      <button class="btn btn-primary" :disabled="pending" @click="submit">
        <i class="ph-duotone ph-user-plus"/>
        {{ pending ? 'Creating…' : 'Create client' }}
      </button>
      <button class="btn btn-secondary" @click="router.push('/clients')">Cancel</button>
    </div>

    <p v-if="serverError" class="error">{{ serverError }}</p>
  </div>
</template>

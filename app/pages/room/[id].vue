<script setup lang="ts">
definePageMeta({ path: '/room/:id/:view(ktv)?', key: (route) => String(route.params.id) })
</script>
<template><Workspace /></template>
